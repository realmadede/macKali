// macOS Sonoma/Tahoe-inspired Desktop Widgets for macKali Shell:
// 1. World Clocks (4-city adaptive day/night dials)
// 2. Weather (live Open-Meteo + animated snow/rain/drizzle/clouds/sun/stars)
// 3. Sunset / Sunrise (twilight glass + live solar arc curve)
// 4. Analog Clock (matte dark dial + bold numerals + orange second hand)
// 5. Monthly Calendar (Apple red month header + red today badge)
import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import Shell from 'gi://Shell';
import St from 'gi://St';
import cairo from 'cairo';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {classifyWmo, drawWeatherIcon, roundedRectPath, WeatherBackdrop} from './weather.js';

export const WIDGET_RADIUS = 22;
export const WIDE_W = 368;
export const WIDE_H = 172;
export const SQ_W = 176;
export const SQ_H = 176;
export const WIDGET_GAP = 16;

// macOS Tahoe Liquid Glass fragment shader: rounded-corner SDF clip + curved bevel
// Snell refraction + subtle RGB chromatic dispersion + frosted tint + directional Fresnel rim.
// Rendering the frosted tint and rim inside the same SDF as the rounded-corner clip
// guarantees zero mismatched outer corners at every display scale (100%-200%).
const LIQUID_GLASS_DECL = `
uniform sampler2D tex;
uniform vec2 mackali_w_size;
uniform float mackali_w_radius;
uniform vec4 mackali_w_tint;

vec4 mackali_liquid_glass(vec2 uv) {
    vec2 half_size = mackali_w_size * 0.5;
    vec2 p = uv * mackali_w_size - half_size;
    vec2 q = abs(p) - (half_size - mackali_w_radius);
    float dist = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - mackali_w_radius;
    float cov = 1.0 - smoothstep(-0.6, 0.6, dist);
    if (cov <= 0.001)
        return vec4(0.0);

    vec2 sp = vec2(p.x >= 0.0 ? 1.0 : -1.0, p.y >= 0.0 ? 1.0 : -1.0);
    vec2 grad = (q.x > 0.0 && q.y > 0.0)
        ? normalize(max(q, 1e-4)) * sp
        : (q.x > q.y ? vec2(sp.x, 0.0) : vec2(0.0, sp.y));

    float depthPx = max(-dist, 0.0);
    float thickness = 16.0;
    float inBand = (depthPx > 0.0 && depthPx < thickness) ? 1.0 : 0.0;
    float t = clamp(depthPx / thickness, 0.0, 1.0);
    float sinI = (1.0 - t) * (1.0 - t);
    float thetaI = asin(clamp(sinI, 0.0, 0.99));
    float thetaT = asin(clamp(sinI / 1.48, 0.0, 0.99));
    float edgeMag = tan(thetaI - thetaT) * inBand;

    vec2 dispUV = -grad * edgeMag * 20.0 / mackali_w_size;
    vec2 chromaUV = -grad * (1.0 - t) * inBand * 1.2 / mackali_w_size;
    vec2 inset = 0.5 / mackali_w_size;
    vec2 maxUV = vec2(1.0) - inset;

    vec3 col;
    col.r = texture2D(tex, clamp(uv + dispUV + chromaUV, inset, maxUV)).r;
    col.g = texture2D(tex, clamp(uv + dispUV, inset, maxUV)).g;
    col.b = texture2D(tex, clamp(uv + dispUV - chromaUV, inset, maxUV)).b;

    // Frosted glass tint + subtle vertical top sheen inside the exact SDF
    if (mackali_w_tint.a > 0.001) {
        col = mix(col, mackali_w_tint.rgb, mackali_w_tint.a);
        float topSheen = (1.0 - smoothstep(0.0, 0.45, uv.y)) * 0.09;
        col = clamp(col + vec3(topSheen), 0.0, 1.0);
    }

    return vec4(col * cov, cov);
}`;
const LIQUID_GLASS_CODE =
    'cogl_color_out = mackali_liquid_glass(cogl_tex_coord_in[0].st);';

const LiquidGlassEffect = Shell.GLSLEffect
    ? GObject.registerClass(
        class MacKaliWidgetLiquidGlassEffect extends Shell.GLSLEffect {
            vfunc_build_pipeline() {
                const hook = Shell.SnippetHook?.FRAGMENT ?? Cogl.SnippetHook.FRAGMENT;
                this.add_glsl_snippet(hook, LIQUID_GLASS_DECL, LIQUID_GLASS_CODE, true);
            }

            setShape(w, h, r, tint = [0.0, 0.0, 0.0, 0.0]) {
                this.set_uniform_float(this.get_uniform_location('mackali_w_size'), 2, [w, h]);
                this.set_uniform_float(
                    this.get_uniform_location('mackali_w_radius'), 1,
                    [Math.min(r, w / 2, h / 2)]);
                this.set_uniform_float(this.get_uniform_location('mackali_w_tint'), 4, tint);
                this.queue_repaint();
            }
        })
    : null;

function widgetTintForClass(styleClass) {
    if (styleClass.includes('mackali-widget-glass'))
        return [0.11, 0.13, 0.18, 0.28];
    if (styleClass.includes('mackali-widget-dark'))
        return [0.08, 0.09, 0.13, 0.42];
    return [0.0, 0.0, 0.0, 0.0];
}

