// Shared macOS Tahoe Liquid Glass widget surface, unified WidgetKit grid geometry,
// continuous superellipse (squircle) SDF, 3D height-field beveled lens refraction,
// Oklab backdrop-colored Fresnel rim, inner edge AO, unified SDF erfc drop shadow,
// HiDPI physical-pixel scaling, drag physics hook, and focus-receding monochrome mode.
//
// Optical glass SDF, superellipse corner math, 3D dome refraction, Oklab backdrop
// highlights, and erfc Gaussian shadow formulas adapted from Liquid Glass
// (https://github.com/ryohsuke1231/liquid-glass, Copyright (c) 2026 Ryosuke Watanabe, MIT License).
import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Shell from 'gi://Shell';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

// Strict Apple WidgetKit unit grid: 1x1 small = 176x176, 2x1 medium = 368x176 (176 + 16 + 176)
export const WIDGET_RADIUS = 24;
export const SQ_W = 176;
export const SQ_H = 176;
export const WIDE_W = 368;
export const WIDE_H = 176;
export const WIDGET_GAP = 16;

// Optical headroom (logical px) around each card for the unified SDF drop shadow
// and beveled edge refraction without ever clipping against the actor bounds.
export const SHADOW_PAD = 36;

// macOS Tahoe / Golden Gate Liquid Glass fragment shader (adapted from Liquid Glass, MIT):
// - Continuous superellipse (squircle) corners with gradient-normalized SDF (zero crease)
// - 3D superellipse dome height-field (n=3.6, max_z=88, IOR=3.0) + finite-difference 3D normals
// - 4-tap Rotated-Grid Supersampling (RGSS) + analytical footprint taps near the bevel
// - Directional 3D Fresnel rim + Oklab backdrop-colored highlights + inner edge AO
// - Unified erfc Gaussian drop shadow with (1-t^2)^3 smooth window + LSB dithering
// - HiDPI scale-aware physical pixel math + smooth focus-receding monochrome blend
const LIQUID_GLASS_DECL = `
uniform vec2 mackali_w_host;
uniform vec2 mackali_w_card;
uniform float mackali_w_radius;
uniform float mackali_w_scale;
uniform vec4 mackali_w_tint;
uniform float mackali_w_mono;
uniform float mackali_w_sat;

#define LG_EDGE_LENS_BAND 22.0
#define LG_EDGE_LENS_FALLOFF 2.4
#define LG_PROFILE_N 3.6
#define LG_MAX_Z 88.0
#define LG_IOR 3.0
#define LG_DISPLACEMENT 10.5
#define LG_RIM_WIDTH 2.3
#define LG_RIM_INTENSITY 0.50
#define LG_RIM_DIR_POWER 1.9
#define LG_RIM_POWER 3.0
#define LG_AO_INTENSITY 0.58
#define LG_AO_RADIUS 1.15
#define LG_SHADOW_RADIUS 34.0
#define LG_SHADOW_INTENSITY 0.23
#define LG_HIGHLIGHT_CHROMA 1.25

vec2 lg_cornerShape(vec2 b, float r) {
    r = min(r, min(b.x, b.y));
    float k = min(2.0, max(min(b.x, b.y) / max(r, 1.0e-3), 1.0));
    float n = -1.0 / log2(1.0 - 0.29289322 / k);
    return vec2(r * k, n);
}

float lg_superLength(vec2 q, float n) {
    float m = max(q.x, q.y);
    if (m <= 0.0)
        return 0.0;
    vec2 u = q / m;
    return m * pow(pow(u.x, n) + pow(u.y, n), 1.0 / n);
}

float lg_sdRoundRect(vec2 p, vec2 b, vec2 corner) {
    float r = corner.x;
    float n = corner.y;
    vec2 d = abs(p) - b + vec2(r);
    vec2 q = max(d, 0.0);
    float len = lg_superLength(q, n);
    if (len <= 0.0)
        return max(d.x, d.y) - r;
    vec2 g = pow(q / len, vec2(n - 1.0));
    float gradLen = mix(1.0, length(g), clamp(len / max(r, 1.0e-3), 0.0, 1.0));
    return (len - r) / max(gradLen, 0.5);
}

vec2 lg_sdRoundRectDir(vec2 p, vec2 b, vec2 corner) {
    vec2 q = abs(p) - b + vec2(corner.x);
    if (max(q.x, q.y) < 0.0)
        return (q.x > q.y) ? vec2(sign(p.x), 0.0) : vec2(0.0, sign(p.y));
    vec2 u = max(q, 0.0) / max(max(q.x, q.y), 1.0e-6);
    return sign(p) * normalize(pow(u, vec2(corner.y - 1.0)) + vec2(1e-6));
}

float lg_profileHeight(float t, float zScale) {
    float invT = clamp(1.0 - t, 0.0, 1.0);
    float inner = max(1.0 - pow(invT, LG_PROFILE_N), 0.0);
    return pow(inner, 1.0 / LG_PROFILE_N) * zScale;
}

float lg_getHeight(vec2 p, vec2 b, vec2 corner, float band, float zScale, float smoothZone) {
    float d = lg_sdRoundRect(p, b, corner);
    if (d > smoothZone)
        return 0.0;
    float t = clamp(max(-d, 0.0) / max(band, 1.0), 0.0, 1.0);
    float h = lg_profileHeight(t, zScale);
    float fade = 1.0 - smoothstep(-smoothZone, smoothZone, d);
    return h * fade;
}

vec2 lg_heightGradient(vec2 p, vec2 b, vec2 corner, float band, float zScale, vec2 res, float smoothZone) {
    vec2 dir = lg_sdRoundRectDir(p, b, corner);
    float e = clamp(min(res.x, res.y) / 560.0, 0.45, 1.20);
    float hOut = lg_getHeight(p + dir * e, b, corner, band, zScale, smoothZone);
    float hIn  = lg_getHeight(p - dir * e, b, corner, band, zScale, smoothZone);
    return dir * ((hOut - hIn) / (2.0 * e));
}

vec2 lg_getDisplacement(float d, vec3 normal, vec2 res, float dispScale) {
    if (d > 0.0)
        return vec2(0.0);
    vec3 refractedRay = refract(vec3(0.0, 0.0, -1.0), normal, 1.0 / LG_IOR);
    if (length(refractedRay) < 0.0001)
        return vec2(0.0);
    float safeZ = max(-refractedRay.z, 0.15);
    vec2 displacement = (refractedRay.xy / safeZ) * (dispScale / max(res, vec2(1.0)));
    float maxDispPx = 0.30 * max(min(res.x, res.y), 1.0);
    vec2 dispPx = displacement * res;
    float dispLenPx = length(dispPx);
    if (dispLenPx > maxDispPx)
        displacement *= maxDispPx / dispLenPx;
    return displacement;
}

vec2 lg_clampUV(vec2 uv, vec2 res) {
    vec2 m = vec2(1.2) / max(res, vec2(1.0));
    return clamp(uv, m, vec2(1.0) - m);
}

vec3 lg_sampleBackdrop(sampler2D tex, vec2 uvc, vec2 ext, vec2 texel, vec2 res) {
    vec2 o1 = vec2( 0.375, -0.125) * texel;
    vec2 o2 = vec2( 0.125,  0.375) * texel;
    vec2 o3 = vec2(-0.375,  0.125) * texel;
    vec2 o4 = vec2(-0.125, -0.375) * texel;

    vec3 sum =
        texture2D(tex, lg_clampUV(uvc + o1, res)).rgb +
        texture2D(tex, lg_clampUV(uvc + o2, res)).rgb +
        texture2D(tex, lg_clampUV(uvc + o3, res)).rgb +
        texture2D(tex, lg_clampUV(uvc + o4, res)).rgb;

    if (dot(ext, ext) <= 0.0)
        return sum * 0.25;

    sum +=
        texture2D(tex, lg_clampUV(uvc + ext * 0.90 + o1, res)).rgb +
        texture2D(tex, lg_clampUV(uvc + ext * 0.55 + o2, res)).rgb +
        texture2D(tex, lg_clampUV(uvc + ext * 0.22 + o3, res)).rgb +
        texture2D(tex, lg_clampUV(uvc - ext * 0.22 + o4, res)).rgb +
        texture2D(tex, lg_clampUV(uvc - ext * 0.55 + o1, res)).rgb +
        texture2D(tex, lg_clampUV(uvc - ext * 0.90 + o2, res)).rgb;

    return sum * 0.1;
}

float lg_ditherLSB(vec2 p) {
    return (fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
}

float lg_erfcPositive(float x) {
    float p = 1.0 + x * (0.278393 + x * (0.230389 + x * (0.000972 + x * 0.078108)));
    float p2 = p * p;
    return 1.0 / (p2 * p2);
}

vec3 lg_toOklab(vec3 c) {
    vec3 lin = pow(max(c, 0.0), vec3(2.2));
    vec3 lms = vec3(
        dot(lin, vec3(0.4122214708, 0.5363325363, 0.0514459929)),
        dot(lin, vec3(0.2119034982, 0.6806995451, 0.1073969566)),
        dot(lin, vec3(0.0883024619, 0.2817188376, 0.6299787005)));
    lms = pow(max(lms, 0.0), vec3(1.0 / 3.0));
    return vec3(
        dot(lms, vec3(0.2104542553, 0.7936177850, -0.0040720468)),
        dot(lms, vec3(1.9779984951, -2.4285922050, 0.4505937099)),
        dot(lms, vec3(0.0259040371, 0.7827717662, -0.8086757660)));
}

vec3 lg_oklabToLinear(vec3 lab) {
    vec3 lms = vec3(
        dot(lab, vec3(1.0, 0.3963377774, 0.2158037573)),
        dot(lab, vec3(1.0, -0.1055613458, -0.0638541728)),
        dot(lab, vec3(1.0, -0.0894841775, -1.2914855480)));
    lms = lms * lms * lms;
    return vec3(
        dot(lms, vec3(4.0767416621, -3.3077115913, 0.2309699292)),
        dot(lms, vec3(-1.2684380046, 2.6097574011, -0.3413193965)),
        dot(lms, vec3(-0.0041960863, -0.7034186147, 1.7076147010)));
}

float lg_gamutRoom(float from, float delta) {
    if (delta > 1.0e-6)
        return (1.0 - from) / delta;
    if (delta < -1.0e-6)
        return -from / delta;
    return 1.0;
}

vec3 lg_backdropHighlight(vec3 base, vec3 lit, float light) {
    vec3 litLab = lg_toOklab(lit);
    vec2 baseChroma = lg_toOklab(base).yz * LG_HIGHLIGHT_CHROMA;
    litLab.yz = mix(litLab.yz, baseChroma, clamp(light * 4.0, 0.0, 1.0));
    vec3 from = pow(max(lit, 0.0), vec3(2.2));
    vec3 delta = lg_oklabToLinear(litLab) - from;
    float t = min(min(lg_gamutRoom(from.r, delta.r), lg_gamutRoom(from.g, delta.g)),
                  min(lg_gamutRoom(from.b, delta.b), 1.0));
    return pow(clamp(from + delta * max(t, 0.0), 0.0, 1.0), vec3(1.0 / 2.2));
}

vec4 mackali_liquid_glass(sampler2D tex, vec2 uv) {
    float sc = max(mackali_w_scale, 1.0);
    vec2 res = mackali_w_host * sc;
    vec2 boxSize = mackali_w_card * 0.5 * sc;
    float radius = mackali_w_radius * sc;
    float padPx = max((res.x - mackali_w_card.x * sc) * 0.5, 4.0);

    vec2 pixelCoord = uv * res;
    vec2 localPos = pixelCoord - res * 0.5;

    vec2 corner = lg_cornerShape(boxSize, radius);
    float d = lg_sdRoundRect(localPos, boxSize, corner);

    float edgeFeather = 0.85 * sc;
    float outsideTransition = smoothstep(-edgeFeather, edgeFeather, d);
    float insideMask = 1.0 - outsideTransition;
    float outsideMask = outsideTransition;

    // Early exit outside the shadow's reach
    if (d >= max(padPx, edgeFeather))
        return vec4(0.0);

    float lensBand = max(min(LG_EDGE_LENS_BAND * sc, min(boxSize.x, boxSize.y)), 1.0);
    float lensScale = lensBand / max(LG_EDGE_LENS_BAND * sc, 1.0);
    float rimWidth = LG_RIM_WIDTH * sc;
    float aoRadius = LG_AO_RADIUS * sc;
    float smoothZone = max(1.6 * sc, 1.0);
    float mono = clamp(mackali_w_mono, 0.0, 1.0);

    // Fast path deep inside the flat dome center (no bevel displacement or rim)
    float interiorThreshold = max(lensBand + 2.0 + smoothZone, max(edgeFeather * 4.0, max(aoRadius, rimWidth) + 1.0));
    float sat = max(mackali_w_sat, 0.0);
    if (-d >= interiorThreshold) {
        vec2 texelFlat = vec2(0.75) / res;
        vec3 flatRgb = lg_sampleBackdrop(tex, uv, vec2(0.0), texelFlat, res);
        if (abs(sat - 1.0) > 0.001) {
            float lFlat = dot(flatRgb, vec3(0.299, 0.587, 0.114));
            flatRgb = max(mix(vec3(lFlat), flatRgb, sat), 0.0);
        }
        if (mackali_w_tint.a > 0.001)
            flatRgb = mix(flatRgb, mackali_w_tint.rgb, mackali_w_tint.a);
        if (mono > 0.001) {
            float luma = dot(flatRgb, vec3(0.299, 0.587, 0.114));
            flatRgb = mix(flatRgb, vec3(clamp(luma * 0.84 + 0.11, 0.0, 1.0)), mono * 0.84);
        }
        flatRgb = max(flatRgb + lg_ditherLSB(pixelCoord), 0.0);
        return vec4(flatRgb, 1.0);
    }

    // Unified SDF erfc drop shadow with cool shadow tint and smooth (1 - t^2)^3 falloff
    vec2 lightDir2D = vec2(0.0, -1.0); // light_angle_deg = 90 deg (top light, matching Control Panel)
    vec2 shadowDir = -lightDir2D;
    vec2 outwardDir = normalize(localPos + vec2(1e-4));
    float lightAlign = max(dot(outwardDir, shadowDir), 0.0);
    float effectiveRadius = min((LG_SHADOW_RADIUS * sc) * (0.85 + lightAlign * 0.15), padPx);
    float effectiveIntensity = LG_SHADOW_INTENSITY * (0.85 + lightAlign * 0.15) * (1.0 - mono * 0.30);
    float shadowT = clamp(d / max(effectiveRadius, 0.001), 0.0, 1.0);
    float edgeShadow = 0.18 * lg_erfcPositive(shadowT * 2.619) + 1.17 * lg_erfcPositive(shadowT * 0.895);
    float shadowWin = 1.0 - shadowT * shadowT;
    shadowWin = shadowWin * shadowWin * shadowWin;
    float shadowAlpha = clamp(edgeShadow * shadowWin * outsideMask * effectiveIntensity, 0.0, 1.0);
    if (shadowAlpha > 0.0)
        shadowAlpha = max(shadowAlpha + lg_ditherLSB(pixelCoord + vec2(37.0, 17.0)), 0.0);
    vec3 shadowColor = vec3(0.03, 0.04, 0.08);

    // Pure shadow pixels outside the glass shape skip all refraction math
    if (insideMask <= 0.001) {
        vec3 sRgb = shadowColor * shadowAlpha;
        return vec4(sRgb, shadowAlpha);
    }

    // 3D beveled dome height gradient & surface normal
    vec2 gradH = lg_heightGradient(localPos, boxSize, corner, lensBand, (LG_MAX_Z * sc) * lensScale, res, smoothZone);
    vec3 normal = normalize(vec3(-gradH.x, -gradH.y, 1.0));

    // Edge lensing displacement (points inward along the curved bevel)
    vec2 disp = lg_getDisplacement(d, normal, res, LG_DISPLACEMENT * sc);
    float depthPx = max(-d, 0.0);
    float edgeT = clamp(1.0 - depthPx / lensBand, 0.0, 1.0);
    float lensShape = pow(edgeT, LG_EDGE_LENS_FALLOFF);

    vec2 dispPx = disp * res * lensShape * lensScale;
    float dispLenPx = length(dispPx);
    vec2 dispDirPx = dispPx / max(dispLenPx, 1.0e-4);
    float maxReach = min(96.0 * sc, padPx * 1.8);
    if (dispLenPx > maxReach) {
        dispLenPx = maxReach;
        dispPx = dispDirPx * maxReach;
    }
    disp = dispPx / max(res, vec2(1.0));

    // Analytical pixel footprint for alias-free bevel sampling
    float shapeRate = LG_EDGE_LENS_FALLOFF * pow(edgeT, LG_EDGE_LENS_FALLOFF - 1.0) / lensBand;
    float footprintPx = 2.0 * dispLenPx * (shapeRate + 1.0 / lensBand);
    vec2 footprintExt = (footprintPx > 2.0)
        ? dispDirPx * (min(footprintPx, 64.0 * sc) * 0.5) / res
        : vec2(0.0);

    vec2 refractedUv = lg_clampUV(uv + disp, res);
    float edgeProximity = 1.0 - smoothstep(0.0, edgeFeather * 4.0, -d);
    vec2 texel = vec2(mix(0.75, 2.2, edgeProximity)) / res;

    vec3 baseColor = lg_sampleBackdrop(tex, refractedUv, footprintExt, texel, res);
    if (abs(sat - 1.0) > 0.001) {
        float lBase = dot(baseColor, vec3(0.299, 0.587, 0.114));
        baseColor = max(mix(vec3(lBase), baseColor, sat), 0.0);
    }
    if (mackali_w_tint.a > 0.001)
        baseColor = mix(baseColor, mackali_w_tint.rgb, mackali_w_tint.a);

    // 3D Fresnel directional rim + inner AO thickness (unlit edge darkens softly)
    float aoMask = 1.0 - smoothstep(0.0, max(aoRadius, 0.001), -d);
    vec3 lightDir = normalize(vec3(0.0, 1.0, 0.38)); // 90 deg overhead Apple light
    vec3 viewDir = vec3(0.0, 0.0, 1.0);

    float edgeBand = 1.0 - smoothstep(0.0, max(rimWidth, 0.001), abs(d));
    float rimDot = 1.0 - max(dot(normal, viewDir), 0.0);
    float rimFresnel = pow(max(rimDot, 0.0), LG_RIM_POWER);
    float lightMask = pow(abs(dot(normal, lightDir)), LG_RIM_DIR_POWER);

    baseColor *= (1.0 - aoMask * LG_AO_INTENSITY * (1.0 - lightMask));

    float rimShape = mix(pow(edgeBand, 0.85), rimFresnel, 0.55) * edgeBand;
    float finalRim = rimShape * lightMask * LG_RIM_INTENSITY * (1.0 - mono * 0.25);
    float addedLight = finalRim + edgeBand * 0.012;

    // Screen-blend lighting + Oklab backdrop-tinted highlights (never washes out white)
    vec3 litColor = baseColor + addedLight - (baseColor * addedLight);
    float maxCh = max(litColor.r, max(litColor.g, litColor.b));
    if (maxCh > 1.0)
        litColor /= maxCh;
    litColor = max(litColor, 0.0);
    if (addedLight > 0.0 && mono < 0.85)
        litColor = mix(lg_backdropHighlight(baseColor, litColor, addedLight), litColor, mono);

    if (mono > 0.001) {
        float luma = dot(litColor, vec3(0.299, 0.587, 0.114));
        litColor = mix(litColor, vec3(clamp(luma * 0.84 + 0.11, 0.0, 1.0)), mono * 0.84);
    }

    // Premultiplied alpha glass over unified drop shadow + LSB dither
    float alpha = insideMask;
    float shadowContribution = shadowAlpha * (1.0 - alpha);
    vec3 finalRgb = litColor * alpha + shadowColor * shadowContribution;
    float finalAlpha = alpha + shadowContribution;
    finalRgb = max(finalRgb + lg_ditherLSB(pixelCoord) * finalAlpha, 0.0);

    return vec4(finalRgb, finalAlpha);
}`;
const LIQUID_GLASS_CODE =
    'cogl_color_out = mackali_liquid_glass(cogl_sampler0, cogl_tex_coord_in[0].st);';

