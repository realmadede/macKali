// Live weather service (Open-Meteo, zero API key) + dynamic animated Cairo weather backdrop
// (falling snow with parallax drift, angled rain/drizzle streaks, drifting clouds, sun glow,
// twinkling stars, and crisp SF-style vector weather icons).
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Soup from 'gi://Soup?version=3.0';
import St from 'gi://St';
import cairo from 'cairo';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const decoder = new TextDecoder();
const REFRESH_SECONDS = 20 * 60;
const ANIM_INTERVAL_MS = 45; // ~22 fps — silky smooth, negligible CPU

export function classifyWmo(code, isDay = true) {
    if (code === 0)
        return {kind: 'clear', label: isDay ? 'Clear' : 'Clear Night'};
    if (code === 1 || code === 2)
        return {kind: 'partly-cloudy', label: 'Partly Cloudy'};
    if (code === 3)
        return {kind: 'cloudy', label: 'Cloudy'};
    if (code === 45 || code === 48)
        return {kind: 'fog', label: 'Fog'};
    if (code >= 51 && code <= 57)
        return {kind: 'drizzle', label: 'Drizzle'};
    if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82))
        return {kind: 'rain', label: 'Rain'};
    if ((code >= 71 && code <= 77) || code === 85 || code === 86)
        return {kind: 'snow', label: 'Snow'};
    if (code >= 95)
        return {kind: 'thunderstorm', label: 'Storm'};
    return {kind: 'cloudy', label: 'Cloudy'};
}

function defaultOfflineWeather() {
    const now = GLib.DateTime.new_now_local();
    const hour = now.get_hour();
    const isDay = hour >= 6 && hour < 19;
    const hourly = [];
    for (let i = 0; i < 6; i++) {
        hourly.push({
            hour: (hour + i) % 24,
            temp: 21 + Math.round(Math.sin(((hour + i) - 9) * 0.35) * 3),
            code: 51,
            isDay: ((hour + i) % 24) >= 6 && ((hour + i) % 24) < 19,
        });
    }
    return {
        city: 'Local',
        temp: 21,
        high: 25,
        low: 17,
        code: 51,
        isDay,
        sunriseMin: 6 * 60 + 27,
        sunsetMin: 18 * 60 + 38,
        hourly,
        live: false,
    };
}

function parseIsoMinutes(iso) {
    if (!iso || typeof iso !== 'string')
        return null;
    const m = iso.match(/T(\d{2}):(\d{2})/);
    if (!m)
        return null;
    return Number(m[1]) * 60 + Number(m[2]);
}

export class WeatherService {
    constructor(settings) {
        this._settings = settings;
        this._session = new Soup.Session({timeout: 12});
        this._listeners = new Set();
        this._destroyed = false;
        this._cancellable = null;
        this._reqSeq = 0;
        this._timer = 0;
        this.data = defaultOfflineWeather();

        this._sigIds = [
            settings.connect('changed::widgets-weather-city', () => this.refresh()),
            settings.connect('changed::widgets-weather-unit', () => this.refresh()),
        ];

        this.refresh();
        this._timer = GLib.timeout_add_seconds(GLib.PRIORITY_LOW, REFRESH_SECONDS, () => {
            this.refresh();
            return GLib.SOURCE_CONTINUE;
        });
    }

    subscribe(fn) {
        this._listeners.add(fn);
        return () => this._listeners.delete(fn);
    }

    _emit() {
        for (const fn of this._listeners) {
            try {
                fn(this.data);
            } catch (e) {
                console.error(`macKali widgets: weather listener error: ${e.message}`);
            }
        }
    }