function formatHHMM(totalMinutes) {
    const mins = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function drawAnalogDial(cr, cx, cy, radius, hours, minutes, seconds, darkFace, detailed) {
    cr.save();
    cr.translate(cx, cy);

    // Dial face
    if (darkFace) {
        cr.setSourceRGBA(0.075, 0.08, 0.10, 0.96);
    } else {
        cr.setSourceRGBA(0.96, 0.965, 0.975, 0.98);
    }
    cr.arc(0, 0, radius, 0, Math.PI * 2);
    cr.fill();

    // Subtle rim
    cr.setSourceRGBA(darkFace ? 1 : 0, darkFace ? 1 : 0, darkFace ? 1 : 0, darkFace ? 0.10 : 0.08);
    cr.setLineWidth(1);
    cr.arc(0, 0, radius - 0.5, 0, Math.PI * 2);
    cr.stroke();

    // 60 tick marks on the large analog clock
    if (detailed) {
        cr.setLineCap(cairo.LineCap.ROUND);
        for (let i = 0; i < 60; i++) {
            const a = (i * Math.PI) / 30 - Math.PI / 2;
            const major = i % 5 === 0;
            const rOuter = radius - 3.5;
            const rInner = major ? radius - 9.5 : radius - 6.5;
            cr.setSourceRGBA(
                darkFace ? 1 : 0.12,
                darkFace ? 1 : 0.12,
                darkFace ? 1 : 0.14,
                major ? 0.55 : 0.24,
            );
            cr.setLineWidth(major ? 1.5 : 0.9);
            cr.moveTo(Math.cos(a) * rInner, Math.sin(a) * rInner);
            cr.lineTo(Math.cos(a) * rOuter, Math.sin(a) * rOuter);
            cr.stroke();
        }
    }

    // Numerals 1..12
    const fontSize = detailed ? radius * 0.265 : radius * 0.29;
    const numRadius = detailed ? radius * 0.72 : radius * 0.74;
    cr.selectFontFace('SF Pro Rounded', cairo.FontSlant.NORMAL, cairo.FontWeight.BOLD);
    cr.setFontSize(fontSize);
    cr.setSourceRGBA(
        darkFace ? 0.96 : 0.10,
        darkFace ? 0.96 : 0.10,
        darkFace ? 0.98 : 0.12,
        1.0,
    );
    for (let n = 1; n <= 12; n++) {
        const a = (n * Math.PI) / 6 - Math.PI / 2;
        const txt = String(n);
        const ext = cr.textExtents(txt);
        const xb = ext.xBearing ?? ext.x_bearing ?? 0;
        const yb = ext.yBearing ?? ext.y_bearing ?? 0;
        const tx = Math.cos(a) * numRadius - (ext.width / 2 + xb);
        const ty = Math.sin(a) * numRadius - (ext.height / 2 + yb);
        cr.moveTo(tx, ty);
        cr.showText(txt);
    }

    const secAngle = (seconds * Math.PI) / 30 - Math.PI / 2;
    const minAngle = ((minutes + seconds / 60) * Math.PI) / 30 - Math.PI / 2;
    const hrAngle = (((hours % 12) + minutes / 60) * Math.PI) / 6 - Math.PI / 2;

    const handColor = darkFace ? [0.97, 0.97, 0.99] : [0.10, 0.10, 0.12];
    cr.setLineCap(cairo.LineCap.ROUND);

    const drawAppleHand = (angle, len, bladeWidth, stemLen) => {
        cr.save();
        cr.rotate(angle);
        cr.setSourceRGBA(handColor[0], handColor[1], handColor[2], 1.0);
        // Narrow inner stem
        cr.setLineWidth(Math.max(1.3, bladeWidth * 0.42));
        cr.moveTo(0, 0);
        cr.lineTo(stemLen, 0);
        cr.stroke();
        // Rounded wider blade
        cr.setLineWidth(bladeWidth);
        cr.moveTo(stemLen, 0);
        cr.lineTo(len, 0);
        cr.stroke();
        cr.restore();
    };

    // Hour hand
    drawAppleHand(hrAngle, radius * 0.50, detailed ? 4.4 : 2.3, radius * 0.14);
    // Minute hand
    drawAppleHand(minAngle, radius * 0.74, detailed ? 3.8 : 2.0, radius * 0.14);

    // Center hub behind second hand
    cr.setSourceRGBA(handColor[0], handColor[1], handColor[2], 1.0);
    cr.arc(0, 0, detailed ? 4.2 : 2.3, 0, Math.PI * 2);
    cr.fill();

    // Vibrant Apple orange second hand (#ff9500)
    cr.save();
    cr.rotate(secAngle);
    cr.setSourceRGBA(1.0, 0.584, 0.0, 1.0);
    cr.setLineWidth(detailed ? 1.6 : 1.05);
    cr.moveTo(-radius * 0.18, 0);
    cr.lineTo(radius * 0.84, 0);
    cr.stroke();
    cr.arc(0, 0, detailed ? 2.8 : 1.7, 0, Math.PI * 2);
    cr.fill();
    cr.restore();

    // Inner dark pinhole on center pivot
    cr.setSourceRGBA(darkFace ? 0.075 : 0.96, darkFace ? 0.08 : 0.965, darkFace ? 0.10 : 0.975, 1.0);
    cr.arc(0, 0, detailed ? 1.2 : 0.7, 0, Math.PI * 2);
    cr.fill();

    cr.restore();
}

// ---------------------------------------------------------------------------
// Frosted rounded-blur glass card wrapper with smooth drag-to-reposition
// ---------------------------------------------------------------------------
export class GlassWidgetCard {
    constructor({id, width, height, styleClass = '', isLocked, isGravity, onDragStart, onMoved, getBackgroundActor, getMonitor}) {
        this.id = id;
        this.width = width;
        this.height = height;
        this._styleClass = styleClass;
        this._isLocked = isLocked;
        this._isGravity = isGravity;
        this._onDragStart = onDragStart;
        this._onMoved = onMoved;
        this._getBackgroundActor = getBackgroundActor;
        this._getMonitor = getMonitor;
        this._dragging = false;
        this._dragStart = null;
        this._vel = {vx: 0, vy: 0};
        this._lastSample = null;
        this._stageGrabId = 0;

        this.actor = new St.Widget({
            name: `mackali-widget-${id}`,
            style_class: `mackali-widget-card ${styleClass}`,
            width,
            height,
            reactive: true,
            clip_to_allocation: false,
            layout_manager: new Clutter.BinLayout(),
        });

        // Blurred wallpaper + optional widget backdrop clipped in a single GLSL SDF pass
        this._blurHost = new Clutter.Actor({
            layout_manager: new Clutter.BinLayout(),
            clip_to_allocation: true,
            width,
            height,
            reactive: false,
        });
        this._backdropSlot = new Clutter.Actor({
            layout_manager: new Clutter.FixedLayout(),
            clip_to_allocation: true,
            width,
            height,
            reactive: false,
        });
        this._overlaySlot = new Clutter.Actor({
            layout_manager: new Clutter.BinLayout(),
            width,
            height,
            reactive: false,
        });
        this._blurHost.add_child(this._backdropSlot);
        this._blurHost.add_child(this._overlaySlot);
        this._blurClone = null;
        this._clipEffect = null;
        this._setupBlurBackdrop();
        this.actor.add_child(this._blurHost);

        // Foreground surface (transparent when GLSL shader handles glass tint & rim)
        const surfaceFallback = this._clipEffect ? '' : ' mackali-widget-fallback';
        this.surface = new St.Widget({
            style_class: `mackali-widget-surface ${styleClass}${surfaceFallback}`,
            width,
            height,
            clip_to_allocation: false,
            layout_manager: new Clutter.BinLayout(),
        });
        this.actor.add_child(this.surface);

        this._pressId = this.actor.connect('button-press-event', (_a, event) => this._onPress(event));
        this._posIds = [
            this.actor.connect('notify::x', () => this.syncBackdrop()),
            this.actor.connect('notify::y', () => this.syncBackdrop()),
        ];
    }

    addBackdropOverlay(actor) {
        if (this._clipEffect)
            this._overlaySlot.add_child(actor);
        else
            this.surface.add_child(actor);
    }

    _setupBlurBackdrop() {
        this._backdropSlot.destroy_all_children();
        this._blurClone = null;
        if (this._clipEffect) {
            try {
                this._blurHost.remove_effect(this._clipEffect);
            } catch {}
            this._clipEffect = null;
        }
        const bgActor = this._getBackgroundActor?.();
        if (!bgActor)
            return;
        try {
            const clone = new Clutter.Clone({
                source: bgActor,
                reactive: false,
            });
            const blur = new Shell.BlurEffect({
                mode: Shell.BlurMode.ACTOR,
                radius: 22,
                brightness: 1.0,
            });
            clone.add_effect(blur);
            this._blurClone = clone;
            this._backdropSlot.add_child(clone);

            if (LiquidGlassEffect) {
                this._clipEffect = new LiquidGlassEffect();
                this._clipEffect.setShape(
                    this.width, this.height, WIDGET_RADIUS,
                    widgetTintForClass(this._styleClass));
                this._blurHost.add_effect(this._clipEffect);
            }
            this.syncBackdrop();
        } catch (e) {
            console.error(`macKali widgets: blur setup fallback (${this.id}): ${e.message}`);
        }
    }

    refreshWallpaper() {
        this._setupBlurBackdrop();
    }

    setPosition(x, y, animate = false) {
        const tx = Math.round(x);
        const ty = Math.round(y);
        this.actor.remove_transition('x');
        this.actor.remove_transition('y');
        if (animate) {
            this.actor.ease({
                x: tx,
                y: ty,
                duration: 320,
                mode: Clutter.AnimationMode.EASE_OUT_CUBIC,
            });
        } else {
            this.actor.set_position(tx, ty);
            this.syncBackdrop();
        }
    }

    syncBackdrop() {
        if (!this._blurClone)
            return;
        const monitor = this._getMonitor?.() ?? Main.layoutManager.primaryMonitor;
        if (!monitor)
            return;
        const relX = this.actor.x - monitor.x;
        const relY = this.actor.y - monitor.y;
        this._blurClone.set_size(monitor.width, monitor.height);
        this._blurClone.set_position(-relX, -relY);
    }

    _onPress(event) {
        if (event.get_button() !== 1 || this._isLocked?.())
            return Clutter.EVENT_PROPAGATE;
        if (this._stageGrabId) {
            global.stage.disconnect(this._stageGrabId);
            this._stageGrabId = 0;
        }
        const [px, py] = event.get_coords();
        const nowUs = GLib.get_monotonic_time();
        this.actor.remove_transition('x');
        this.actor.remove_transition('y');
        this._dragging = true;
        this._vel = {vx: 0, vy: 0};
        this._lastSample = {x: this.actor.x, y: this.actor.y, t: nowUs};
        this._dragStart = {
            px,
            py,
            ax: this.actor.x,
            ay: this.actor.y,
        };
        this.actor.opacity = 238;
        this._onDragStart?.(this.id);
        this._stageGrabId = global.stage.connect('captured-event', (_stage, ev) => {
            if (!this._dragging || Main.overview.visible || Main.sessionMode.isLocked) {
                this._finishDrag();
                return Clutter.EVENT_PROPAGATE;
            }
            const type = ev.type();
            if (type === Clutter.EventType.MOTION) {
                const [mx, my] = ev.get_coords();
                const monitor = this._getMonitor?.() ?? Main.layoutManager.primaryMonitor;
                const isPrimary = !monitor || monitor === Main.layoutManager.primaryMonitor;
                const minY = (monitor?.y ?? 0) + (isPrimary ? (Main.panel.height || 24) : 0) + 8;
                const maxX = (monitor?.x ?? 0) + (monitor?.width ?? 1920) - this.width - 8;
                const maxY = (monitor?.y ?? 0) + (monitor?.height ?? 1080) - this.height - 8;
                const nx = Math.max((monitor?.x ?? 0) + 8, Math.min(maxX, this._dragStart.ax + (mx - this._dragStart.px)));
                const ny = Math.max(minY, Math.min(maxY, this._dragStart.ay + (my - this._dragStart.py)));
                const tNow = GLib.get_monotonic_time();
                const dt = (tNow - this._lastSample.t) / 1e6;
                if (dt > 0.004) {
                    const instVx = (nx - this._lastSample.x) / dt;
                    const instVy = (ny - this._lastSample.y) / dt;
                    this._vel.vx = Math.max(-2200, Math.min(2200, this._vel.vx * 0.45 + instVx * 0.55));
                    this._vel.vy = Math.max(-2200, Math.min(2200, this._vel.vy * 0.45 + instVy * 0.55));
                    this._lastSample = {x: nx, y: ny, t: tNow};
                }
                this.setPosition(nx, ny, false);
                return Clutter.EVENT_STOP;
            }
            if (type === Clutter.EventType.BUTTON_RELEASE && ev.get_button() === 1) {
                this._finishDrag();
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        });
        return Clutter.EVENT_STOP;
    }

    _finishDrag() {
        this._dragging = false;
        this.actor.opacity = 255;
        if (this._stageGrabId) {
            global.stage.disconnect(this._stageGrabId);
            this._stageGrabId = 0;
        }
        if (this._isGravity?.()) {
            const stale = (GLib.get_monotonic_time() - (this._lastSample?.t ?? 0)) > 120000;
            const vx = stale ? 0 : this._vel.vx;
            const vy = stale ? 0 : this._vel.vy;
            this._onMoved?.(this.id, this.actor.x, this.actor.y, vx, vy);
        } else {
            // Gentle 8px grid snap in normal macOS mode
            const sx = Math.round(this.actor.x / 8) * 8;
            const sy = Math.round(this.actor.y / 8) * 8;
            this.setPosition(sx, sy, false);
            this._onMoved?.(this.id, sx, sy, 0, 0);
        }
    }

    destroy() {
        if (this._stageGrabId) {
            global.stage.disconnect(this._stageGrabId);
            this._stageGrabId = 0;
        }
        if (this._pressId)
            this.actor.disconnect(this._pressId);
        this._pressId = 0;
        for (const id of this._posIds ?? []) {
            try {
                this.actor.disconnect(id);
            } catch {}
        }
        this._posIds = [];
        this.actor?.destroy();
        this.actor = null;
    }
}

// ---------------------------------------------------------------------------
// 1. World Clocks Widget (4 adaptive day/night analog dials)
// ---------------------------------------------------------------------------
function parseCities(rawList) {
    const fallback = [
        {name: 'Cupertino', tzId: 'America/Los_Angeles'},
        {name: 'Tokyo', tzId: 'Asia/Tokyo'},
        {name: 'Sydney', tzId: 'Australia/Sydney'},
        {name: 'Paris', tzId: 'Europe/Paris'},
    ];
    if (!Array.isArray(rawList) || rawList.length === 0)
        return fallback;
    const parsed = rawList.slice(0, 4).map(entry => {
        const [name, tzId] = String(entry).split('|');
        return {name: (name || 'UTC').trim(), tzId: (tzId || 'UTC').trim()};
    });
    while (parsed.length < 4)
        parsed.push(fallback[parsed.length]);
    return parsed;
}

export class WorldClocksWidget extends GlassWidgetCard {
    constructor(opts) {
        super({...opts, id: 'world-clocks', width: WIDE_W, height: WIDE_H, styleClass: 'mackali-widget-glass'});
        this._settings = opts.settings;
        this._cities = [];
        this._slots = [];

        const row = new St.BoxLayout({
            style_class: 'mackali-world-row',
            x_expand: true,
            y_expand: true,
            x_align: Clutter.ActorAlign.FILL,
            y_align: Clutter.ActorAlign.CENTER,
        });

        for (let i = 0; i < 4; i++) {
            const dial = new St.DrawingArea({
                width: 68,
                height: 68,
                x_align: Clutter.ActorAlign.CENTER,
            });
            dial.connect('repaint', area => this._drawSlot(area, i));
            const cityLbl = new St.Label({
                text: '',
                style_class: 'mackali-world-city',
                x_align: Clutter.ActorAlign.CENTER,
            });
            const dayLbl = new St.Label({
                text: '',
                style_class: 'mackali-world-meta',
                x_align: Clutter.ActorAlign.CENTER,
            });
            const offsetLbl = new St.Label({
                text: '',
                style_class: 'mackali-world-meta',
                x_align: Clutter.ActorAlign.CENTER,
            });
            const col = new St.BoxLayout({
                orientation: Clutter.Orientation.VERTICAL,
                style_class: 'mackali-world-col',
                x_expand: true,
                x_align: Clutter.ActorAlign.CENTER,
                y_align: Clutter.ActorAlign.CENTER,
            });
            col.add_child(dial);
            col.add_child(cityLbl);
            col.add_child(dayLbl);
            col.add_child(offsetLbl);
            row.add_child(col);
            this._slots.push({dial, cityLbl, dayLbl, offsetLbl});
        }
        this.surface.add_child(row);
        this.reloadCities();
    }

    reloadCities() {
        const list = parseCities(this._settings.get_strv('widgets-world-cities'));
        this._cities = list.map(c => {
            let tz = GLib.TimeZone.new_identifier(c.tzId);
            if (!tz)
                tz = GLib.TimeZone.new_utc();
            return {name: c.name, tz};
        });
        this.tick();
    }

    _drawSlot(area, index) {
        const city = this._cities[index];
        const cr = area.get_context();
        if (!city) {
            cr.$dispose();
            return;
        }
        const [w, h] = area.get_surface_size();
        const now = GLib.DateTime.new_now(city.tz);
        const hr = now.get_hour();
        const min = now.get_minute();
        const sec = now.get_second();
        const isNight = hr < 6 || hr >= 18;
        drawAnalogDial(cr, w / 2, h / 2, Math.min(w, h) / 2 - 2, hr, min, sec, isNight, false);
        cr.$dispose();
    }

    tick() {
        const local = GLib.DateTime.new_now_local();
        const localYmd = local.get_year() * 10000 + local.get_month() * 100 + local.get_day_of_month();
        const localUtcOffset = local.get_utc_offset();

        for (let i = 0; i < this._slots.length; i++) {
            const city = this._cities[i];
            const slot = this._slots[i];
            if (!city)
                continue;
            const dt = GLib.DateTime.new_now(city.tz);
            const ymd = dt.get_year() * 10000 + dt.get_month() * 100 + dt.get_day_of_month();
            let dayText = 'Today';
            if (ymd < localYmd)
                dayText = 'Yesterday';
            else if (ymd > localYmd)
                dayText = 'Tomorrow';

            const diffH = Math.round((dt.get_utc_offset() - localUtcOffset) / 3600e6);
            const offsetText = diffH === 0 ? '+0 H' : `${diffH > 0 ? '+' : '−'}${Math.abs(diffH)} H`;

            slot.cityLbl.text = city.name;
            slot.dayLbl.text = dayText;
            slot.offsetLbl.text = offsetText;
            slot.dial.queue_repaint();
        }
    }
}

// ---------------------------------------------------------------------------
// 2. Live Animated Weather Widget (snow / rain / drizzle / clouds / sun / stars)
// ---------------------------------------------------------------------------
export class WeatherWidget extends GlassWidgetCard {
    constructor(opts) {
        super({...opts, id: 'weather', width: WIDE_W, height: WIDE_H, styleClass: 'mackali-widget-weather'});
        this._settings = opts.settings;
        this._service = opts.weatherService;
        this._iconPhase = 0;

        this._backdrop = new WeatherBackdrop(WIDE_W, WIDE_H, WIDGET_RADIUS, t => {
            this._iconPhase = t;
            this._mainIcon?.queue_repaint();
        }, !this._clipEffect);
        this.addBackdropOverlay(this._backdrop.actor);

        // Foreground content container
        const fg = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            style_class: 'mackali-weather-fg',
            x_expand: true,
            y_expand: true,
        });

        // Top row: left (City + Big Temp) | right (Icon + Condition + H/L)
        const topRow = new St.BoxLayout({
            style_class: 'mackali-weather-top',
            x_expand: true,
        });

        const leftCol = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            x_expand: true,
        });
        const cityRow = new St.BoxLayout({
            style_class: 'mackali-weather-city-row',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._cityLbl = new St.Label({
            text: 'Local',
            style_class: 'mackali-weather-city',
            y_align: Clutter.ActorAlign.CENTER,
        });
        const locArrow = new St.DrawingArea({
            width: 11,
            height: 11,
            y_align: Clutter.ActorAlign.CENTER,
        });
        locArrow.connect('repaint', area => {
            const cr = area.get_context();
            const [sw, sh] = area.get_surface_size();
            cr.save();
            if (sw > 0 && sh > 0)
                cr.scale(sw / 11, sh / 11);
            // Crisp Apple northeast location pointer arrow
            cr.setSourceRGBA(1, 1, 1, 0.94);
            cr.moveTo(10.0, 1.0);
            cr.lineTo(1.0, 5.2);
            cr.lineTo(5.2, 5.8);
            cr.lineTo(5.8, 10.0);
            cr.closePath();
            cr.fill();
            cr.restore();
            cr.$dispose();
        });
        cityRow.add_child(this._cityLbl);
        cityRow.add_child(locArrow);
        this._tempLbl = new St.Label({text: '21°', style_class: 'mackali-weather-temp'});
        leftCol.add_child(cityRow);
        leftCol.add_child(this._tempLbl);

        const rightCol = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            x_align: Clutter.ActorAlign.END,
        });
        this._mainIcon = new St.DrawingArea({
            width: 24,
            height: 24,
            x_align: Clutter.ActorAlign.END,
        });
        this._mainIconState = {kind: 'drizzle', isDay: true};
        this._mainIcon.connect('repaint', area => {
            const cr = area.get_context();
            const [w, h] = area.get_surface_size();
            drawWeatherIcon(cr, this._mainIconState.kind, this._mainIconState.isDay, w / 2, h / 2, 22, this._iconPhase);
            cr.$dispose();
        });
        this._condLbl = new St.Label({
            text: 'Drizzle',
            style_class: 'mackali-weather-cond',
            x_align: Clutter.ActorAlign.END,
        });
        this._hlLbl = new St.Label({
            text: 'H:25° L:17°',
            style_class: 'mackali-weather-hl',
            x_align: Clutter.ActorAlign.END,
        });
        rightCol.add_child(this._mainIcon);
        rightCol.add_child(this._condLbl);
        rightCol.add_child(this._hlLbl);

        topRow.add_child(leftCol);
        topRow.add_child(rightCol);
        fg.add_child(topRow);

        // Bottom 6-hour forecast strip
        const hourlyRow = new St.BoxLayout({
            style_class: 'mackali-weather-hourly',
            x_expand: true,
            y_expand: true,
            y_align: Clutter.ActorAlign.END,
        });
        this._hourSlots = [];
        for (let i = 0; i < 6; i++) {
            const col = new St.BoxLayout({
                orientation: Clutter.Orientation.VERTICAL,
                style_class: 'mackali-weather-hour-col',
                x_expand: true,
                x_align: Clutter.ActorAlign.CENTER,
            });
            const hLbl = new St.Label({text: '--', style_class: 'mackali-weather-hour-lbl', x_align: Clutter.ActorAlign.CENTER});
            const iconState = {kind: 'drizzle', isDay: true};
            const iconArea = new St.DrawingArea({width: 20, height: 20, x_align: Clutter.ActorAlign.CENTER});
            iconArea.connect('repaint', area => {
                const cr = area.get_context();
                const [w, h] = area.get_surface_size();
                drawWeatherIcon(cr, iconState.kind, iconState.isDay, w / 2, h / 2, 18);
                cr.$dispose();
            });
            const tLbl = new St.Label({text: '--°', style_class: 'mackali-weather-hour-temp', x_align: Clutter.ActorAlign.CENTER});
            col.add_child(hLbl);
            col.add_child(iconArea);
            col.add_child(tLbl);
            hourlyRow.add_child(col);
            this._hourSlots.push({hLbl, iconArea, iconState, tLbl});
        }
        fg.add_child(hourlyRow);
        this.surface.add_child(fg);

        this._unsub = this._service.subscribe(data => this.update(data));
        this._effectId = this._settings.connect('changed::widgets-weather-effect', () => this.update(this._service.data));
        this.update(this._service.data);
    }

    update(data) {
        if (!data)
            return;
        const override = this._settings.get_string('widgets-weather-effect') || 'auto';
        const live = classifyWmo(data.code, data.isDay);
        let kind = live.kind;
        let condLabel = live.label;
        if (override !== 'auto') {
            kind = override;
            const names = {
                snow: 'Snow',
                rain: 'Rain',
                drizzle: 'Drizzle',
                clear: data.isDay ? 'Clear' : 'Clear Night',
                cloudy: 'Cloudy',
                thunderstorm: 'Storm',
            };
            condLabel = names[override] ?? live.label;
        }

        this._cityLbl.text = data.city;
        this._tempLbl.text = `${data.temp}°`;
        this._condLbl.text = condLabel;
        this._hlLbl.text = `H:${data.high}° L:${data.low}°`;
        this._mainIconState = {kind, isDay: data.isDay};
        this._mainIcon.queue_repaint();
        this._backdrop.setCondition(kind, data.isDay);

        const hours = data.hourly ?? [];
        for (let i = 0; i < this._hourSlots.length; i++) {
            const slot = this._hourSlots[i];
            const hData = hours[i];
            if (!hData)
                continue;
            const hc = override === 'auto' ? classifyWmo(hData.code, hData.isDay).kind : override;
            slot.hLbl.text = String(hData.hour).padStart(2, '0');
            slot.tLbl.text = `${hData.temp}°`;
            slot.iconState.kind = hc;
            slot.iconState.isDay = hData.isDay;
            slot.iconArea.queue_repaint();
        }
    }

    destroy() {
        this._unsub?.();
        if (this._effectId)
            this._settings.disconnect(this._effectId);
        this._effectId = 0;
        this._backdrop?.destroy();
        super.destroy();
    }
}