// Dual-API Liquid Glass shader effect:
// - GNOME Shell 46–50: Shell.GLSLEffect (add_glsl_snippet in vfunc_build_pipeline, uniform by location)
// - GNOME Shell 51+:   Clutter.ShaderEffect (Cogl.Snippet via vfunc_get_static_snippet, uniform by name)
const LG_TYPE_TOKEN = Math.random().toString(36).slice(2, 10);

function applyGlassShape(self, hostW, hostH, cardW, cardH, r, scale, tint, mono, saturation) {
    self._setUniform('mackali_w_host', 2, [hostW, hostH]);
    self._setUniform('mackali_w_card', 2, [cardW, cardH]);
    self._setUniform('mackali_w_radius', 1, [Math.min(r, cardW / 2, cardH / 2)]);
    self._setUniform('mackali_w_scale', 1, [Math.max(1.0, scale || 1.0)]);
    self._setUniform('mackali_w_tint', 4, tint);
    self._setUniform('mackali_w_mono', 1, [mono]);
    self._setUniform('mackali_w_sat', 1, [saturation]);
    self.queue_repaint();
}

export const LiquidGlassEffect = Shell.GLSLEffect
    ? GObject.registerClass(
        {GTypeName: `MacKaliWidgetLiquidGlassLegacy_${LG_TYPE_TOKEN}`},
        class MacKaliWidgetLiquidGlassEffect extends Shell.GLSLEffect {
            vfunc_build_pipeline() {
                const hook = Shell.SnippetHook?.FRAGMENT ?? Cogl.SnippetHook.FRAGMENT;
                this.add_glsl_snippet(hook, LIQUID_GLASS_DECL, LIQUID_GLASS_CODE, true);
            }

            _setUniform(name, count, values) {
                const loc = this.get_uniform_location(name);
                if (loc >= 0)
                    this.set_uniform_float(loc, count, values);
            }

            setShape(hostW, hostH, cardW, cardH, r, scale, tint = [0.0, 0.0, 0.0, 0.0], mono = 0.0, saturation = 1.0) {
                applyGlassShape(this, hostW, hostH, cardW, cardH, r, scale, tint, mono, saturation);
            }

            setScale(scale) {
                this._setUniform('mackali_w_scale', 1, [Math.max(1.0, scale || 1.0)]);
                this.queue_repaint();
            }

            setMono(mono) {
                this._setUniform('mackali_w_mono', 1, [mono]);
                this.queue_repaint();
            }
        })
    : (Clutter.ShaderEffect
        ? GObject.registerClass(
            {GTypeName: `MacKaliWidgetLiquidGlassShader_${LG_TYPE_TOKEN}`},
            class MacKaliWidgetLiquidGlassShaderEffect extends Clutter.ShaderEffect {
                vfunc_get_static_snippet() {
                    const snippet = Cogl.Snippet.new(Cogl.SnippetHook.FRAGMENT, LIQUID_GLASS_DECL, null);
                    snippet.set_replace(LIQUID_GLASS_CODE);
                    return snippet;
                }

                _setUniform(name, count, values) {
                    this.set_uniform_float(name, count, values);
                }

                setShape(hostW, hostH, cardW, cardH, r, scale, tint = [0.0, 0.0, 0.0, 0.0], mono = 0.0, saturation = 1.0) {
                    applyGlassShape(this, hostW, hostH, cardW, cardH, r, scale, tint, mono, saturation);
                }

                setScale(scale) {
                    this._setUniform('mackali_w_scale', 1, [Math.max(1.0, scale || 1.0)]);
                    this.queue_repaint();
                }

                setMono(mono) {
                    this._setUniform('mackali_w_mono', 1, [mono]);
                    this.queue_repaint();
                }
            })
        : null);

