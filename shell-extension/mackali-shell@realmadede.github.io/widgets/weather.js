// Live weather service (Open-Meteo, zero API key) + dynamic animated Cairo weather backdrop
// (falling snow with parallax drift, angled rain/drizzle streaks, drifting clouds, sun glow,
// twinkling stars, and crisp SF-style vector weather icons).
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Soup from 'gi://Soup?version=3.0';
import St from 'gi://St';
import cairo from 'cairo';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const decoder = new TextDecoder();
const REFRESH_SECONDS = 20 * 60;
const ANIM_INTERVAL_MS = 26; // ~38 fps with dt-based physics — silky smooth, low CPU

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
// Optional `phase` (seconds) subtly animates the main condition icon.
// ---------------------------------------------------------------------------
export function drawWeatherIcon(cr, kind, isDay, cx, cy, size, phase = 0) {
    cr.save();
    cr.translate(cx, cy);
    const s = size / 24;
    cr.scale(s, s);
    cr.setLineCap(cairo.LineCap.ROUND);
    cr.setLineJoin(cairo.LineJoin.ROUND);

    const bob = phase ? Math.sin(phase * 1.4) * 0.55 : 0;

    const drawCloud = (ox, oy, sc, alpha = 0.96) => {
        cr.save();
        cr.translate(ox, oy + bob);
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
        const pulse = phase ? 1 + Math.sin(phase * 1.8) * 0.05 : 1;
        cr.setSourceRGBA(1.0, 0.84, 0.22, 1.0);
        cr.arc(0, 0, r * pulse, 0, Math.PI * 2);
        cr.fill();
        cr.setLineWidth(1.6);
        const rot = phase * 0.35;
        for (let i = 0; i < 8; i++) {
            const a = (i * Math.PI) / 4 + rot;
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
            // Crescent moon with gentle tilt
            cr.save();
            cr.rotate(phase ? Math.sin(phase * 0.9) * 0.06 : 0);
            cr.setSourceRGBA(0.95, 0.97, 1.0, 0.95);
            cr.arc(0, 0, 6.2, 0.35, Math.PI * 1.75);
            cr.arc(2.8, -1.8, 5.2, Math.PI * 1.48, 0.58, true);
            cr.closePath();
            cr.fill();
            cr.restore();
        }
    } else if (kind === 'partly-cloudy') {
        if (isDay)
            drawSun(3.8, -3.6, 3.3);
        drawCloud(-1.0, 1.8, 1.0);
    } else if (kind === 'cloudy' || kind === 'fog') {
        drawCloud(0, 0.5, 1.08, 0.94);
        if (kind === 'fog') {
            const drift = phase ? Math.sin(phase * 1.2) * 1.2 : 0;
            cr.setSourceRGBA(1, 1, 1, 0.72);
            cr.setLineWidth(1.5);
            cr.moveTo(-6 + drift, 7.2);
            cr.lineTo(6 + drift, 7.2);
            cr.moveTo(-4 - drift, 9.8);
            cr.lineTo(4 - drift, 9.8);
            cr.stroke();
        }
    } else if (kind === 'drizzle') {
        drawCloud(0, -2.2, 0.95);
        cr.setSourceRGBA(0.76, 0.90, 1.0, 0.95);
        const dropPts = [[-4, 5.4], [-1.2, 5.4], [1.6, 5.4], [4.2, 5.4], [-2.6, 8.2], [0.2, 8.2], [3.0, 8.2]];
        for (let i = 0; i < dropPts.length; i++) {
            const [dx, dy] = dropPts[i];
            const shift = phase ? ((phase * 3.8 + i * 0.9) % 3.4) : 0;
            cr.arc(dx - shift * 0.25, 4.4 + ((dy - 4.4 + shift) % 5.6), 0.95, 0, Math.PI * 2);
            cr.fill();
        }
    } else if (kind === 'rain') {
        drawCloud(0, -2.5, 0.95);
        cr.setSourceRGBA(0.62, 0.86, 1.0, 0.95);
        cr.setLineWidth(1.55);
        const xs = [-4.2, -1.2, 1.8, 4.6];
        for (let i = 0; i < xs.length; i++) {
            const dx = xs[i];
            const shift = phase ? ((phase * 6.5 + i * 1.3) % 3.2) : 0;
            cr.moveTo(dx + 0.8 - shift * 0.3, 4.0 + shift);
            cr.lineTo(dx - 0.5 - shift * 0.3, 7.8 + shift);
        }
        cr.stroke();
    } else if (kind === 'snow') {
        drawCloud(0, -2.6, 0.92);
        cr.setSourceRGBA(0.92, 0.97, 1.0, 0.98);
        const pts = [[-4.2, 5.8, 1.3], [0, 5.2, 1.4], [4.2, 5.8, 1.3], [-2.2, 8.8, 1.2], [2.2, 8.8, 1.2]];
        for (let i = 0; i < pts.length; i++) {
            const [dx, dy, r] = pts[i];
            const fall = phase ? ((phase * 2.2 + i * 1.1) % 4.4) : 0;
            const sway = phase ? Math.sin(phase * 2.4 + i) * 0.9 : 0;
            cr.arc(dx + sway, 4.4 + ((dy - 4.4 + fall) % 5.6), r, 0, Math.PI * 2);
            cr.fill();
        }
    } else if (kind === 'thunderstorm') {
        drawCloud(0, -2.8, 0.94);
        const glint = phase ? 0.78 + 0.22 * Math.abs(Math.sin(phase * 3.5)) : 1.0;
        cr.setSourceRGBA(1.0, 0.86, 0.24, glint);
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
// Dynamic animated Weather Backdrop (macOS/iOS-grade live atmospheric layers:
// volumetric multi-puff drifting clouds, rotating sunbeams + lens flare,
// twinkling stars + shooting stars, wind-driven rain + bottom splashes,
// foreground bokeh snow, rolling fog mist, and forked storm lightning).
// ---------------------------------------------------------------------------
function makeCloudCluster(x, y, scale, speed, alpha, tint) {
    return {
        x,
        y,
        scale,
        speed,
        alpha,
        tint,
        bobPhase: Math.random() * Math.PI * 2,
        puffs: [
            {dx: -36 * scale, dy: 6 * scale, r: 24 * scale},
            {dx: -16 * scale, dy: -6 * scale, r: 30 * scale},
            {dx: 12 * scale, dy: -10 * scale, r: 34 * scale},
            {dx: 38 * scale, dy: 0, r: 27 * scale},
            {dx: 58 * scale, dy: 8 * scale, r: 20 * scale},
        ],
        halfW: 85 * scale,
    };
}

function makeLightningBolt(w, h) {
    const startX = w * (0.28 + Math.random() * 0.48);
    const segs = [];
    let cx = startX;
    let cy = 12;
    const steps = 6;
    const dy = (h * 0.74 - cy) / steps;
    for (let i = 0; i < steps; i++) {
        const nx = cx + (Math.random() - 0.5) * 34;
        const ny = cy + dy * (0.85 + Math.random() * 0.3);
        segs.push({x1: cx, y1: cy, x2: nx, y2: ny, main: true});
        if (i >= 1 && i <= 4 && Math.random() < 0.58) {
            const dir = Math.random() < 0.5 ? -1 : 1;
            const bx = nx + dir * (16 + Math.random() * 20);
            const by = ny + 14 + Math.random() * 18;
            segs.push({x1: nx, y1: ny, x2: bx, y2: by, main: false});
            if (Math.random() < 0.45) {
                segs.push({
                    x1: bx, y1: by,
                    x2: bx + dir * (8 + Math.random() * 12),
                    y2: by + 10 + Math.random() * 12,
                    main: false,
                });
            }
        }
        cx = nx;
        cy = ny;
    }
    return {originX: startX, segs};
}

export class WeatherBackdrop {
    constructor(width, height, radius = 22, onFrame = null, clipCorners = true) {
        this._w = width;
        this._h = height;
        this._r = radius;
        this._clipCorners = clipCorners;
        this._onFrame = onFrame;
        this._kind = 'drizzle';
        this._isDay = true;
        this._t = 0;
        this._frameCount = 0;
        this._lastUs = 0;
        this._timer = 0;
        this._flash = 0;
        this._bolt = null;
        this._nextStrikeAt = 2.8;
        this._meteor = null;
        this._nextMeteorAt = 3.5;
        this._particles = [];
        this._splashes = [];
        this._clouds = [];
        this._fogBands = [];

        this.actor = new St.DrawingArea({
            width,
            height,
            reactive: false,
        });
        this.actor.connect('repaint', area => this._draw(area));
        this._initScene();
        this._startAnim();
    }

    setCondition(kind, isDay) {
        const changed = kind !== this._kind || isDay !== this._isDay;
        this._kind = kind;
        this._isDay = isDay;
        if (changed) {
            this._initScene();
            this.actor.queue_repaint();
        }
    }

    _initScene() {
        this._particles = [];
        this._splashes = [];
        this._clouds = [];
        this._fogBands = [];
        this._bolt = null;
        this._flash = 0;
        this._meteor = null;
        const w = this._w;
        const h = this._h;
        const darkStorm = this._kind === 'thunderstorm' || this._kind === 'rain';
        const nightTone = !this._isDay;

        // 1. Volumetric cloud layers (visibly sculpted and drifting)
        if (this._kind === 'clear' && this._isDay) {
            // Subtle high-altitude cirrus wisps gliding across blue sky
            for (let i = 0; i < 3; i++) {
                this._clouds.push(makeCloudCluster(
                    (i / 3) * (w + 180) - 90,
                    22 + i * 24,
                    0.85 + (i % 2) * 0.25,
                    11 + i * 4,
                    0.18,
                    [1.0, 1.0, 1.0],
                ));
            }
        } else if (this._kind !== 'clear') {
            const count = (this._kind === 'cloudy' || this._kind === 'thunderstorm' || this._kind === 'rain') ? 7 : 5;
            for (let i = 0; i < count; i++) {
                const near = i >= Math.floor(count / 2);
                const scale = near ? (0.85 + (i % 3) * 0.18) : (0.65 + (i % 2) * 0.16);
                const speed = near ? (18 + (i % 3) * 6) : (9 + (i % 2) * 4);
                const baseAlpha = this._kind === 'cloudy' ? (near ? 0.34 : 0.22)
                    : this._kind === 'partly-cloudy' ? (near ? 0.32 : 0.20)
                    : darkStorm ? (near ? 0.30 : 0.20)
                    : (near ? 0.26 : 0.16);
                const tint = darkStorm
                    ? [0.64, 0.70, 0.80]
                    : nightTone
                        ? [0.68, 0.76, 0.90]
                        : [0.97, 0.99, 1.0];
                this._clouds.push(makeCloudCluster(
                    (i / count) * (w + 200) - 100,
                    (near ? 24 : 14) + (i % 3) * 20,
                    scale,
                    speed,
                    baseAlpha,
                    tint,
                ));
            }
        }

        // 2. Rolling fog mist bands
        if (this._kind === 'fog') {
            for (let i = 0; i < 5; i++) {
                this._fogBands.push({
                    x: (i / 5) * (w + 220) - 110,
                    y: 26 + i * 32,
                    rx: 120 + (i % 3) * 40,
                    ry: 24 + (i % 2) * 10,
                    speed: (i % 2 === 0 ? 1 : -1) * (14 + i * 4),
                    alpha: 0.22 + (i % 3) * 0.06,
                    phase: i * 1.3,
                });
            }
        }

        // 3. Precipitation / Starfield particles
        if (this._kind === 'snow') {
            // 62 layered snowflakes: far dust + mid crystal flakes + foreground soft bokeh
            for (let i = 0; i < 62; i++) {
                const layer = i < 24 ? 0 : (i < 50 ? 1 : 2);
                const depth = layer === 0 ? (0.25 + Math.random() * 0.25)
                    : layer === 1 ? (0.55 + Math.random() * 0.3)
                    : (0.9 + Math.random() * 0.35);
                this._particles.push({
                    layer,
                    x: Math.random() * w,
                    y: Math.random() * h,
                    r: layer === 2 ? (3.8 + Math.random() * 2.8) : (1.1 + depth * 2.1),
                    vy: (22 + depth * 46),
                    vx: -10 + Math.random() * 20,
                    phase: Math.random() * Math.PI * 2,
                    sway: 14 + depth * 26,
                    alpha: layer === 2 ? (0.24 + Math.random() * 0.16) : (0.45 + depth * 0.48),
                    sparkle: layer === 1 && Math.random() > 0.65,
                });
            }
        } else if (this._kind === 'rain' || this._kind === 'drizzle' || this._kind === 'thunderstorm') {
            const count = this._kind === 'drizzle' ? 44 : (this._kind === 'rain' ? 74 : 88);
            for (let i = 0; i < count; i++) {
                const depth = 0.25 + Math.random() * 0.75;
                this._particles.push({
                    x: Math.random() * (w + 60) - 20,
                    y: Math.random() * h,
                    depth,
                    len: (this._kind === 'drizzle' ? 9 : 16) + depth * 15,
                    vy: (this._kind === 'drizzle' ? 140 : 250) + depth * 190,
                    vx: -(this._kind === 'drizzle' ? 28 : 58) * depth,
                    width: (this._kind === 'drizzle' ? 0.85 : 1.0) + depth * 0.85,
                    alpha: (this._kind === 'drizzle' ? 0.24 : 0.28) + depth * 0.44,
                });
            }
        } else if (!this._isDay && (this._kind === 'clear' || this._kind === 'partly-cloudy')) {
            const count = this._kind === 'clear' ? 38 : 22;
            for (let i = 0; i < count; i++) {
                this._particles.push({
                    x: 10 + Math.random() * (w - 20),
                    y: 8 + Math.random() * (h * 0.76),
                    r: 0.75 + Math.random() * 1.35,
                    phase: Math.random() * Math.PI * 2,
                    speed: 1.4 + Math.random() * 2.2,
                    cross: i < 7,
                });
            }
        }
    }

    _isOccludedOrStatic() {
        try {
            if (!St.Settings.get().enable_animations)
                return true;
        } catch {}
        if (Main.overview.visible)
            return false;
        try {
            const ws = global.workspace_manager?.get_active_workspace();
            if (!ws)
                return false;
            const primaryIdx = Main.layoutManager.primaryIndex ?? 0;
            for (const win of ws.list_windows()) {
                if (!win || win.minimized || !win.showing_on_its_workspace())
                    continue;
                if (win.window_type === Meta.WindowType.DESKTOP ||
                    win.window_type === Meta.WindowType.DOCK ||
                    win.is_skip_taskbar())
                    continue;
                if (win.get_monitor() !== primaryIdx)
                    continue;
                const isMax = typeof win.is_maximized === 'function'
                    ? win.is_maximized()
                    : (win.maximized_horizontally && win.maximized_vertically);
                if (win.is_fullscreen() || isMax)
                    return true;
            }
        } catch {}
        return false;
    }

    _startAnim() {
        if (this._timer)
            return;
        this._lastUs = GLib.get_monotonic_time();
        this._timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ANIM_INTERVAL_MS, () => {
            if (!this.actor || !this.actor.visible || Main.sessionMode.isLocked || this._isOccludedOrStatic()) {
                this._lastUs = GLib.get_monotonic_time();
                return GLib.SOURCE_CONTINUE;
            }
            const nowUs = GLib.get_monotonic_time();
            const dt = Math.min(0.05, Math.max(0.008, (nowUs - this._lastUs) / 1e6));
            this._lastUs = nowUs;
            this._step(dt);
            this.actor.queue_repaint();
            this._frameCount++;
            if (this._onFrame && (this._frameCount % 2 === 0))
                this._onFrame(this._t);
            return GLib.SOURCE_CONTINUE;
        });
    }

    _step(dt) {
        this._t += dt;
        const w = this._w;
        const h = this._h;
        const wind = Math.sin(this._t * 0.55) * 18 + Math.sin(this._t * 1.25) * 7;

        for (const c of this._clouds) {
            c.x += c.speed * dt;
            if (c.x - c.halfW > w + 30)
                c.x = -c.halfW - 30;
        }

        for (const f of this._fogBands) {
            f.x += f.speed * dt;
            if (f.speed > 0 && f.x - f.rx > w + 40)
                f.x = -f.rx - 40;
            else if (f.speed < 0 && f.x + f.rx < -40)
                f.x = w + f.rx + 40;
        }

        if (this._kind === 'snow') {
            for (const p of this._particles) {
                p.y += p.vy * dt;
                p.x += (p.vx + wind * (0.25 + p.layer * 0.25) + Math.sin(this._t * 1.8 + p.phase) * p.sway) * dt;
                if (p.y > h + 10) {
                    p.y = -10;
                    p.x = Math.random() * w;
                }
                if (p.x < -14)
                    p.x = w + 14;
                else if (p.x > w + 14)
                    p.x = -14;
            }
        } else if (this._kind === 'rain' || this._kind === 'drizzle' || this._kind === 'thunderstorm') {
            for (const p of this._particles) {
                const wx = p.vx + wind * p.depth * 0.85;
                p.y += p.vy * dt;
                p.x += wx * dt;
                if (p.y > h + p.len) {
                    // Spawn crisp micro-splash at card bottom for foreground raindrops
                    if (p.depth > 0.62 && this._splashes.length < 18 && Math.random() < 0.45) {
                        this._splashes.push({
                            x: Math.max(12, Math.min(w - 12, p.x)),
                            life: 0,
                            maxLife: 0.26 + Math.random() * 0.16,
                            r: 2.5 + p.depth * 3.5,
                        });
                    }
                    p.y = -p.len - Math.random() * 24;
                    p.x = Math.random() * (w + 80) - 20;
                }
            }
            // Update bottom splash ripples
            for (let i = this._splashes.length - 1; i >= 0; i--) {
                this._splashes[i].life += dt;
                if (this._splashes[i].life >= this._splashes[i].maxLife)
                    this._splashes.splice(i, 1);
            }
            // Realistic double-flicker forked lightning in storms
            if (this._kind === 'thunderstorm') {
                if (this._flash > 0) {
                    this._flash = Math.max(0, this._flash - dt * 2.6);
                    if (this._flash <= 0.02)
                        this._bolt = null;
                } else if (this._t >= this._nextStrikeAt) {
                    this._bolt = makeLightningBolt(w, h);
                    this._flash = 0.95;
                    this._nextStrikeAt = this._t + 3.2 + Math.random() * 4.5;
                }
            }
        } else if (!this._isDay && (this._kind === 'clear' || this._kind === 'partly-cloudy')) {
            // Periodic shooting star streaking across clear night sky
            if (this._meteor) {
                this._meteor.t += dt;
                this._meteor.x += this._meteor.vx * dt;
                this._meteor.y += this._meteor.vy * dt;
                if (this._meteor.t >= this._meteor.dur)
                    this._meteor = null;
            } else if (this._t >= this._nextMeteorAt) {
                this._meteor = {
                    x: w * (0.45 + Math.random() * 0.45),
                    y: 12 + Math.random() * 34,
                    vx: -230 - Math.random() * 90,
                    vy: 75 + Math.random() * 45,
                    t: 0,
                    dur: 0.55 + Math.random() * 0.25,
                };
                this._nextMeteorAt = this._t + 5.0 + Math.random() * 6.5;
            }
        }
    }

    _drawCloud(cr, c, lightningBoost = 0) {
        const bobY = Math.sin(this._t * 0.65 + c.bobPhase) * 2.2;
        const [tr, tg, tb] = c.tint;
        const r = Math.min(1, tr + lightningBoost * 0.35);
        const g = Math.min(1, tg + lightningBoost * 0.35);
        const b = Math.min(1, tb + lightningBoost * 0.42);
        const alpha = Math.min(0.68, c.alpha + lightningBoost * 0.26);

        cr.save();
        cr.translate(c.x, c.y + bobY);
        for (const p of c.puffs) {
            const gPuff = new cairo.RadialGradient(p.dx, p.dy - p.r * 0.2, p.r * 0.1, p.dx, p.dy, p.r);
            gPuff.addColorStopRGBA(0, r, g, b, alpha);
            gPuff.addColorStopRGBA(0.55, r * 0.94, g * 0.96, b, alpha * 0.58);
            gPuff.addColorStopRGBA(1, r * 0.85, g * 0.88, b * 0.95, 0.0);
            cr.setSource(gPuff);
            cr.arc(p.dx, p.dy, p.r, 0, Math.PI * 2);
            cr.fill();
        }
        cr.restore();
    }

    _draw(area) {
        const cr = area.get_context();
        const [sw, sh] = area.get_surface_size();
        const w = this._w;
        const h = this._h;

        cr.save();
        if (sw > 0 && sh > 0)
            cr.scale(sw / w, sh / h);
        if (this._clipCorners) {
            roundedRectPath(cr, 0, 0, w, h, this._r);
            cr.clip();
        }

        // 1. Translucent atmospheric sky gradient (lets Tahoe glass refraction breathe through)
        const grad = new cairo.LinearGradient(0, 0, w * 0.18, h);
        if (this._kind === 'snow') {
            grad.addColorStopRGBA(0, 0.20, 0.34, 0.54, 0.68);
            grad.addColorStopRGBA(1, 0.38, 0.52, 0.70, 0.58);
        } else if (this._kind === 'drizzle' || this._kind === 'rain') {
            grad.addColorStopRGBA(0, 0.15, 0.23, 0.36, 0.70);
            grad.addColorStopRGBA(1, 0.26, 0.36, 0.49, 0.60);
        } else if (this._kind === 'thunderstorm') {
            grad.addColorStopRGBA(0, 0.08, 0.12, 0.24, 0.76);
            grad.addColorStopRGBA(1, 0.18, 0.24, 0.38, 0.66);
        } else if (this._kind === 'fog') {
            grad.addColorStopRGBA(0, 0.32, 0.40, 0.50, 0.68);
            grad.addColorStopRGBA(1, 0.46, 0.54, 0.62, 0.58);
        } else if ((this._kind === 'clear' || this._kind === 'partly-cloudy') && this._isDay) {
            grad.addColorStopRGBA(0, 0.10, 0.44, 0.86, 0.70);
            grad.addColorStopRGBA(1, 0.30, 0.64, 0.95, 0.58);
        } else if ((this._kind === 'clear' || this._kind === 'partly-cloudy') && !this._isDay) {
            grad.addColorStopRGBA(0, 0.05, 0.09, 0.22, 0.74);
            grad.addColorStopRGBA(1, 0.13, 0.21, 0.42, 0.64);
        } else {
            // Cloudy
            grad.addColorStopRGBA(0, 0.20, 0.32, 0.50, 0.68);
            grad.addColorStopRGBA(1, 0.34, 0.46, 0.62, 0.58);
        }
        cr.setSource(grad);
        cr.rectangle(0, 0, w, h);
        cr.fill();

        // 2. Sun + rotating crepuscular rays + drifting lens flare (clear / partly-cloudy daytime)
        if ((this._kind === 'clear' || this._kind === 'partly-cloudy') && this._isDay) {
            const sx = w * 0.84;
            const sy = h * 0.18;
            const pulse = 1 + Math.sin(this._t * 0.9) * 0.07;

            // Rotating warm sunbeams
            cr.save();
            cr.translate(sx, sy);
            cr.rotate(this._t * 0.09);
            const rayCount = 8;
            for (let i = 0; i < rayCount; i++) {
                const a = (i / rayCount) * Math.PI * 2;
                const rayLen = 145 * pulse;
                const rg = new cairo.LinearGradient(0, 0, Math.cos(a) * rayLen, Math.sin(a) * rayLen);
                rg.addColorStopRGBA(0, 1.0, 0.96, 0.76, 0.16);
                rg.addColorStopRGBA(0.6, 1.0, 0.92, 0.68, 0.05);
                rg.addColorStopRGBA(1, 1.0, 0.90, 0.60, 0.0);
                cr.setSource(rg);
                cr.moveTo(0, 0);
                cr.arc(0, 0, rayLen, a - 0.12, a + 0.12);
                cr.closePath();
                cr.fill();
            }
            cr.restore();

            // Luminous sun core halo
            const sun = new cairo.RadialGradient(sx, sy, 3, sx, sy, 108 * pulse);
            sun.addColorStopRGBA(0, 1.0, 0.98, 0.84, 0.60);
            sun.addColorStopRGBA(0.28, 1.0, 0.93, 0.68, 0.28);
            sun.addColorStopRGBA(0.65, 1.0, 0.88, 0.55, 0.09);
            sun.addColorStopRGBA(1, 1.0, 0.85, 0.50, 0.0);
            cr.setSource(sun);
            cr.rectangle(0, 0, w, h);
            cr.fill();

            // Subtle drifting diagonal lens-flare bokeh circles
            const drift = Math.sin(this._t * 0.65) * 6;
            for (const [f, r, a] of [[0.32, 16, 0.09], [0.54, 10, 0.11], [0.72, 22, 0.06]]) {
                const fx = sx - f * (w * 0.42) + drift * f;
                const fy = sy + f * (h * 0.62) + drift * 0.3;
                const fg = new cairo.RadialGradient(fx, fy, 1, fx, fy, r);
                fg.addColorStopRGBA(0, 1.0, 0.97, 0.85, a);
                fg.addColorStopRGBA(0.7, 0.88, 0.96, 1.0, a * 0.5);
                fg.addColorStopRGBA(1, 1.0, 1.0, 1.0, 0.0);
                cr.setSource(fg);
                cr.arc(fx, fy, r, 0, Math.PI * 2);
                cr.fill();
            }
        }

        // 3. Night moon glow + twinkling stars + shooting star
        if (!this._isDay && (this._kind === 'clear' || this._kind === 'partly-cloudy')) {
            const mx = w * 0.84;
            const my = h * 0.22;
            const moonHalo = new cairo.RadialGradient(mx, my, 4, mx, my, 82);
            moonHalo.addColorStopRGBA(0, 0.86, 0.92, 1.0, 0.26);
            moonHalo.addColorStopRGBA(0.45, 0.68, 0.80, 1.0, 0.09);
            moonHalo.addColorStopRGBA(1, 0.55, 0.70, 1.0, 0.0);
            cr.setSource(moonHalo);
            cr.rectangle(0, 0, w, h);
            cr.fill();

            for (const p of this._particles) {
                const tw = 0.30 + 0.70 * (0.5 + 0.5 * Math.sin(this._t * p.speed + p.phase));
                cr.setSourceRGBA(0.95, 0.97, 1.0, tw * 0.92);
                cr.arc(p.x, p.y, p.r, 0, Math.PI * 2);
                cr.fill();
                if (p.cross && tw > 0.65) {
                    const arm = p.r * 3.2 * tw;
                    cr.setLineWidth(0.65);
                    cr.setSourceRGBA(1, 1, 1, tw * 0.55);
                    cr.moveTo(p.x - arm, p.y);
                    cr.lineTo(p.x + arm, p.y);
                    cr.moveTo(p.x, p.y - arm);
                    cr.lineTo(p.x, p.y + arm);
                    cr.stroke();
                }
            }

            if (this._meteor) {
                const m = this._meteor;
                const progress = m.t / m.dur;
                const fade = Math.sin(progress * Math.PI);
                const tailX = m.x - m.vx * 0.14;
                const tailY = m.y - m.vy * 0.14;
                const mg = new cairo.LinearGradient(m.x, m.y, tailX, tailY);
                mg.addColorStopRGBA(0, 1, 1, 1, fade * 0.95);
                mg.addColorStopRGBA(0.35, 0.82, 0.92, 1, fade * 0.45);
                mg.addColorStopRGBA(1, 0.7, 0.85, 1, 0);
                cr.setSource(mg);
                cr.setLineWidth(1.6);
                cr.setLineCap(cairo.LineCap.ROUND);
                cr.moveTo(m.x, m.y);
                cr.lineTo(tailX, tailY);
                cr.stroke();
            }
        }

        // 4. Forked storm lightning bolt (behind foreground clouds for natural sky illumination)
        const lightningBoost = (this._kind === 'thunderstorm' && this._flash > 0.05) ? this._flash : 0;
        if (lightningBoost > 0 && this._bolt) {
            // Sky flash bloom around bolt origin
            const lg = new cairo.RadialGradient(this._bolt.originX, 20, 4, this._bolt.originX, 40, w * 0.65);
            lg.addColorStopRGBA(0, 0.85, 0.92, 1.0, lightningBoost * 0.42);
            lg.addColorStopRGBA(0.5, 0.65, 0.76, 1.0, lightningBoost * 0.14);
            lg.addColorStopRGBA(1, 0.5, 0.6, 1.0, 0.0);
            cr.setSource(lg);
            cr.rectangle(0, 0, w, h);
            cr.fill();

            cr.setLineCap(cairo.LineCap.ROUND);
            // Outer electric glow
            for (const s of this._bolt.segs) {
                cr.setSourceRGBA(0.70, 0.86, 1.0, lightningBoost * (s.main ? 0.55 : 0.30));
                cr.setLineWidth(s.main ? 4.5 : 2.2);
                cr.moveTo(s.x1, s.y1);
                cr.lineTo(s.x2, s.y2);
                cr.stroke();
            }
            // Bright white core
            for (const s of this._bolt.segs) {
                cr.setSourceRGBA(1.0, 1.0, 1.0, lightningBoost * (s.main ? 0.96 : 0.65));
                cr.setLineWidth(s.main ? 1.5 : 0.8);
                cr.moveTo(s.x1, s.y1);
                cr.lineTo(s.x2, s.y2);
                cr.stroke();
            }
        }

        // 5. Volumetric multi-puff clouds
        for (const c of this._clouds)
            this._drawCloud(cr, c, lightningBoost);

        // 6. Rolling fog mist bands
        for (const f of this._fogBands) {
            const fy = f.y + Math.sin(this._t * 0.7 + f.phase) * 4;
            cr.save();
            cr.translate(f.x, fy);
            cr.scale(1, f.ry / f.rx);
            const fg = new cairo.RadialGradient(0, 0, 4, 0, 0, f.rx);
            fg.addColorStopRGBA(0, 0.92, 0.95, 0.98, f.alpha);
            fg.addColorStopRGBA(0.6, 0.88, 0.92, 0.96, f.alpha * 0.45);
            fg.addColorStopRGBA(1, 0.86, 0.90, 0.95, 0.0);
            cr.setSource(fg);
            cr.arc(0, 0, f.rx, 0, Math.PI * 2);
            cr.fill();
            cr.restore();
        }

        // 7. Dynamic precipitation (Snow / Rain / Drizzle / Storm)
        if (this._kind === 'snow') {
            // Subtle bottom frost glow
            const frost = new cairo.LinearGradient(0, h * 0.72, 0, h);
            frost.addColorStopRGBA(0, 0.92, 0.96, 1.0, 0.0);
            frost.addColorStopRGBA(1, 0.92, 0.96, 1.0, 0.14);
            cr.setSource(frost);
            cr.rectangle(0, h * 0.72, w, h * 0.28);
            cr.fill();

            for (const p of this._particles) {
                const rad = p.layer === 2 ? p.r * 2.2 : p.r * 1.85;
                const sg = new cairo.RadialGradient(p.x, p.y, 0.2, p.x, p.y, rad);
                sg.addColorStopRGBA(0, 1, 1, 1, p.alpha);
                sg.addColorStopRGBA(0.5, 0.94, 0.98, 1, p.alpha * 0.55);
                sg.addColorStopRGBA(1, 0.9, 0.96, 1, 0);
                cr.setSource(sg);
                cr.arc(p.x, p.y, rad, 0, Math.PI * 2);
                cr.fill();
                if (p.sparkle) {
                    cr.setSourceRGBA(1, 1, 1, p.alpha * 0.88);
                    cr.setLineWidth(0.75);
                    const arm = p.r * 1.35;
                    for (let k = 0; k < 3; k++) {
                        const a = (k * Math.PI) / 3 + this._t * 0.6 + p.phase;
                        cr.moveTo(p.x - Math.cos(a) * arm, p.y - Math.sin(a) * arm);
                        cr.lineTo(p.x + Math.cos(a) * arm, p.y + Math.sin(a) * arm);
                    }
                    cr.stroke();
                }
            }
        } else if (this._kind === 'rain' || this._kind === 'drizzle' || this._kind === 'thunderstorm') {
            const wind = Math.sin(this._t * 0.55) * 18 + Math.sin(this._t * 1.25) * 7;
            cr.setLineCap(cairo.LineCap.ROUND);
            for (const p of this._particles) {
                const dx = (p.vx + wind * p.depth * 0.85) * 0.045;
                const rg = new cairo.LinearGradient(p.x - dx, p.y - p.len, p.x, p.y);
                rg.addColorStopRGBA(0, 0.82, 0.92, 1.0, 0.0);
                rg.addColorStopRGBA(0.7, 0.88, 0.95, 1.0, p.alpha * 0.7);
                rg.addColorStopRGBA(1, 0.96, 0.99, 1.0, p.alpha);
                cr.setSource(rg);
                cr.setLineWidth(p.width);
                cr.moveTo(p.x - dx, p.y - p.len);
                cr.lineTo(p.x, p.y);
                cr.stroke();
            }
            // Micro-splashes along bottom card edge
            for (const sp of this._splashes) {
                const k = sp.life / sp.maxLife;
                const alpha = (1 - k) * 0.55;
                const rad = sp.r * (0.4 + k * 1.1);
                cr.setSourceRGBA(0.88, 0.95, 1.0, alpha);
                cr.setLineWidth(0.9);
                cr.arc(sp.x, h - 2, rad, Math.PI, Math.PI * 2);
                cr.stroke();
            }
        }

        // 8. Subtle glass specular top sheen
        const sheen = new cairo.LinearGradient(0, 0, 0, h * 0.38);
        sheen.addColorStopRGBA(0, 1, 1, 1, 0.14);
        sheen.addColorStopRGBA(1, 1, 1, 1, 0.0);
        cr.setSource(sheen);
        cr.rectangle(0, 0, w, h * 0.38);
        cr.fill();

        cr.restore();
        cr.$dispose();
    }

    destroy() {
        if (this._timer)
            GLib.source_remove(this._timer);
        this._timer = 0;
        this._onFrame = null;
        this.actor?.destroy();
        this.actor = null;
    }
}