// ---------------------------------------------------------------------------
// 3. Sunset / Sunrise Solar-Arc Widget
// ---------------------------------------------------------------------------
export class SunWidget extends GlassWidgetCard {
    constructor(opts) {
        super({...opts, id: 'sun', width: SQ_W, height: SQ_H, styleClass: 'mackali-widget-sun'});
        this._service = opts.weatherService;

        // Twilight backdrop & solar arc live inside _blurHost so LiquidGlassEffect
        // clips the exact same rounded corner & Fresnel rim as all other widgets.
        this._bgCanvas = new St.DrawingArea({width: SQ_W, height: SQ_H, reactive: false});
        this._bgCanvas.connect('repaint', area => this._drawBg(area));
        this.addBackdropOverlay(this._bgCanvas);

        // Foreground typography & glowing sun dot stay un-refracted on this.surface
        this._fgCanvas = new St.DrawingArea({width: SQ_W, height: SQ_H, reactive: false});
        this._fgCanvas.connect('repaint', area => this._drawFg(area));
        this.surface.add_child(this._fgCanvas);

        this._unsub = this._service.subscribe(() => this.tick());
        this.tick();
    }

    tick() {
        this._bgCanvas?.queue_repaint();
        this._fgCanvas?.queue_repaint();
    }

    _sunState() {
        const data = this._service?.data;
        const sunrise = data?.sunriseMin ?? (6 * 60 + 27);
        const sunset = data?.sunsetMin ?? (18 * 60 + 38);
        const now = GLib.DateTime.new_now_local();
        const curMin = now.get_hour() * 60 + now.get_minute();
        const isDaytime = curMin >= sunrise && curMin < sunset;
        return {
            sunrise,
            sunset,
            curMin,
            isDaytime,
            heading: isDaytime ? 'SUNSET' : 'SUNRISE',
            mainTime: formatHHMM(isDaytime ? sunset : sunrise),
            footer: isDaytime
                ? `Sunrise: ${formatHHMM(sunrise)}`
                : `Sunset: ${formatHHMM(sunset)}`,
        };
    }

