// Monthly Calendar Widget (Apple red month header + optically centered red today circle)
import GLib from 'gi://GLib';
import St from 'gi://St';
import cairo from 'cairo';

import {GlassWidgetCard, SQ_H, SQ_W} from './glass.js';

const MONTHS = [
    'JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE',
    'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER',
];
const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

export class CalendarWidget extends GlassWidgetCard {
    constructor(opts) {
        super({
            ...opts,
            id: 'calendar',
            title: 'Calendar',
            width: SQ_W,
            height: SQ_H,
            styleClass: 'mackali-widget-dark',
        });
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

        // Month heading in Apple red (#ff453a) with crisp subtle letter tracking
        cr.selectFontFace('SF Pro Text', cairo.FontSlant.NORMAL, cairo.FontWeight.BOLD);
        cr.setFontSize(10.5);
        cr.setSourceRGBA(1.0, 0.27, 0.23, 1.0);
        let mx = padX + 2;
        const monthText = MONTHS[month - 1];
        for (const ch of monthText) {
            cr.moveTo(mx, 27);
            cr.showText(ch);
            const ext = cr.textExtents(ch);
            mx += (ext.xAdvance ?? ext.x_advance ?? ext.width) + 0.45;
        }

        // Muted weekday header row
        cr.selectFontFace('SF Pro Text', cairo.FontSlant.NORMAL, cairo.FontWeight.BOLD);
        cr.setFontSize(9.2);
        for (let c = 0; c < 7; c++) {
            const isWeekend = c === 0 || c === 6;
            cr.setSourceRGBA(1, 1, 1, isWeekend ? 0.34 : 0.58);
            const txt = WEEKDAYS[c];
            const ext = cr.textExtents(txt);
            const xb = ext.xBearing ?? ext.x_bearing ?? 0;
            const cx = padX + c * cellW + cellW / 2;
            cr.moveTo(cx - (ext.width / 2 + xb), 44);
            cr.showText(txt);
        }

        // Subtle hairline divider under weekdays
        cr.setSourceRGBA(1, 1, 1, 0.09);
        cr.setLineWidth(0.75);
        cr.moveTo(padX, 50);
        cr.lineTo(w - padX, 50);
        cr.stroke();

        // Day grid (5 or 6 rows)
        const totalCells = startCol + daysInMonth;
        const numRows = Math.ceil(totalCells / 7);
        const gridTop = 55;
        const rowH = (h - gridTop - 12) / Math.max(5, numRows);

        cr.selectFontFace('SF Pro Text', cairo.FontSlant.NORMAL, cairo.FontWeight.BOLD);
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
                const rad = Math.min(cellW, rowH) * 0.46;
                cr.setSourceRGBA(1.0, 0.231, 0.188, 1.0); // Apple #FF3B30
                cr.arc(cx, cy, rad, 0, Math.PI * 2);
                cr.fill();
                cr.setSourceRGBA(1, 1, 1, 1.0);
            } else {
                cr.setSourceRGBA(1, 1, 1, isWeekend ? 0.42 : 0.94);
            }

            const txt = String(d);
            const ext = cr.textExtents(txt);
            const xb = ext.xBearing ?? ext.x_bearing ?? 0;
            const yb = ext.yBearing ?? ext.y_bearing ?? 0;
            // Exact bounding-box optical centering
            cr.moveTo(cx - (ext.width / 2 + xb), cy - (ext.height / 2 + yb));
            cr.showText(txt);
        }

        cr.restore();
        cr.$dispose();
    }
}