function widgetTintForClass(styleClass) {
    if (styleClass.includes('mackali-widget-glass'))
        return [0.10, 0.12, 0.17, 0.22];
    if (styleClass.includes('mackali-widget-dark'))
        return [0.06, 0.07, 0.11, 0.34];
    return [0.0, 0.0, 0.0, 0.0];
}

export function systemFontFamily() {
    try {
        const iface = new Gio.Settings({schema_id: 'org.gnome.desktop.interface'});
        const raw = (iface.get_string('font-name') || '').trim();
        const family = raw.replace(/\s+\d+(\.\d+)?$/, '').trim();
        return family || 'SF Pro Text';
    } catch {
        return 'SF Pro Text';
    }
}

export function stageScaleFactor() {
    try {
        const tc = St.ThemeContext.get_for_stage(global.stage);
        return Math.max(1.0, tc?.scale_factor ?? 1.0);
    } catch {
        return 1.0;
    }
}

function isInsideButton(actor, stopAt) {
    let cur = actor;
    while (cur && cur !== stopAt) {
        if (cur instanceof St.Button)
            return true;
        cur = cur.get_parent?.();
    }
    return false;
}

export class GlassWidgetCard {
    constructor({
        id,
        title = '',
        width,
        height,
        styleClass = '',
        isLocked,
        isGravity,
        onDragStart,
        onMoved,
        onContextMenu,
        getBackgroundActor,
        getMonitor,
    }) {
        this.id = id;
        this.title = title || id;
        this.width = width;
        this.height = height;
        this._styleClass = styleClass;
        this._isLocked = isLocked;
        this._isGravity = isGravity;
        this._onDragStart = onDragStart;
        this._onMoved = onMoved;
        this._onContextMenu = onContextMenu;
        this._getBackgroundActor = getBackgroundActor;
        this._getMonitor = getMonitor;
        this._dragging = false;
        this._dragStart = null;
        this._vel = {vx: 0, vy: 0};
        this._lastSample = null;
        this._stageGrabId = 0;
        this._monoVal = 0;
        this._monoTarget = 0;
        this._monoTimer = 0;
        this._monoLastUs = 0;

        this.actor = new St.Widget({
            name: `mackali-widget-${id}`,
            style_class: `mackali-widget-card ${styleClass}`,
            width,
            height,
            reactive: true,
            clip_to_allocation: false,
            layout_manager: new Clutter.FixedLayout(),
        });

        // Padded glass host extends SHADOW_PAD beyond all 4 sides of the card so the
        // unified squircle SDF drop shadow and beveled lens refraction never clip.
        const hostW = width + SHADOW_PAD * 2;
        const hostH = height + SHADOW_PAD * 2;
        this._hostW = hostW;
        this._hostH = hostH;

        this._blurHost = new Clutter.Actor({
            layout_manager: new Clutter.FixedLayout(),
            clip_to_allocation: true,
            x: -SHADOW_PAD,
            y: -SHADOW_PAD,
            width: hostW,
            height: hostH,
            reactive: false,
        });
        this._backdropSlot = new Clutter.Actor({
            layout_manager: new Clutter.FixedLayout(),
            clip_to_allocation: true,
            x: 0,
            y: 0,
            width: hostW,
            height: hostH,
            reactive: false,
        });
        this._overlaySlot = new Clutter.Actor({
            layout_manager: new Clutter.BinLayout(),
            x: SHADOW_PAD,
            y: SHADOW_PAD,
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

        // Foreground surface sits at (0, 0) matching exact logical card bounds
        const surfaceFallback = this._clipEffect ? '' : ' mackali-widget-fallback';
        this.surface = new St.Widget({
            style_class: `mackali-widget-surface ${styleClass}${surfaceFallback}`,
            style: `font-family: "${systemFontFamily()}", "SF Pro Text", sans-serif;`,
            x: 0,
            y: 0,
            width,
            height,
            clip_to_allocation: false,
            layout_manager: new Clutter.BinLayout(),
        });
        this._desatEffect = null;
        try {
            if (Clutter.DesaturateEffect) {
                this._desatEffect = new Clutter.DesaturateEffect({factor: 0});
                this.surface.add_effect(this._desatEffect);
            }
        } catch {
            this._desatEffect = null;
        }
        this.actor.add_child(this.surface);

        this._pressId = this.actor.connect('button-press-event', (_a, event) => this._onPress(event));
        this._releaseId = this.actor.connect('button-release-event', (_a, event) => {
            return event.get_button() === 3 ? Clutter.EVENT_STOP : Clutter.EVENT_PROPAGATE;
        });
        this._posIds = [
            this.actor.connect('notify::x', () => this.syncBackdrop()),
            this.actor.connect('notify::y', () => this.syncBackdrop()),
        ];

        this._themeCtx = St.ThemeContext.get_for_stage(global.stage);
        this._scaleId = this._themeCtx.connect('notify::scale-factor', () => {
            this._clipEffect?.setScale(stageScaleFactor());
        });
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
        if (!bgActor || !LiquidGlassEffect)
            return;
        try {
            // Create and attach the squircle LiquidGlassEffect BEFORE mounting the padded
            // blurred wallpaper clone. If shader initialization ever fails, never leave an
            // unmasked SHADOW_PAD blur rectangle behind the card (which would overlap neighbors).
            const clipEffect = new LiquidGlassEffect();
            const isCrystal = this._styleClass.includes('mackali-widget-notes');
            clipEffect.setShape(
                this._hostW, this._hostH,
                this.width, this.height,
                WIDGET_RADIUS,
                stageScaleFactor(),
                widgetTintForClass(this._styleClass),
                this._monoVal,
                isCrystal ? 1.45 : 1.0);
            this._blurHost.add_effect(clipEffect);

            const clone = new Clutter.Clone({
                source: bgActor,
                reactive: false,
            });
            const blur = new Shell.BlurEffect({
                mode: Shell.BlurMode.ACTOR,
                radius: 28,
                brightness: 1.0,
            });
            clone.add_effect(blur);
            this._clipEffect = clipEffect;
            this._blurClone = clone;
            this._backdropSlot.add_child(clone);
            this.syncBackdrop();
        } catch (e) {
            this._backdropSlot.destroy_all_children();
            this._blurClone = null;
            if (this._clipEffect) {
                try {
                    this._blurHost.remove_effect(this._clipEffect);
                } catch {}
                this._clipEffect = null;
            }
            console.error(`macKali widgets: blur setup fallback (${this.id}): ${e.message}`);
        }
    }

    refreshWallpaper() {
        this._setupBlurBackdrop();
    }

    setMonochrome(enabled, animate = true) {
        const target = enabled ? 1.0 : 0.0;
        if (Math.abs(target - this._monoTarget) < 0.001 && !this._monoTimer)
            return;
        this._monoTarget = target;
        if (this._monoTimer) {
            GLib.source_remove(this._monoTimer);
            this._monoTimer = 0;
        }
        if (!animate) {
            this._applyMono(target);
            return;
        }
        this._monoLastUs = GLib.get_monotonic_time();
        this._monoTimer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 16, () => {
            if (!this.actor) {
                this._monoTimer = 0;
                return GLib.SOURCE_REMOVE;
            }
            const nowUs = GLib.get_monotonic_time();
            const dt = Math.min(0.05, Math.max(0.004, (nowUs - this._monoLastUs) / 1e6));
            this._monoLastUs = nowUs;
            const step = dt / 0.24;
            const diff = this._monoTarget - this._monoVal;
            if (Math.abs(diff) <= step) {
                this._applyMono(this._monoTarget);
                this._monoTimer = 0;
                return GLib.SOURCE_REMOVE;
            }
            this._applyMono(this._monoVal + Math.sign(diff) * step);
            return GLib.SOURCE_CONTINUE;
        });
    }

    _applyMono(val) {
        this._monoVal = Math.max(0, Math.min(1, val));
        this._clipEffect?.setMono(this._monoVal);
        if (this._desatEffect)
            this._desatEffect.factor = this._monoVal * 0.88;
        if (this.surface)
            this.surface.opacity = Math.round(255 - this._monoVal * 34);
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
        const relX = (this.actor.x - SHADOW_PAD) - monitor.x;
        const relY = (this.actor.y - SHADOW_PAD) - monitor.y;
        this._blurClone.set_size(monitor.width, monitor.height);
        this._blurClone.set_position(-relX, -relY);
    }

    beginDrag(px, py) {
        if (this._isLocked?.() || this._dragging)
            return false;
        if (this._stageGrabId) {
            global.stage.disconnect(this._stageGrabId);
            this._stageGrabId = 0;
        }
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
        this.actor.opacity = 240;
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
        return true;
    }

    _onPress(event) {
        const btn = event.get_button();
        if (btn === 3) {
            const [px, py] = event.get_coords();
            this._onContextMenu?.(this, px, py);
            return Clutter.EVENT_STOP;
        }
        // Let interactive St.Button children (e.g. Notes +, note rows, checkboxes)
        // receive press & release cleanly instead of hijacking them for card dragging.
        const source = event.get_source?.() ?? global.stage.get_event_actor?.(event);
        if (isInsideButton(source, this.actor))
            return Clutter.EVENT_PROPAGATE;
        if (btn !== 1 || this._isLocked?.())
            return Clutter.EVENT_PROPAGATE;
        const [px, py] = event.get_coords();
        return this.beginDrag(px, py) ? Clutter.EVENT_STOP : Clutter.EVENT_PROPAGATE;
    }

    _finishDrag() {
        this._dragging = false;
        if (this.actor)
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
        if (this._monoTimer) {
            GLib.source_remove(this._monoTimer);
            this._monoTimer = 0;
        }
        if (this._stageGrabId) {
            global.stage.disconnect(this._stageGrabId);
            this._stageGrabId = 0;
        }
        if (this._scaleId && this._themeCtx) {
            try {
                this._themeCtx.disconnect(this._scaleId);
            } catch {}
        }
        this._scaleId = 0;
        this._themeCtx = null;
        if (this._pressId && this.actor)
            this.actor.disconnect(this._pressId);
        if (this._releaseId && this.actor)
            this.actor.disconnect(this._releaseId);
        this._pressId = this._releaseId = 0;
        for (const id of this._posIds ?? []) {
            try {
                this.actor?.disconnect(id);
            } catch {}
        }
        this._posIds = [];
        this._desatEffect = null;
        this._clipEffect = null;
        this._blurClone = null;
        this.actor?.destroy();
        this.actor = null;
    }
}