    _drawBg(area) {
        const cr = area.get_context();
        const [sw, sh] = area.get_surface_size();
        const w = SQ_W;
        const h = SQ_H;
        const {sunrise, sunset} = this._sunState();

        cr.save();
        if (sw > 0 && sh > 0)
            cr.scale(sw / w, sh / h);
        if (!this._clipEffect) {
            roundedRectPath(cr, 0, 0, w, h, WIDGET_RADIUS);
            cr.clip();
        }

        // Twilight royal blue glass gradient matching macOS Sunset widget
        const bg = new cairo.LinearGradient(0, 0, 0, h);
        bg.addColorStopRGBA(0, 0.11, 0.25, 0.62, 0.62);
        bg.addColorStopRGBA(0.55, 0.08, 0.17, 0.48, 0.66);
        bg.addColorStopRGBA(1, 0.05, 0.10, 0.30, 0.72);
        cr.setSource(bg);
        cr.rectangle(0, 0, w, h);
        cr.fill();

        // Solar arc curve across full card width
        const horizonY = 109;
        const amp = 21;
        const noon = (sunrise + sunset) / 2;
        const curveY = x => {
            const minAtX = ((x / w) * 1440);
            const phase = ((minAtX - noon) / 1440) * Math.PI * 2;
            return horizonY - Math.cos(phase) * amp;
        };

        // Subtle shaded region below horizon
        cr.setSourceRGBA(0.03, 0.06, 0.18, 0.28);
        cr.rectangle(0, horizonY, w, h - horizonY);
        cr.fill();

        // Horizon line
        cr.setSourceRGBA(1, 1, 1, 0.34);
        cr.setLineWidth(1.0);
        cr.moveTo(0, horizonY);
        cr.lineTo(w, horizonY);
        cr.stroke();

        // Dim curve below horizon
        cr.save();
        cr.rectangle(0, horizonY, w, h - horizonY);
        cr.clip();
        cr.setSourceRGBA(0.70, 0.78, 0.96, 0.42);
        cr.setLineWidth(2.2);
        for (let x = 0; x <= w; x += 2) {
            const y = curveY(x);
            x === 0 ? cr.moveTo(x, y) : cr.lineTo(x, y);
        }
        cr.stroke();
        cr.restore();

        // Bright white curve above horizon
        cr.save();
        cr.rectangle(0, 0, w, horizonY);
        cr.clip();
        cr.setSourceRGBA(1, 1, 1, 0.92);
        cr.setLineWidth(2.4);
        for (let x = 0; x <= w; x += 2) {
            const y = curveY(x);
            x === 0 ? cr.moveTo(x, y) : cr.lineTo(x, y);
        }
        cr.stroke();
        cr.restore();

        cr.restore();
        cr.$dispose();
    }

