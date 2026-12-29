// World Clocks (4-city adaptive day/night dials) & Large Analog Clock widgets
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';
import cairo from 'cairo';

import {GlassWidgetCard, SQ_H, SQ_W, WIDE_H, WIDE_W} from './glass.js';

function drawAnalogDial(cr, cx, cy, radius, hours, minutes, seconds, darkFace, detailed) {
    cr.save();
    cr.translate(cx, cy);

    // Subtle soft ambient drop shadow beneath the dial disc
    const shadow = new cairo.RadialGradient(0, detailed ? 3 : 2, radius * 0.72, 0, detailed ? 3 : 2, radius + (detailed ? 7 : 4));
    shadow.addColorStopRGBA(0, 0, 0, 0, detailed ? 0.30 : 0.24);
    shadow.addColorStopRGBA(1, 0, 0, 0, 0.0);
    cr.setSource(shadow);
    cr.arc(0, detailed ? 3 : 2, radius + (detailed ? 7 : 4), 0, Math.PI * 2);
    cr.fill();

    // Subtle glass bezel ring around the large dark analog clock
    if (detailed && darkFace) {
        cr.setSourceRGBA(1, 1, 1, 0.08);
        cr.setLineWidth(1.5);
        cr.arc(0, 0, radius + 1.5, 0, Math.PI * 2);
        cr.stroke();
    }

    // Dial face with gentle radial depth
    const faceGrad = new cairo.RadialGradient(0, -radius * 0.25, radius * 0.1, 0, 0, radius);
    if (darkFace) {
        faceGrad.addColorStopRGBA(0, 0.115, 0.125, 0.155, 0.96);
        faceGrad.addColorStopRGBA(1, 0.065, 0.070, 0.090, 0.98);
    } else {
        faceGrad.addColorStopRGBA(0, 0.99, 0.992, 0.998, 0.99);
        faceGrad.addColorStopRGBA(1, 0.935, 0.945, 0.96, 0.98);
    }
    cr.setSource(faceGrad);
    cr.arc(0, 0, radius, 0, Math.PI * 2);
    cr.fill();

    // Delicate inner bezel rim
    cr.setSourceRGBA(darkFace ? 1 : 0, darkFace ? 1 : 0, darkFace ? 1 : 0, darkFace ? 0.14 : 0.07);
    cr.setLineWidth(1);
    cr.arc(0, 0, radius - 0.5, 0, Math.PI * 2);
    cr.stroke();

    // 60 tick marks on the large analog clock (and subtle 12 hour dots on small dials)
    if (detailed) {
        cr.setLineCap(cairo.LineCap.ROUND);
        for (let i = 0; i < 60; i++) {
            const a = (i * Math.PI) / 30 - Math.PI / 2;
            const major = i % 5 === 0;
            const rOuter = radius - 3.5;
            const rInner = major ? radius - 9.0 : radius - 6.0;
            cr.setSourceRGBA(
                darkFace ? 1 : 0.12,
                darkFace ? 1 : 0.12,
                darkFace ? 1 : 0.14,
                major ? 0.52 : 0.22,
            );
            cr.setLineWidth(major ? 1.45 : 0.85);
            cr.moveTo(Math.cos(a) * rInner, Math.sin(a) * rInner);
            cr.lineTo(Math.cos(a) * rOuter, Math.sin(a) * rOuter);
            cr.stroke();
        }
    }

    // Numerals 1..12 with optical centering
    const fontSize = detailed ? radius * 0.245 : radius * 0.285;
    const numRadius = detailed ? radius * 0.725 : radius * 0.74;
    cr.selectFontFace('SF Pro Rounded', cairo.FontSlant.NORMAL, cairo.FontWeight.BOLD);
    cr.setFontSize(fontSize);
    cr.setSourceRGBA(
        darkFace ? 0.96 : 0.11,
        darkFace ? 0.96 : 0.11,
        darkFace ? 0.98 : 0.13,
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
        cr.setLineWidth(Math.max(1.25, bladeWidth * 0.40));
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
    drawAppleHand(hrAngle, radius * 0.50, detailed ? 4.2 : 2.25, radius * 0.14);
    // Minute hand
    drawAppleHand(minAngle, radius * 0.74, detailed ? 3.5 : 1.95, radius * 0.14);

    // Center hub behind second hand
    cr.setSourceRGBA(handColor[0], handColor[1], handColor[2], 1.0);
    cr.arc(0, 0, detailed ? 4.0 : 2.2, 0, Math.PI * 2);
    cr.fill();

    // Vibrant Apple orange second hand (#ff9500)
    cr.save();
    cr.rotate(secAngle);
    cr.setSourceRGBA(1.0, 0.584, 0.0, 1.0);
    cr.setLineWidth(detailed ? 1.55 : 1.05);
    cr.moveTo(-radius * 0.18, 0);
    cr.lineTo(radius * 0.84, 0);
    cr.stroke();
    cr.arc(0, 0, detailed ? 2.6 : 1.65, 0, Math.PI * 2);
    cr.fill();
    cr.restore();

    // Inner dark pinhole on center pivot
    cr.setSourceRGBA(darkFace ? 0.075 : 0.96, darkFace ? 0.08 : 0.965, darkFace ? 0.10 : 0.975, 1.0);
    cr.arc(0, 0, detailed ? 1.15 : 0.65, 0, Math.PI * 2);
    cr.fill();

    cr.restore();
}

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
        super({
            ...opts,
            id: 'world-clocks',
            title: 'World Clocks',
            width: WIDE_W,
            height: WIDE_H,
            styleClass: 'mackali-widget-glass',
        });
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
                width: 72,
                height: 72,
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
                style_class: 'mackali-world-offset',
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
        drawAnalogDial(cr, w / 2, h / 2, Math.min(w, h) / 2 - 4, hr, min, sec, isNight, false);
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
            const offsetText = diffH === 0 ? '+0HRS' : `${diffH > 0 ? '+' : '−'}${Math.abs(diffH)}HRS`;

            slot.cityLbl.text = city.name;
            slot.dayLbl.text = dayText;
            slot.offsetLbl.text = offsetText;
            slot.dial.queue_repaint();
        }
    }
}

export class AnalogClockWidget extends GlassWidgetCard {
    constructor(opts) {
        super({
            ...opts,
            id: 'clock',
            title: 'Analog Clock',
            width: SQ_W,
            height: SQ_H,
            styleClass: 'mackali-widget-dark',
        });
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
        // Keep ~15px optical breathing room around the dial inside the 176px square card
        drawAnalogDial(
            cr,
            w / 2,
            h / 2,
            Math.min(w, h) / 2 - 15,
            now.get_hour(),
            now.get_minute(),
            now.get_second(),
            true,
            true,
        );
        cr.$dispose();
    }
}