    _getJson(url, cancellable) {
        return new Promise((resolve, reject) => {
            if (this._destroyed || cancellable?.is_cancelled()) {
                reject(new Error('cancelled'));
                return;
            }
            const msg = Soup.Message.new('GET', url);
            msg.request_headers.append('User-Agent', 'macKali-GNOME-Extension/2.2');
            this._session.send_and_read_async(msg, GLib.PRIORITY_LOW, cancellable ?? null, (sess, res) => {
                if (this._destroyed || cancellable?.is_cancelled()) {
                    reject(new Error('cancelled'));
                    return;
                }
                try {
                    const bytes = sess.send_and_read_finish(res);
                    if (msg.get_status() !== Soup.Status.OK || !bytes) {
                        reject(new Error(`HTTP ${msg.get_status()}`));
                        return;
                    }
                    const text = decoder.decode(bytes.get_data());
                    resolve(JSON.parse(text));
                } catch (e) {
                    reject(e);
                }
            });
        });
    }

    async _resolveLocation(cancellable) {
        const manualCity = (this._settings.get_string('widgets-weather-city') || '').trim();
        if (manualCity) {
            const q = encodeURIComponent(manualCity);
            const geo = await this._getJson(
                `https://geocoding-api.open-meteo.com/v1/search?name=${q}&count=1&language=en&format=json`, cancellable);
            const hit = geo?.results?.[0];
            if (hit)
                return {city: hit.name, lat: hit.latitude, lon: hit.longitude};
        }
        try {
            const ip = await this._getJson('https://ipwho.is/', cancellable);
            if (ip?.success && typeof ip.latitude === 'number' && typeof ip.longitude === 'number')
                return {city: ip.city || ip.region || 'Local', lat: ip.latitude, lon: ip.longitude};
        } catch {}
        const geo2 = await this._getJson('https://get.geojs.io/v1/ip/geo.json', cancellable);
        if (geo2 && geo2.latitude && geo2.longitude) {
            return {
                city: geo2.city || geo2.region || 'Local',
                lat: Number(geo2.latitude),
                lon: Number(geo2.longitude),
            };
        }
        return null;
    }

    async refresh() {
        if (this._destroyed)
            return;
        this._cancellable?.cancel();
        const cancellable = new Gio.Cancellable();
        this._cancellable = cancellable;
        const seq = ++this._reqSeq;
        try {
            const loc = await this._resolveLocation(cancellable);
            if (!loc || this._destroyed || seq !== this._reqSeq || cancellable.is_cancelled())
                return;
            const unit = this._settings.get_string('widgets-weather-unit') === 'fahrenheit'
                ? 'fahrenheit'
                : 'celsius';
            const url = `https://api.open-meteo.com/v1/forecast?latitude=${loc.lat}&longitude=${loc.lon}` +
                `&current=temperature_2m,weather_code,is_day` +
                `&hourly=temperature_2m,weather_code,is_day` +
                `&daily=temperature_2m_max,temperature_2m_min,sunrise,sunset` +
                `&temperature_unit=${unit}&timezone=auto&forecast_days=2`;
            const w = await this._getJson(url, cancellable);
            if (!w?.current || this._destroyed || seq !== this._reqSeq || cancellable.is_cancelled())
                return;

            const curTime = w.current.time || '';
            const curHourPrefix = curTime.slice(0, 13); // YYYY-MM-DDTHH
            const times = w.hourly?.time ?? [];
            const temps = w.hourly?.temperature_2m ?? [];
            const codes = w.hourly?.weather_code ?? [];
            const days = w.hourly?.is_day ?? [];

            let startIdx = times.findIndex(t => t.startsWith(curHourPrefix));
            if (startIdx < 0)
                startIdx = 0;
            const hourly = [];
            for (let i = 0; i < 6 && startIdx + i < times.length; i++) {
                const idx = startIdx + i;
                const hh = Number((times[idx] || '').slice(11, 13));
                hourly.push({
                    hour: Number.isNaN(hh) ? (i % 24) : hh,
                    temp: Math.round(temps[idx] ?? w.current.temperature_2m),
                    code: codes[idx] ?? w.current.weather_code,
                    isDay: Boolean(days[idx] ?? 1),
                });
            }

            const sunriseMin = parseIsoMinutes(w.daily?.sunrise?.[0]) ?? (6 * 60 + 27);
            const sunsetMin = parseIsoMinutes(w.daily?.sunset?.[0]) ?? (18 * 60 + 38);

            this.data = {
                city: loc.city,
                temp: Math.round(w.current.temperature_2m),
                high: Math.round(w.daily?.temperature_2m_max?.[0] ?? w.current.temperature_2m),
                low: Math.round(w.daily?.temperature_2m_min?.[0] ?? w.current.temperature_2m),
                code: w.current.weather_code ?? 0,
                isDay: Boolean(w.current.is_day),
                sunriseMin,
                sunsetMin,
                hourly,
                live: true,
            };
            this._emit();
        } catch {
            // Keep last valid or offline fallback silently
        }
    }