    _drawFg(area) {
        const cr = area.get_context();
        const [sw, sh] = area.get_surface_size();
        const w = SQ_W;
        const h = SQ_H;
        const {sunrise, sunset, curMin, isDaytime, heading, mainTime, footer} = this._sunState();

        cr.save();
        if (sw > 0 && sh > 0)
            cr.scale(sw / w, sh / h);

        // Small sun icon + SUNSET / SUNRISE label
        cr.save();
        cr.translate(21, 23);
        cr.setSourceRGBA(1, 1, 1, 0.88);
        cr.arc(0, 0, 2.7, 0, Math.PI * 2);
        cr.fill();
        cr.setLineWidth(1.1);
        for (let i = 0; i < 8; i++) {
            const a = (i * Math.PI) / 4;
            cr.moveTo(Math.cos(a) * 4.0, Math.sin(a) * 4.0);
            cr.lineTo(Math.cos(a) * 5.4, Math.sin(a) * 5.4);
        }
        cr.stroke();
        cr.restore();

        cr.selectFontFace('SF Pro Text', cairo.FontSlant.NORMAL, cairo.FontWeight.BOLD);
        cr.setFontSize(10.5);
        cr.setSourceRGBA(1, 1, 1, 0.86);
        cr.moveTo(31, 27);
        cr.showText(heading);

        // Big bold time
        cr.selectFontFace('SF Pro Display', cairo.FontSlant.NORMAL, cairo.FontWeight.BOLD);
        cr.setFontSize(30);
        cr.setSourceRGBA(1, 1, 1, 0.98);
        cr.moveTo(16, 61);
        cr.showText(mainTime);

        // Glowing sun dot at exact current time
        const horizonY = 109;
        const amp = 21;
        const noon = (sunrise + sunset) / 2;
        const dotX = (curMin / 1440) * w;
        const dotY = horizonY - Math.cos(((curMin - noon) / 1440) * Math.PI * 2) * amp;
        const halo = new cairo.RadialGradient(dotX, dotY, 1, dotX, dotY, 13);
        halo.addColorStopRGBA(0, 1, 1, 1, isDaytime ? 0.65 : 0.35);
        halo.addColorStopRGBA(1, 1, 1, 1, 0);
        cr.setSource(halo);
        cr.arc(dotX, dotY, 13, 0, Math.PI * 2);
        cr.fill();

        cr.setSourceRGBA(1, 1, 1, isDaytime ? 1.0 : 0.72);
        cr.arc(dotX, dotY, 4.4, 0, Math.PI * 2);
        cr.fill();

        // Footer ("Sunrise: 06:27")
        cr.selectFontFace('SF Pro Text', cairo.FontSlant.NORMAL, cairo.FontWeight.NORMAL);
        cr.setFontSize(12);
        cr.setSourceRGBA(1, 1, 1, 0.90);
        cr.moveTo(16, h - 16);
        cr.showText(footer);

        cr.restore();
        cr.$dispose();
    }

