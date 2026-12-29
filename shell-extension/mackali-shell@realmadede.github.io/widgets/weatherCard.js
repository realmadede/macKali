// Live Animated Weather (2x1) & Sunrise/Sunset Solar-Arc (1x1) widgets
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';
import cairo from 'cairo';

import {GlassWidgetCard, SQ_H, SQ_W, WIDE_H, WIDE_W, WIDGET_RADIUS} from './glass.js';
import {classifyWmo, drawWeatherIcon, roundedRectPath, WeatherBackdrop} from './weather.js';

function formatHHMM(totalMinutes) {
    const mins = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export class WeatherWidget extends GlassWidgetCard {
    constructor(opts) {
        super({
            ...opts,
            id: 'weather',
            title: 'Weather',
            width: WIDE_W,
            height: WIDE_H,
            styleClass: 'mackali-widget-weather',
        });
        this._settings = opts.settings;
        this._service = opts.weatherService;
        this._iconPhase = 0;

        this._backdrop = new WeatherBackdrop(WIDE_W, WIDE_H, WIDGET_RADIUS, t => {
            this._iconPhase = t;
            this._mainIcon?.queue_repaint();
        }, !this._clipEffect);
        this.addBackdropOverlay(this._backdrop.actor);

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
            text: 'H:25°  L:17°',
            style_class: 'mackali-weather-hl',
            x_align: Clutter.ActorAlign.END,
        });
        rightCol.add_child(this._mainIcon);
        rightCol.add_child(this._condLbl);
        rightCol.add_child(this._hlLbl);

        topRow.add_child(leftCol);
        topRow.add_child(rightCol);
        fg.add_child(topRow);

        // Subtle translucent divider separating hero summary from hourly forecast strip
        const divider = new St.Widget({
            style_class: 'mackali-weather-divider',
            x_expand: true,
        });
        fg.add_child(divider);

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
        this._hlLbl.text = `H:${data.high}°  L:${data.low}°`;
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

export class SunWidget extends GlassWidgetCard {
    constructor(opts) {
        super({
            ...opts,
            id: 'sun',
            title: 'Sunrise & Sunset',
            width: SQ_W,
            height: SQ_H,
            styleClass: 'mackali-widget-sun',
        });
        this._service = opts.weatherService;

        // Twilight backdrop & solar arc live inside _blurHost so LiquidGlassEffect
        // clips the exact same rounded corner, specular rim & monochrome mode.
        this._bgCanvas = new St.DrawingArea({width: SQ_W, height: SQ_H, reactive: false});
        this._bgCanvas.connect('repaint', area => this._drawBg(area));
        this.addBackdropOverlay(this._bgCanvas);

        // Foreground typography & glowing sun dot stay sharp on this.surface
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
        const {sunrise, sunset, curMin, isDaytime} = this._sunState();

        cr.save();
        if (sw > 0 && sh > 0)
            cr.scale(sw / w, sh / h);
        if (!this._clipEffect) {
            roundedRectPath(cr, 0, 0, w, h, WIDGET_RADIUS);
            cr.clip();
        }

        // Translucent Tahoe twilight glass gradient so wallpaper softly breathes through
        const bg = new cairo.LinearGradient(0, 0, 0, h);
        bg.addColorStopRGBA(0, 0.11, 0.27, 0.64, 0.54);
        bg.addColorStopRGBA(0.56, 0.08, 0.18, 0.48, 0.58);
        bg.addColorStopRGBA(1, 0.05, 0.10, 0.28, 0.64);
        cr.setSource(bg);
        cr.rectangle(0, 0, w, h);
        cr.fill();

        const horizonY = 110;
        const amp = 21;
        const noon = (sunrise + sunset) / 2;
        const curveY = x => {
            const minAtX = ((x / w) * 1440);
            const phase = ((minAtX - noon) / 1440) * Math.PI * 2;
            return horizonY - Math.cos(phase) * amp;
        };

        // Soft warm horizon glow anchored around current solar azimuth
        const dotX = (curMin / 1440) * w;
        const glow = new cairo.RadialGradient(dotX, horizonY, 2, dotX, horizonY, 64);
        if (isDaytime) {
            glow.addColorStopRGBA(0, 1.0, 0.78, 0.36, 0.28);
            glow.addColorStopRGBA(0.55, 0.98, 0.62, 0.28, 0.10);
            glow.addColorStopRGBA(1, 0.95, 0.55, 0.25, 0.0);
        } else {
            glow.addColorStopRGBA(0, 0.46, 0.66, 1.0, 0.22);
            glow.addColorStopRGBA(1, 0.35, 0.55, 0.95, 0.0);
        }
        cr.setSource(glow);
        cr.rectangle(0, 0, w, h);
        cr.fill();

        // Subtle shaded region below horizon
        cr.setSourceRGBA(0.03, 0.06, 0.18, 0.24);
        cr.rectangle(0, horizonY, w, h - horizonY);
        cr.fill();

        // Crisp hairline horizon
        cr.setSourceRGBA(1, 1, 1, 0.30);
        cr.setLineWidth(1.0);
        cr.moveTo(0, horizonY);
        cr.lineTo(w, horizonY);
        cr.stroke();

        // Dim curve below horizon
        cr.save();
        cr.rectangle(0, horizonY, w, h - horizonY);
        cr.clip();
        cr.setSourceRGBA(0.72, 0.80, 0.98, 0.40);
        cr.setLineWidth(2.1);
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
        cr.setSourceRGBA(1, 1, 1, 0.94);
        cr.setLineWidth(2.35);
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
        cr.translate(21, 24);
        cr.setSourceRGBA(1, 1, 1, 0.86);
        cr.arc(0, 0, 2.6, 0, Math.PI * 2);
        cr.fill();
        cr.setLineWidth(1.1);
        for (let i = 0; i < 8; i++) {
            const a = (i * Math.PI) / 4;
            cr.moveTo(Math.cos(a) * 3.9, Math.sin(a) * 3.9);
            cr.lineTo(Math.cos(a) * 5.3, Math.sin(a) * 5.3);
        }
        cr.stroke();
        cr.restore();

        cr.selectFontFace('SF Pro Text', cairo.FontSlant.NORMAL, cairo.FontWeight.BOLD);
        cr.setFontSize(10.5);
        cr.setSourceRGBA(1, 1, 1, 0.84);
        cr.moveTo(31, 28);
        cr.showText(heading);

        // Big bold time
        cr.selectFontFace('SF Pro Display', cairo.FontSlant.NORMAL, cairo.FontWeight.BOLD);
        cr.setFontSize(30);
        cr.setSourceRGBA(1, 1, 1, 0.98);
        cr.moveTo(16, 63);
        cr.showText(mainTime);

        // Glowing sun dot at exact current time
        const horizonY = 110;
        const amp = 21;
        const noon = (sunrise + sunset) / 2;
        const dotX = (curMin / 1440) * w;
        const dotY = horizonY - Math.cos(((curMin - noon) / 1440) * Math.PI * 2) * amp;
        const halo = new cairo.RadialGradient(dotX, dotY, 1, dotX, dotY, 14);
        halo.addColorStopRGBA(0, 1, isDaytime ? 0.96 : 1, isDaytime ? 0.82 : 1, isDaytime ? 0.72 : 0.38);
        halo.addColorStopRGBA(1, 1, 1, 1, 0);
        cr.setSource(halo);
        cr.arc(dotX, dotY, 14, 0, Math.PI * 2);
        cr.fill();

        cr.setSourceRGBA(1, 1, 1, isDaytime ? 1.0 : 0.78);
        cr.arc(dotX, dotY, 4.3, 0, Math.PI * 2);
        cr.fill();

        // Footer ("Sunrise: 06:27")
        cr.selectFontFace('SF Pro Text', cairo.FontSlant.NORMAL, cairo.FontWeight.NORMAL);
        cr.setFontSize(11.5);
        cr.setSourceRGBA(1, 1, 1, 0.88);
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