    destroy() {
        this._destroyed = true;
        this._cancellable?.cancel();
        this._cancellable = null;
        if (this._timer)
            GLib.source_remove(this._timer);
        this._timer = 0;
        for (const id of this._sigIds)
            this._settings.disconnect(id);
        this._sigIds = [];
        try {
            this._session?.abort();
        } catch {}
        this._session = null;
        this._listeners.clear();
    }
}

// ---------------------------------------------------------------------------
// Crisp Cairo vector weather icons (cloud, rain, drizzle, snow, sun, moon, storm)
// ---------------------------------------------------------------------------
export function drawWeatherIcon(cr, kind, isDay, cx, cy, size) {
    cr.save();
    cr.translate(cx, cy);
    const s = size / 24;
    cr.scale(s, s);
    cr.setLineCap(cairo.LineCap.ROUND);
    cr.setLineJoin(cairo.LineJoin.ROUND);

    const drawCloud = (ox, oy, sc, alpha = 0.96) => {
        cr.save();
        cr.translate(ox, oy);
        cr.scale(sc, sc);
        cr.setSourceRGBA(1, 1, 1, alpha);
        cr.newSubPath();
        cr.arc(-3.6, 1.4, 3.6, Math.PI * 0.5, Math.PI * 1.5);
        cr.arc(-0.4, -1.5, 4.4, Math.PI * 1.05, Math.PI * 1.92);
        cr.arc(4.2, 0.8, 3.2, Math.PI * 1.45, Math.PI * 0.5);
        cr.closePath();
        cr.fill();
        cr.restore();
    };

    const drawSun = (ox, oy, r) => {
        cr.save();
        cr.translate(ox, oy);
        cr.setSourceRGBA(1.0, 0.84, 0.22, 1.0);
        cr.arc(0, 0, r, 0, Math.PI * 2);
        cr.fill();
        cr.setLineWidth(1.6);
        for (let i = 0; i < 8; i++) {
            const a = (i * Math.PI) / 4;
            cr.moveTo(Math.cos(a) * (r + 2.0), Math.sin(a) * (r + 2.0));
            cr.lineTo(Math.cos(a) * (r + 3.8), Math.sin(a) * (r + 3.8));
        }
        cr.stroke();
        cr.restore();
    };

    if (kind === 'clear') {
        if (isDay) {
            drawSun(0, 0, 4.6);
        } else {
            // Crescent moon
            cr.setSourceRGBA(0.95, 0.97, 1.0, 0.95);
            cr.arc(0, 0, 6.2, 0.35, Math.PI * 1.75);
            cr.arc(2.8, -1.8, 5.2, Math.PI * 1.48, 0.58, true);
            cr.closePath();
            cr.fill();
        }
    } else if (kind === 'partly-cloudy') {
        if (isDay)
            drawSun(3.8, -3.6, 3.3);
        drawCloud(-1.0, 1.8, 1.0);
    } else if (kind === 'cloudy' || kind === 'fog') {
        drawCloud(0, 0.5, 1.08, 0.94);
        if (kind === 'fog') {
            cr.setSourceRGBA(1, 1, 1, 0.7);
            cr.setLineWidth(1.5);
            cr.moveTo(-6, 7.2);
            cr.lineTo(6, 7.2);
            cr.moveTo(-4, 9.8);
            cr.lineTo(4, 9.8);
            cr.stroke();
        }
    } else if (kind === 'drizzle') {
        drawCloud(0, -2.2, 0.95);
        cr.setSourceRGBA(0.76, 0.90, 1.0, 0.95);
        for (const [dx, dy] of [[-4, 5.4], [-1.2, 5.4], [1.6, 5.4], [4.2, 5.4], [-2.6, 8.2], [0.2, 8.2], [3.0, 8.2]]) {
            cr.arc(dx, dy, 0.95, 0, Math.PI * 2);
            cr.fill();
        }
    } else if (kind === 'rain') {
        drawCloud(0, -2.5, 0.95);
        cr.setSourceRGBA(0.62, 0.86, 1.0, 0.95);
        cr.setLineWidth(1.55);
        for (const dx of [-4.2, -1.2, 1.8, 4.6]) {
            cr.moveTo(dx + 0.8, 4.6);
            cr.lineTo(dx - 0.8, 9.2);
        }
        cr.stroke();
    } else if (kind === 'snow') {
        drawCloud(0, -2.6, 0.92);
        cr.setSourceRGBA(0.92, 0.97, 1.0, 0.98);
        for (const [dx, dy, r] of [[-4.2, 5.8, 1.3], [0, 5.2, 1.4], [4.2, 5.8, 1.3], [-2.2, 8.8, 1.2], [2.2, 8.8, 1.2]]) {
            cr.arc(dx, dy, r, 0, Math.PI * 2);
            cr.fill();
        }
    } else if (kind === 'thunderstorm') {
        drawCloud(0, -2.8, 0.94);
        cr.setSourceRGBA(1.0, 0.84, 0.22, 1.0);
        cr.moveTo(0.8, 3.2);
        cr.lineTo(-2.4, 7.2);
        cr.lineTo(0.2, 7.2);
        cr.lineTo(-1.4, 10.6);
        cr.lineTo(3.2, 6.0);
        cr.lineTo(0.6, 6.0);
        cr.closePath();
        cr.fill();
    }
    cr.restore();
}