    destroy() {
        this._unsub?.();
        super.destroy();
    }
}

// ---------------------------------------------------------------------------
// 4. Large Analog Clock Widget
// ---------------------------------------------------------------------------
export class AnalogClockWidget extends GlassWidgetCard {
    constructor(opts) {
        super({...opts, id: 'clock', width: SQ_W, height: SQ_H, styleClass: 'mackali-widget-dark'});
        this._canvas = new St.DrawingArea({width: SQ_W, height: SQ_H});
        this._canvas.connect('repaint', area => this._draw(area));
        this.surface.add_child(this._canvas);
        this.tick();
    }

    tick() {
        this._canvas?.queue_repaint();
    }

    _draw(area) {
        const cr = area.get_context();
        const [w, h] = area.get_surface_size();
        const now = GLib.DateTime.new_now_local();
        drawAnalogDial(
            cr,
            w / 2,
            h / 2,
            Math.min(w, h) / 2 - 11,
            now.get_hour(),
            now.get_minute(),
            now.get_second(),
            true,
            true,
        );
        cr.$dispose();
    }
}

// ---------------------------------------------------------------------------
// 5. Monthly Calendar Widget (red month header + red circular today highlight)
// ---------------------------------------------------------------------------
const MONTHS = [
    'JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE',
    'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER',
];
const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