// ---------------------------------------------------------------------------
// Rounded rect helper for Cairo clipping
// ---------------------------------------------------------------------------
export function roundedRectPath(cr, x, y, w, h, r) {
    const rad = Math.min(r, w / 2, h / 2);
    cr.newSubPath();
    cr.arc(x + w - rad, y + rad, rad, -Math.PI / 2, 0);
    cr.arc(x + w - rad, y + h - rad, rad, 0, Math.PI / 2);
    cr.arc(x + rad, y + h - rad, rad, Math.PI / 2, Math.PI);
    cr.arc(x + rad, y + rad, rad, Math.PI, Math.PI * 1.5);
    cr.closePath();
}

// ---------------------------------------------------------------------------
// Dynamic animated Weather Backdrop (falling snow, rain/drizzle, drifting clouds,
// twinkling stars, warm sun glow — clipped strictly to the 22px rounded card)
// ---------------------------------------------------------------------------
export class WeatherBackdrop {
    constructor(width, height, radius = 22) {
        this._w = width;
        this._h = height;
        this._r = radius;
        this._kind = 'drizzle';
        this._isDay = true;
        this._t = 0;
        this._timer = 0;
        this._flash = 0;
        this._particles = [];
        this._clouds = [];

        this.actor = new St.DrawingArea({
            width,
            height,
            reactive: false,
        });
        this.actor.connect('repaint', area => this._draw(area));
        this._initParticles();
        this._startAnim();
    }

    setCondition(kind, isDay) {
        const changed = kind !== this._kind || isDay !== this._isDay;
        this._kind = kind;
        this._isDay = isDay;
        if (changed) {
            this._initParticles();
            this.actor.queue_repaint();
        }
    }

    _initParticles() {
        this._particles = [];
        this._clouds = [];
        const w = this._w;
        const h = this._h;

        // Soft drifting cloud wisps for overcast / rain / drizzle / snow / storm
        for (let i = 0; i < 6; i++) {
            this._clouds.push({
                x: (i / 6) * (w + 120) - 60,
                y: 12 + (i % 3) * 18,
                rx: 56 + (i % 3) * 26,
                ry: 20 + (i % 2) * 10,
                speed: 0.14 + (i % 3) * 0.08,
                alpha: 0.06 + (i % 3) * 0.025,
            });
        }

        if (this._kind === 'snow') {
            // 42 layered parallax snowflakes with individual drift phase & fall speed
            for (let i = 0; i < 42; i++) {
                const depth = 0.35 + Math.random() * 0.65;
                this._particles.push({
                    x: Math.random() * w,
                    y: Math.random() * h,
                    r: 1.1 + depth * 2.3,
                    vy: 0.38 + depth * 0.95,
                    vx: -0.18 + Math.random() * 0.36,
                    phase: Math.random() * Math.PI * 2,
                    sway: 0.25 + depth * 0.55,
                    alpha: 0.35 + depth * 0.58,
                    sparkle: depth > 0.82,
                });
            }
        } else if (this._kind === 'rain' || this._kind === 'drizzle' || this._kind === 'thunderstorm') {
            const count = this._kind === 'drizzle' ? 28 : 42;
            for (let i = 0; i < count; i++) {
                const depth = 0.4 + Math.random() * 0.6;
                this._particles.push({
                    x: Math.random() * (w + 40),
                    y: Math.random() * h,
                    len: (this._kind === 'drizzle' ? 7 : 12) + depth * 9,
                    vy: (this._kind === 'drizzle' ? 2.6 : 4.6) + depth * 2.4,
                    vx: -(this._kind === 'drizzle' ? 0.85 : 1.4) * depth,
                    alpha: (this._kind === 'drizzle' ? 0.18 : 0.24) + depth * 0.26,
                });
            }
        } else if (this._kind === 'clear' && !this._isDay) {
            // Twinkling night stars
            for (let i = 0; i < 28; i++) {
                this._particles.push({
                    x: 10 + Math.random() * (w - 20),
                    y: 8 + Math.random() * (h * 0.72),
                    r: 0.7 + Math.random() * 1.1,
                    phase: Math.random() * Math.PI * 2,
                    speed: 0.04 + Math.random() * 0.06,
                });
            }
        }
    }

    _isOccludedByWindow() {
        try {
            const ws = global.workspace_manager?.get_active_workspace();
            if (!ws)
                return false;
            const primaryIdx = Main.layoutManager.primaryIndex ?? 0;
            for (const win of ws.list_windows()) {
                if (win.minimized || win.get_monitor() !== primaryIdx)
                    continue;
                if (win.is_fullscreen() || (win.maximized_horizontally && win.maximized_vertically))
                    return true;
            }
        } catch {}
        return false;
    }