export class CalendarWidget extends GlassWidgetCard {
    constructor(opts) {
        super({...opts, id: 'calendar', width: SQ_W, height: SQ_H, styleClass: 'mackali-widget-dark'});
        this._dayKey = '';
        this._canvas = new St.DrawingArea({width: SQ_W, height: SQ_H});
        this._canvas.connect('repaint', area => this._draw(area));
        this.surface.add_child(this._canvas);
        this.tick();
    }

    tick() {
        const now = GLib.DateTime.new_now_local();
        const key = `${now.get_year()}-${now.get_month()}-${now.get_day_of_month()}`;
        if (key !== this._dayKey) {
            this._dayKey = key;
            this._canvas?.queue_repaint();
        }
    }

    _draw(area) {
        const cr = area.get_context();
        const [sw, sh] = area.get_surface_size();
        const w = SQ_W;
        const h = SQ_H;
        cr.save();
        if (sw > 0 && sh > 0)
            cr.scale(sw / w, sh / h);
        const now = GLib.DateTime.new_now_local();
        const year = now.get_year();
        const month = now.get_month(); // 1..12
        const today = now.get_day_of_month();

        const firstDay = GLib.DateTime.new_local(year, month, 1, 12, 0, 0);
        // GLib day_of_week: 1=Mon..7=Sun -> convert to 0=Sun..6=Sat
        const startCol = firstDay.get_day_of_week() % 7;
        const daysInMonth = new Date(year, month, 0).getDate();

        const padX = 14;
        const cellW = (w - padX * 2) / 7;

        // Month heading in Apple red (#ff453a)
        cr.selectFontFace('SF Pro Text', cairo.FontSlant.NORMAL, cairo.FontWeight.BOLD);
        cr.setFontSize(11);
        cr.setSourceRGBA(1.0, 0.27, 0.23, 1.0);
        cr.moveTo(padX + 2, 26);
        cr.showText(MONTHS[month - 1]);

        // Weekday header row
        cr.setFontSize(9.5);
        for (let c = 0; c < 7; c++) {
            const isWeekend = c === 0 || c === 6;
            cr.setSourceRGBA(1, 1, 1, isWeekend ? 0.45 : 0.85);
            const txt = WEEKDAYS[c];
            const ext = cr.textExtents(txt);
            const xb = ext.xBearing ?? ext.x_bearing ?? 0;
            const cx = padX + c * cellW + cellW / 2;
            cr.moveTo(cx - (ext.width / 2 + xb), 43);
            cr.showText(txt);
        }

        // Day grid (up to 6 rows)
        const totalCells = startCol + daysInMonth;
        const numRows = Math.ceil(totalCells / 7);
        const gridTop = 55;
        const rowH = (h - gridTop - 10) / Math.max(5, numRows);

        cr.setFontSize(10.5);
        for (let d = 1; d <= daysInMonth; d++) {
            const idx = startCol + (d - 1);
            const col = idx % 7;
            const row = Math.floor(idx / 7);
            const cx = padX + col * cellW + cellW / 2;
            const cy = gridTop + row * rowH + rowH / 2;
            const isToday = d === today;
            const isWeekend = col === 0 || col === 6;

            if (isToday) {
                cr.setSourceRGBA(1.0, 0.27, 0.23, 1.0);
                cr.arc(cx, cy, Math.min(cellW, rowH) * 0.47, 0, Math.PI * 2);
                cr.fill();
                cr.selectFontFace('SF Pro Text', cairo.FontSlant.NORMAL, cairo.FontWeight.BOLD);
                cr.setSourceRGBA(1, 1, 1, 1.0);
            } else {
                cr.selectFontFace('SF Pro Text', cairo.FontSlant.NORMAL, cairo.FontWeight.BOLD);
                cr.setSourceRGBA(1, 1, 1, isWeekend ? 0.45 : 0.94);
            }

            const txt = String(d);
            const ext = cr.textExtents(txt);
            const xb = ext.xBearing ?? ext.x_bearing ?? 0;
            const yb = ext.yBearing ?? ext.y_bearing ?? 0;
            cr.moveTo(cx - (ext.width / 2 + xb), cy - (ext.height / 2 + yb));
            cr.showText(txt);
        }

        cr.restore();
        cr.$dispose();
    }
}