    _startAnim() {
        if (this._timer)
            return;
        this._timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT_IDLE, ANIM_INTERVAL_MS, () => {
            if (!this.actor || !this.actor.visible || Main.sessionMode.isLocked)
                return GLib.SOURCE_CONTINUE;
            // Skip continuous 22fps repaints when static daytime clear sky or occluded by a maximized window
            if ((this._kind === 'clear' && this._isDay) || this._isOccludedByWindow())
                return GLib.SOURCE_CONTINUE;
            this._step();
            this.actor.queue_repaint();
            return GLib.SOURCE_CONTINUE;
        });
    }

    _step() {
        this._t += 0.045;
        const w = this._w;
        const h = this._h;

        for (const c of this._clouds) {
            c.x += c.speed;
            if (c.x - c.rx > w + 20)
                c.x = -c.rx - 20;
        }

        if (this._kind === 'snow') {
            for (const p of this._particles) {
                p.y += p.vy;
                p.x += p.vx + Math.sin(this._t * 1.1 + p.phase) * p.sway;
                if (p.y > h + 6) {
                    p.y = -6;
                    p.x = Math.random() * w;
                }
                if (p.x < -8)
                    p.x = w + 8;
                else if (p.x > w + 8)
                    p.x = -8;
            }
        } else if (this._kind === 'rain' || this._kind === 'drizzle' || this._kind === 'thunderstorm') {
            for (const p of this._particles) {
                p.y += p.vy;
                p.x += p.vx;
                if (p.y > h + p.len) {
                    p.y = -p.len - Math.random() * 20;
                    p.x = Math.random() * (w + 40);
                }
            }
            if (this._kind === 'thunderstorm') {
                if (this._flash > 0)
                    this._flash = Math.max(0, this._flash - 0.14);
                else if (Math.random() < 0.006)
                    this._flash = 0.55;
            }
        }
    }

    _draw(area) {
        const cr = area.get_context();
        const [sw, sh] = area.get_surface_size();
        const w = this._w;
        const h = this._h;

        cr.save();
        if (sw > 0 && sh > 0)
            cr.scale(sw / w, sh / h);
        roundedRectPath(cr, 0, 0, w, h, this._r);
        cr.clip();

        // Atmospheric translucent sky gradient
        const grad = new cairo.LinearGradient(0, 0, w * 0.2, h);
        if (this._kind === 'snow') {
            grad.addColorStopRGBA(0, 0.22, 0.34, 0.50, 0.72);
            grad.addColorStopRGBA(1, 0.36, 0.48, 0.64, 0.62);
        } else if (this._kind === 'drizzle' || this._kind === 'rain') {
            grad.addColorStopRGBA(0, 0.22, 0.28, 0.37, 0.74);
            grad.addColorStopRGBA(1, 0.31, 0.38, 0.48, 0.64);
        } else if (this._kind === 'thunderstorm') {
            grad.addColorStopRGBA(0, 0.12, 0.16, 0.26, 0.80);
            grad.addColorStopRGBA(1, 0.22, 0.27, 0.38, 0.70);
        } else if (this._kind === 'clear' && this._isDay) {
            grad.addColorStopRGBA(0, 0.14, 0.45, 0.82, 0.72);
            grad.addColorStopRGBA(1, 0.32, 0.62, 0.90, 0.60);
        } else if (this._kind === 'clear' && !this._isDay) {
            grad.addColorStopRGBA(0, 0.06, 0.10, 0.24, 0.78);
            grad.addColorStopRGBA(1, 0.14, 0.21, 0.40, 0.68);
        } else {
            grad.addColorStopRGBA(0, 0.20, 0.30, 0.44, 0.72);
            grad.addColorStopRGBA(1, 0.30, 0.40, 0.54, 0.62);
        }
        cr.setSource(grad);
        cr.rectangle(0, 0, w, h);
        cr.fill();

        // Warm sun radiance on clear/partly-cloudy daytime
        if ((this._kind === 'clear' || this._kind === 'partly-cloudy') && this._isDay) {
            const pulse = 1 + Math.sin(this._t * 0.5) * 0.06;
            const sun = new cairo.RadialGradient(w * 0.86, h * 0.18, 4, w * 0.86, h * 0.18, 120 * pulse);
            sun.addColorStopRGBA(0, 1.0, 0.95, 0.72, 0.34);
            sun.addColorStopRGBA(0.5, 1.0, 0.88, 0.55, 0.10);
            sun.addColorStopRGBA(1, 1.0, 0.85, 0.5, 0.0);
            cr.setSource(sun);
            cr.rectangle(0, 0, w, h);
            cr.fill();
        }

        // Drifting soft cloud wisps
        if (this._kind !== 'clear') {
            for (const c of this._clouds) {
                cr.save();
                cr.translate(c.x, c.y);
                cr.scale(1, c.ry / c.rx);
                const cg = new cairo.RadialGradient(0, 0, 2, 0, 0, c.rx);
                cg.addColorStopRGBA(0, 0.92, 0.96, 1.0, c.alpha);
                cg.addColorStopRGBA(1, 0.92, 0.96, 1.0, 0.0);
                cr.setSource(cg);
                cr.arc(0, 0, c.rx, 0, Math.PI * 2);
                cr.fill();
                cr.restore();
            }
        }

        // Dynamic precipitation / stars layer
        if (this._kind === 'snow') {
            for (const p of this._particles) {
                // Soft outer snowflake glow
                const sg = new cairo.RadialGradient(p.x, p.y, 0.2, p.x, p.y, p.r * 1.9);
                sg.addColorStopRGBA(0, 1, 1, 1, p.alpha);
                sg.addColorStopRGBA(0.55, 0.94, 0.98, 1, p.alpha * 0.55);
                sg.addColorStopRGBA(1, 0.9, 0.96, 1, 0);
                cr.setSource(sg);
                cr.arc(p.x, p.y, p.r * 1.9, 0, Math.PI * 2);
                cr.fill();
                if (p.sparkle) {
                    cr.setSourceRGBA(1, 1, 1, p.alpha * 0.85);
                    cr.setLineWidth(0.75);
                    const arm = p.r * 1.25;
                    for (let k = 0; k < 3; k++) {
                        const a = (k * Math.PI) / 3 + this._t * 0.25;
                        cr.moveTo(p.x - Math.cos(a) * arm, p.y - Math.sin(a) * arm);
                        cr.lineTo(p.x + Math.cos(a) * arm, p.y + Math.sin(a) * arm);
                    }
                    cr.stroke();
                }
            }
        } else if (this._kind === 'rain' || this._kind === 'drizzle' || this._kind === 'thunderstorm') {
            cr.setLineCap(cairo.LineCap.ROUND);
            cr.setLineWidth(this._kind === 'drizzle' ? 1.05 : 1.25);
            for (const p of this._particles) {
                const rg = new cairo.LinearGradient(p.x, p.y, p.x + p.vx * 2.2, p.y + p.len);
                rg.addColorStopRGBA(0, 0.85, 0.93, 1.0, 0.0);
                rg.addColorStopRGBA(1, 0.88, 0.95, 1.0, p.alpha);
                cr.setSource(rg);
                cr.moveTo(p.x, p.y);
                cr.lineTo(p.x + p.vx * 2.2, p.y + p.len);
                cr.stroke();
            }
            if (this._flash > 0.01) {
                cr.setSourceRGBA(0.92, 0.96, 1.0, this._flash * 0.35);
                cr.rectangle(0, 0, w, h);
                cr.fill();
            }
        } else if (this._kind === 'clear' && !this._isDay) {
            for (const p of this._particles) {
                const tw = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(this._t * 1.6 + p.phase));
                cr.setSourceRGBA(0.95, 0.97, 1.0, tw * 0.85);
                cr.arc(p.x, p.y, p.r, 0, Math.PI * 2);
                cr.fill();
            }
        }

        // Subtle glass specular top sheen
        const sheen = new cairo.LinearGradient(0, 0, 0, h * 0.42);
        sheen.addColorStopRGBA(0, 1, 1, 1, 0.14);
        sheen.addColorStopRGBA(1, 1, 1, 1, 0.0);
        cr.setSource(sheen);
        cr.rectangle(0, 0, w, h * 0.42);
        cr.fill();

        cr.restore();
        cr.$dispose();
    }

    destroy() {
        if (this._timer)
            GLib.source_remove(this._timer);
        this._timer = 0;
        this.actor?.destroy();
        this.actor = null;
    }
}
