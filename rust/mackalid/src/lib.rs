//! Pure rules used by `mackalid`, kept apart from GSettings so they can be unit tested.

/// Light or dark appearance, following `org.gnome.desktop.interface color-scheme`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Variant {
    Light,
    Dark,
}

impl Variant {
    /// GNOME's `default` scheme is the light appearance.
    pub fn from_color_scheme(scheme: &str) -> Variant {
        if scheme == "prefer-dark" {
            Variant::Dark
        } else {
            Variant::Light
        }
    }

    /// "Light" / "Dark", as in MacTahoe-Light and the libadwaita CSS folders
    pub fn title(self) -> &'static str {
        match self {
            Variant::Light => "Light",
            Variant::Dark => "Dark",
        }
    }

    /// "light" / "dark", as in the MacTahoe icon themes
    pub fn lower(self) -> &'static str {
        match self {
            Variant::Light => "light",
            Variant::Dark => "dark",
        }
    }
}

/// The theme name to use for `variant`, or `None` when `current` is not a theme family that
/// macKali manages (the user's own choices are never changed).
pub fn themed_name(current: &str, variant: Variant) -> Option<String> {
    let families: [(&str, bool); 5] = [
        ("MacTahoe-", true),  // GTK / shell: MacTahoe-Light, MacTahoe-Dark
        ("WhiteSur-", true),  // GTK / shell fallback: WhiteSur-Light, WhiteSur-Dark
        ("macKali-", true),   // icon overlay: macKali-Light, macKali-Dark
        ("MacTahoe-", false), // icons: MacTahoe-light, MacTahoe-dark
        ("WhiteSur-", false), // icons: WhiteSur-light, WhiteSur-dark
    ];
    for (prefix, titled) in families {
        let Some(rest) = current.strip_prefix(prefix) else { continue };
        let (light, dark, want) = if titled {
            ("Light", "Dark", variant.title())
        } else {
            ("light", "dark", variant.lower())
        };
        if rest == light || rest == dark {
            let next = format!("{prefix}{want}");
            return (next != current).then_some(next);
        }
    }
    None
}

/// Update `gtk-theme-name=...` in GTK `settings.ini` when it belongs to a macKali-managed theme family.
pub fn rewrite_settings_ini_theme(content: &str, variant: Variant) -> Option<String> {
    let mut changed = false;
    let mut out = String::with_capacity(content.len());
    for line in content.split_inclusive('\n') {
        let trimmed = line.trim_end_matches(&['\r', '\n'][..]);
        if let Some(rest) = trimmed.strip_prefix("gtk-theme-name") {
            if let Some(eq_pos) = rest.find('=') {
                let lhs = &rest[..eq_pos];
                if lhs.trim().is_empty() {
                    let cur = rest[eq_pos + 1..].trim();
                    if let Some(next) = themed_name(cur, variant) {
                        let eol = &line[trimmed.len()..];
                        out.push_str("gtk-theme-name=");
                        out.push_str(&next);
                        out.push_str(eol);
                        changed = true;
                        continue;
                    }
                }
            }
        }
        out.push_str(line);
    }
    changed.then_some(out)
}

pub const CSS_BEGIN: &str = "/* === BEGIN MACKALI LIBADWAITA === */";
pub const CSS_END: &str = "/* === END MACKALI LIBADWAITA === */";

/// Point the macKali libadwaita import at `variant`. Returns `None` when the file has no
/// macKali block or already imports the right variant.
pub fn rewrite_gtk4_css(content: &str, variant: Variant) -> Option<String> {
    let start = content.find(CSS_BEGIN)?;
    let end = start + content[start..].find(CSS_END)?;
    let block = &content[start..end];
    let want = format!("mackali/{}/gtk.css", variant.title());
    let other = format!(
        "mackali/{}/gtk.css",
        match variant {
            Variant::Light => "Dark",
            Variant::Dark => "Light",
        }
    );
    if !block.contains(&other) {
        return None;
    }
    let new_block = block.replace(&other, &want);
    Some(format!("{}{}{}", &content[..start], new_block, &content[end..]))
}

// ---------------------------------------------------------------------------- GNOME Terminal profile

pub const TERMINAL_PROFILE_UUID: &str = "7a2c6b10-4e9d-4c8f-9b2a-6d1e0f4c8a01";
pub const TERMINAL_CSS_BEGIN: &str = "/* === BEGIN MACKALI TERMINAL === */";
pub const TERMINAL_CSS_END: &str = "/* === END MACKALI TERMINAL === */";

/// Render macKali's GTK3 Terminal CSS block (inner padding + seamless headerbar tone).
pub fn render_terminal_gtk3_css(variant: Variant) -> String {
    let (bg, bg_backdrop, border_col, shadow_col) = match variant {
        Variant::Dark => (
            "rgba(18, 19, 24, 0.92)",
            "rgba(18, 19, 24, 0.86)",
            "rgba(255, 255, 255, 0.06)",
            "rgba(255, 255, 255, 0.08)",
        ),
        Variant::Light => (
            "rgba(247, 247, 250, 0.96)",
            "rgba(247, 247, 250, 0.90)",
            "rgba(0, 0, 0, 0.08)",
            "rgba(255, 255, 255, 0.85)",
        ),
    };
    format!(
        "{TERMINAL_CSS_BEGIN}\n\
vte-terminal {{\n  padding: 12px 14px;\n}}\n\
terminal-window headerbar.titlebar,\n\
terminal-window headerbar.titlebar.default-decoration,\n\
.terminal-window headerbar.titlebar,\n\
.terminal-window headerbar.titlebar.default-decoration {{\n\
  background-color: {bg};\n\
  background-image: none;\n\
  border-bottom: 1px solid {border_col};\n\
  box-shadow: inset 0 1px {shadow_col};\n\
}}\n\
terminal-window headerbar.titlebar:backdrop,\n\
terminal-window headerbar.titlebar.default-decoration:backdrop,\n\
.terminal-window headerbar.titlebar:backdrop,\n\
.terminal-window headerbar.titlebar.default-decoration:backdrop {{\n\
  background-color: {bg_backdrop};\n\
  background-image: none;\n\
}}\n\
{TERMINAL_CSS_END}"
    )
}

/// Update ONLY macKali's Terminal block in `~/.config/gtk-3.0/gtk.css`, preserving all other CSS.
pub fn rewrite_terminal_gtk3_css(content: &str, variant: Variant) -> Option<String> {
    let start = content.find(TERMINAL_CSS_BEGIN)?;
    let end = start + content[start..].find(TERMINAL_CSS_END)? + TERMINAL_CSS_END.len();
    let replacement = render_terminal_gtk3_css(variant);
    if content[start..end] == replacement {
        return None;
    }
    Some(format!("{}{}{}", &content[..start], replacement, &content[end..]))
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TerminalMode {
    Off,
    Follow,
    Dark,
}

/// Parse `~/.config/macKali/terminal-profile.conf` (`mode=follow` | `mode=dark` | `mode=off`).
pub fn parse_terminal_mode(content: &str) -> TerminalMode {
    for line in content.lines() {
        let trimmed = line.trim();
        if let Some(val) = trimmed.strip_prefix("mode=") {
            return match val.trim() {
                "follow" => TerminalMode::Follow,
                "dark" => TerminalMode::Dark,
                _ => TerminalMode::Off,
            };
        }
    }
    TerminalMode::Off
}

/// Resolve which variant macKali's GNOME Terminal profile should display, or `None` when disabled.
pub fn terminal_variant(mode: TerminalMode, system_variant: Variant) -> Option<Variant> {
    match mode {
        TerminalMode::Off => None,
        TerminalMode::Follow => Some(system_variant),
        TerminalMode::Dark => Some(Variant::Dark),
    }
}

pub struct TerminalPalette {
    pub background: &'static str,
    pub foreground: &'static str,
    pub bold: &'static str,
    pub cursor_bg: &'static str,
    pub cursor_fg: &'static str,
    pub transparency_percent: i32,
    pub theme_variant: &'static str,
    pub palette: [&'static str; 16],
}

pub fn terminal_palette(variant: Variant) -> TerminalPalette {
    match variant {
        Variant::Dark => TerminalPalette {
            background: "#121318",
            foreground: "#f5f5f7",
            bold: "#ffffff",
            cursor_bg: "#0a84ff",
            cursor_fg: "#ffffff",
            transparency_percent: 12,
            theme_variant: "dark",
            palette: [
                "#2c2d35", "#ff453a", "#30d158", "#ffd60a",
                "#0a84ff", "#bf5af2", "#64d2ff", "#e5e5ea",
                "#636366", "#ff6961", "#4cd964", "#ffe047",
                "#409cff", "#da8fff", "#70d7ff", "#ffffff",
            ],
        },
        Variant::Light => TerminalPalette {
            background: "#f7f7fa",
            foreground: "#1d1d1f",
            bold: "#000000",
            cursor_bg: "#007aff",
            cursor_fg: "#ffffff",
            transparency_percent: 8,
            theme_variant: "light",
            palette: [
                "#1d1d1f", "#d70015", "#1b8a3a", "#a16207",
                "#0062cc", "#8944ab", "#0e7490", "#6e6e73",
                "#48484a", "#ff3b30", "#248a3d", "#b25000",
                "#007aff", "#af52de", "#0891b2", "#8e8e93",
            ],
        },
    }
}

// ---------------------------------------------------------------------------- Automatic update check

/// Parse a strict `X.Y.Z` or `vX.Y.Z` release tag into `(major, minor, patch)`.
pub fn parse_semver(raw: &str) -> Option<(u64, u64, u64)> {
    let s = raw.trim().strip_prefix('v').unwrap_or(raw.trim());
    let mut parts = s.split('.');
    let major = parts.next()?.parse::<u64>().ok()?;
    let minor = parts.next()?.parse::<u64>().ok()?;
    let patch = parts.next()?.parse::<u64>().ok()?;
    if parts.next().is_some() {
        return None;
    }
    Some((major, minor, patch))
}

/// True when `latest` is a valid SemVer release strictly newer than `current`.
pub fn is_newer_version(current: &str, latest: &str) -> bool {
    match (parse_semver(current), parse_semver(latest)) {
        (Some(cur), Some(lat)) => lat > cur,
        _ => false,
    }
}

/// Extract a strict `"tag_name": "vX.Y.Z"` value from GitHub's `/releases/latest` JSON payload.
pub fn extract_github_tag(json: &str) -> Option<String> {
    let idx = json.find("\"tag_name\"")?;
    let after = &json[idx + "\"tag_name\"".len()..];
    let colon = after.find(':')?;
    let rest = after[colon + 1..].trim_start();
    let rest = rest.strip_prefix('"')?;
    let end = rest.find('"')?;
    let tag = rest[..end].trim();
    let (maj, min, pat) = parse_semver(tag)?;
    Some(format!("v{maj}.{min}.{pat}"))
}

/// Extract and unescape the `"body"` markdown string from GitHub's `/releases/latest` JSON payload.
pub fn extract_github_body(json: &str) -> Option<String> {
    let idx = json.find("\"body\"")?;
    let after = &json[idx + "\"body\"".len()..];
    let colon = after.find(':')?;
    let rest = after[colon + 1..].trim_start();
    let rest = rest.strip_prefix('"')?;
    let mut out = String::new();
    let mut chars = rest.chars();
    while let Some(c) = chars.next() {
        match c {
            '"' => return Some(out),
            '\\' => match chars.next() {
                Some('n') => out.push('\n'),
                Some('r') => {}
                Some('t') => out.push(' '),
                Some('"') => out.push('"'),
                Some('\\') => out.push('\\'),
                Some('/') => out.push('/'),
                Some('u') => {
                    let hex: String = chars.by_ref().take(4).collect();
                    if hex.len() == 4 {
                        if let Ok(code) = u32::from_str_radix(&hex, 16) {
                            if let Some(ch) = char::from_u32(code) {
                                out.push(ch);
                            }
                        }
                    }
                }
                Some(other) => out.push(other),
                None => break,
            },
            other => out.push(other),
        }
    }
    None
}

fn strip_markdown_links(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut rest = s;
    while let Some(open) = rest.find('[') {
        out.push_str(&rest[..open]);
        let after_open = &rest[open + 1..];
        if let Some(close) = after_open.find("](") {
            let label = &after_open[..close];
            let after_url = &after_open[close + 2..];
            if let Some(end_paren) = after_url.find(')') {
                out.push_str(label);
                rest = &after_url[end_paren + 1..];
                continue;
            }
        }
        out.push('[');
        rest = after_open;
    }
    out.push_str(rest);
    out
}

fn strip_technical_parens(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut rest = s;
    while let Some(open) = rest.find('(') {
        out.push_str(&rest[..open]);
        let after = &rest[open + 1..];
        if let Some(close) = after.find(')') {
            let inner = &after[..close];
            let is_jargon = inner.contains('/')
                || inner.contains('@')
                || inner.contains('`')
                || inner.contains(".js")
                || inner.contains(".rs")
                || inner.contains(".sh")
                || inner.contains(".json")
                || inner.contains(".css")
                || inner.contains(".dconf")
                || inner.contains(".yml")
                || inner.contains("EGO #");
            if !is_jargon {
                out.push('(');
                out.push_str(inner);
                out.push(')');
            }
            rest = &after[close + 1..];
        } else {
            out.push('(');
            rest = after;
        }
    }
    out.push_str(rest);
    out
}

/// Turn raw GitHub markdown release notes into up to 5 plain-English, non-jargon bullet highlights.
pub fn summarize_release_notes(body: &str) -> String {
    let mut bullets: Vec<String> = Vec::new();
    let mut in_code_block = false;
    for raw_line in body.lines() {
        let trimmed = raw_line.trim();
        if trimmed.starts_with("```") {
            in_code_block = !in_code_block;
            continue;
        }
        if in_code_block {
            continue;
        }
        if trimmed == "---" || trimmed.starts_with("### Download") || trimmed.starts_with("## Download") {
            break;
        }
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let Some(item) = trimmed.strip_prefix("- ").or_else(|| trimmed.strip_prefix("* ")) else {
            continue;
        };
        if item.trim_end().ends_with(':') {
            continue;
        }
        let clean = strip_technical_parens(&strip_markdown_links(item))
            .replace("**", "")
            .replace('`', "");
        let collapsed: String = clean.split_whitespace().collect::<Vec<_>>().join(" ");
        let collapsed = collapsed.trim().trim_end_matches(':').trim().to_string();
        if collapsed.len() < 12 {
            continue;
        }
        let line = if collapsed.chars().count() > 140 {
            let cut: String = collapsed.chars().take(137).collect();
            let cut = cut.rsplit_once(' ').map(|(a, _)| a).unwrap_or(&cut);
            format!("• {cut}…")
        } else {
            format!("• {collapsed}")
        };
        bullets.push(line);
        if bullets.len() >= 5 {
            break;
        }
    }
    bullets.join("\n")
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct UpdateState {
    pub enabled: bool,
    pub last_checked: u64,
    pub latest_version: String,
    pub notified_version: String,
    pub release_notes: String,
}

impl Default for UpdateState {
    fn default() -> Self {
        Self {
            enabled: true,
            last_checked: 0,
            latest_version: String::new(),
            notified_version: String::new(),
            release_notes: String::new(),
        }
    }
}

pub fn parse_update_state(content: &str) -> UpdateState {
    let mut st = UpdateState::default();
    for line in content.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let Some((k, v)) = trimmed.split_once('=') else { continue };
        let val = v.trim();
        match k.trim() {
            "enabled" => st.enabled = val != "false" && val != "0",
            "last_checked" => {
                if let Ok(ts) = val.parse::<u64>() {
                    st.last_checked = ts;
                }
            }
            "latest_version" => {
                if parse_semver(val).is_some() {
                    st.latest_version = val.to_string();
                }
            }
            "notified_version" => {
                if parse_semver(val).is_some() {
                    st.notified_version = val.to_string();
                }
            }
            "release_notes" => {
                st.release_notes = val.replace("||", "\n");
            }
            _ => {}
        }
    }
    st
}

pub fn render_update_state(state: &UpdateState) -> String {
    let encoded_notes = state.release_notes.replace('\n', "||");
    format!(
        "enabled={}\nlast_checked={}\nlatest_version={}\nnotified_version={}\nrelease_notes={}\n",
        if state.enabled { "true" } else { "false" },
        state.last_checked,
        state.latest_version,
        state.notified_version,
        encoded_notes,
    )
}

/// True when automatic checks are enabled and at least `interval_secs` have elapsed since the last check.
pub fn should_check_now(state: &UpdateState, now_secs: u64, interval_secs: u64) -> bool {
    if !state.enabled {
        return false;
    }
    state.last_checked == 0 || now_secs.saturating_sub(state.last_checked) >= interval_secs
}

/// Returns `Some(latest_version)` when the user should be notified for a newer release not yet notified.
pub fn pending_notification(state: &UpdateState, current_ver: &str) -> Option<String> {
    if !state.enabled || state.latest_version.is_empty() {
        return None;
    }
    if !is_newer_version(current_ver, &state.latest_version) {
        return None;
    }
    if parse_semver(&state.notified_version) == parse_semver(&state.latest_version) {
        return None;
    }
    Some(state.latest_version.clone())
}

// ---------------------------------------------------------------------------- Auto Sunrise/Sunset Appearance

#[derive(Debug, Clone, PartialEq)]
pub struct AutoAppearanceConfig {
    pub enabled: bool,
    pub lat: Option<f64>,
    pub lon: Option<f64>,
    pub light_hour: f64,
    pub dark_hour: f64,
}

impl Default for AutoAppearanceConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            lat: None,
            lon: None,
            light_hour: 7.0,
            dark_hour: 19.0,
        }
    }
}

pub fn parse_auto_appearance(content: &str) -> AutoAppearanceConfig {
    let mut cfg = AutoAppearanceConfig::default();
    for line in content.lines() {
        let Some((k, v)) = line.trim().split_once('=') else { continue };
        let val = v.trim();
        match k.trim() {
            "enabled" => cfg.enabled = val == "true" || val == "1",
            "lat" => cfg.lat = val.parse::<f64>().ok().filter(|n| n.is_finite() && (-90.0..=90.0).contains(n)),
            "lon" => cfg.lon = val.parse::<f64>().ok().filter(|n| n.is_finite() && (-180.0..=180.0).contains(n)),
            "light_hour" => {
                if let Ok(h) = val.parse::<f64>() {
                    if (0.0..24.0).contains(&h) {
                        cfg.light_hour = h;
                    }
                }
            }
            "dark_hour" => {
                if let Ok(h) = val.parse::<f64>() {
                    if (0.0..24.0).contains(&h) {
                        cfg.dark_hour = h;
                    }
                }
            }
            _ => {}
        }
    }
    cfg
}

/// Pure-Rust NOAA solar sunrise/sunset estimator returning local hours `(sunrise, sunset)`.
/// Falls back to `None` at extreme polar latitudes (midnight sun / polar night).
pub fn solar_sunrise_sunset_hours(day_of_year: u32, lat_deg: f64, lon_deg: f64, tz_offset_hours: f64) -> Option<(f64, f64)> {
    let doy = day_of_year.clamp(1, 366) as f64;
    let gamma = 2.0 * std::f64::consts::PI / 365.0 * (doy - 1.0);
    let eqtime = 229.18
        * (0.000075
            + 0.001868 * gamma.cos()
            - 0.032077 * gamma.sin()
            - 0.014615 * (2.0 * gamma).cos()
            - 0.040849 * (2.0 * gamma).sin());
    let decl = 0.006918
        - 0.399912 * gamma.cos()
        + 0.070257 * gamma.sin()
        - 0.006758 * (2.0 * gamma).cos()
        + 0.000907 * (2.0 * gamma).sin()
        - 0.002697 * (3.0 * gamma).cos()
        + 0.00148 * (3.0 * gamma).sin();

    let lat = lat_deg.to_radians();
    let zenith = 90.833_f64.to_radians();
    let cos_ha = (zenith.cos() / (lat.cos() * decl.cos())) - lat.tan() * decl.tan();
    if !(-1.0..=1.0).contains(&cos_ha) {
        return None;
    }
    let ha_deg = cos_ha.acos().to_degrees();
    let sunrise_min = 720.0 - 4.0 * (lon_deg + ha_deg) - eqtime + tz_offset_hours * 60.0;
    let sunset_min = 720.0 - 4.0 * (lon_deg - ha_deg) - eqtime + tz_offset_hours * 60.0;
    Some(((sunrise_min / 60.0).rem_euclid(24.0), (sunset_min / 60.0).rem_euclid(24.0)))
}

pub fn scheduled_variant(cfg: &AutoAppearanceConfig, day_of_year: u32, local_hour: f64, tz_offset_hours: f64) -> Variant {
    let (sunrise, sunset) = match (cfg.lat, cfg.lon) {
        (Some(lat), Some(lon)) => solar_sunrise_sunset_hours(day_of_year, lat, lon, tz_offset_hours)
            .unwrap_or((cfg.light_hour, cfg.dark_hour)),
        _ => (cfg.light_hour, cfg.dark_hour),
    };
    if local_hour >= sunrise && local_hour < sunset {
        Variant::Light
    } else {
        Variant::Dark
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scheme_maps_to_variant() {
        assert_eq!(Variant::from_color_scheme("prefer-dark"), Variant::Dark);
        assert_eq!(Variant::from_color_scheme("prefer-light"), Variant::Light);
        assert_eq!(Variant::from_color_scheme("default"), Variant::Light);
    }

    #[test]
    fn managed_families_switch() {
        assert_eq!(themed_name("MacTahoe-Dark", Variant::Light).as_deref(), Some("MacTahoe-Light"));
        assert_eq!(themed_name("WhiteSur-Dark", Variant::Light).as_deref(), Some("WhiteSur-Light"));
        assert_eq!(themed_name("macKali-Light", Variant::Dark).as_deref(), Some("macKali-Dark"));
        assert_eq!(themed_name("MacTahoe-light", Variant::Dark).as_deref(), Some("MacTahoe-dark"));
        assert_eq!(themed_name("WhiteSur-light", Variant::Dark).as_deref(), Some("WhiteSur-dark"));
    }

    #[test]
    fn already_right_or_foreign_is_left_alone() {
        assert_eq!(themed_name("MacTahoe-Dark", Variant::Dark), None);
        assert_eq!(themed_name("WhiteSur-Dark", Variant::Dark), None);
        assert_eq!(themed_name("Adwaita", Variant::Dark), None);
        assert_eq!(themed_name("Nordic-Dark", Variant::Light), None);
        assert_eq!(themed_name("MacTahoe", Variant::Dark), None);
        assert_eq!(themed_name("MacTahoe-Dark-solid", Variant::Light), None);
    }

    #[test]
    fn settings_ini_theme_rewrites_managed_families() {
        let ini = "[Settings]\ngtk-theme-name=MacTahoe-Dark\ngtk-decoration-layout=close,minimize,maximize:\n";
        let light = rewrite_settings_ini_theme(ini, Variant::Light).unwrap();
        assert!(light.contains("gtk-theme-name=MacTahoe-Light\n"));
        assert!(light.contains("gtk-decoration-layout=close,minimize,maximize:\n"));
        assert_eq!(rewrite_settings_ini_theme(&light, Variant::Light), None);

        let foreign = "[Settings]\ngtk-theme-name=Adwaita\n";
        assert_eq!(rewrite_settings_ini_theme(foreign, Variant::Dark), None);
    }

    #[test]
    fn css_block_is_rewritten_in_place() {
        let css = format!("{CSS_BEGIN}\n@import url(\"mackali/Dark/gtk.css\");\n{CSS_END}\nlabel {{ color: red; }}\n");
        let out = rewrite_gtk4_css(&css, Variant::Light).unwrap();
        assert!(out.contains("mackali/Light/gtk.css"));
        assert!(out.contains("label { color: red; }"));
        assert_eq!(rewrite_gtk4_css(&out, Variant::Light), None);
    }

    #[test]
    fn css_without_block_is_untouched() {
        assert_eq!(rewrite_gtk4_css("@import url(\"mackali/Dark/gtk.css\");", Variant::Light), None);
    }

    #[test]
    fn terminal_mode_parses_and_resolves() {
        assert_eq!(parse_terminal_mode("mode=follow\nprev_default=abc\n"), TerminalMode::Follow);
        assert_eq!(parse_terminal_mode("mode=dark\n"), TerminalMode::Dark);
        assert_eq!(parse_terminal_mode("mode=off\n"), TerminalMode::Off);
        assert_eq!(parse_terminal_mode(""), TerminalMode::Off);
        assert_eq!(terminal_variant(TerminalMode::Off, Variant::Dark), None);
        assert_eq!(terminal_variant(TerminalMode::Follow, Variant::Light), Some(Variant::Light));
        assert_eq!(terminal_variant(TerminalMode::Dark, Variant::Light), Some(Variant::Dark));
        assert_eq!(terminal_palette(Variant::Light).background, "#f7f7fa");
        assert_eq!(terminal_palette(Variant::Dark).background, "#121318");
    }

    #[test]
    fn terminal_gtk3_css_block_rewrites_cleanly() {
        let dark = format!("/* user */\n{}\n", render_terminal_gtk3_css(Variant::Dark));
        assert_eq!(rewrite_terminal_gtk3_css(&dark, Variant::Dark), None);
        let light = rewrite_terminal_gtk3_css(&dark, Variant::Light).unwrap();
        assert!(light.contains("/* user */"));
        assert!(light.contains("rgba(247, 247, 250, 0.96)"));
        assert_eq!(rewrite_terminal_gtk3_css(&light, Variant::Light), None);
    }

    #[test]
    fn semver_and_github_tag_parsing() {
        assert_eq!(parse_semver("v2.3.0"), Some((2, 3, 0)));
        assert_eq!(parse_semver("2.3.1"), Some((2, 3, 1)));
        assert_eq!(parse_semver("v2.3.0-rc.1"), None);
        assert!(is_newer_version("2.3.0", "v2.3.1"));
        assert!(is_newer_version("v2.3.0", "v2.10.0"));
        assert!(!is_newer_version("2.3.0", "v2.3.0"));
        assert!(!is_newer_version("2.4.0", "v2.3.9"));
        let json = r#"{"url":"https://api.github.com/...","tag_name": "v2.4.0","draft":false}"#;
        assert_eq!(extract_github_tag(json).as_deref(), Some("v2.4.0"));
        assert_eq!(extract_github_tag(r#"{"tag_name":"not-a-ver"}"#), None);
    }

    #[test]
    fn update_state_roundtrip_and_notification_dedup() {
        let mut st = UpdateState::default();
        assert!(should_check_now(&st, 100_000, 86_400));
        st.last_checked = 100_000;
        st.latest_version = "v2.4.0".into();
        assert!(!should_check_now(&st, 120_000, 86_400));
        assert!(should_check_now(&st, 200_000, 86_400));
        assert_eq!(pending_notification(&st, "2.3.0").as_deref(), Some("v2.4.0"));

        st.notified_version = "v2.4.0".into();
        assert_eq!(pending_notification(&st, "2.3.0"), None);

        let serialized = render_update_state(&st);
        let parsed = parse_update_state(&serialized);
        assert_eq!(parsed, st);

        let disabled = parse_update_state("enabled=false\nlatest_version=v2.5.0\n");
        assert!(!should_check_now(&disabled, 999_999, 86_400));
        assert_eq!(pending_notification(&disabled, "2.3.0"), None);
    }

    #[test]
    fn auto_appearance_solar_schedule() {
        let cfg = parse_auto_appearance("enabled=true\nlat=-6.79\nlon=39.20\n");
        assert!(cfg.enabled);
        assert_eq!(cfg.lat, Some(-6.79));
        let (sr, ss) = solar_sunrise_sunset_hours(172, -6.79, 39.20, 3.0).expect("valid sunrise/sunset");
        assert!((5.5..=7.5).contains(&sr), "sunrise={sr}");
        assert!((17.5..=19.5).contains(&ss), "sunset={ss}");
        assert_eq!(scheduled_variant(&cfg, 172, 12.0, 3.0), Variant::Light);
        assert_eq!(scheduled_variant(&cfg, 172, 22.0, 3.0), Variant::Dark);

        let fallback = parse_auto_appearance("enabled=true\nlight_hour=7\ndark_hour=19\n");
        assert_eq!(scheduled_variant(&fallback, 100, 8.5, 0.0), Variant::Light);
        assert_eq!(scheduled_variant(&fallback, 100, 20.5, 0.0), Variant::Dark);
    }

    #[test]
    fn release_notes_summarizer_strips_jargon_and_download_section() {
        let json = r####"{"tag_name":"v2.5.0","body":"### Changed\n- **Rounded Corners (`extensions/manifests/rounded-window-corners.json`)**:\n  - Switched to [Rounded Window Corners Native](https://github.com/ztrahmet/rounded-window-corners) (`rounded-window-corners@ztrahmet.github.io`, EGO `#10809`) for cleaner windows.\n  - Added automatic fallback for older GNOME desktops.\n---\n### Download & Verify\n```bash\ncurl -sLO https://example.com\n```"}"####;
        let body = extract_github_body(json).unwrap();
        let summary = summarize_release_notes(&body);
        assert!(summary.contains("• Switched to Rounded Window Corners Native for cleaner windows."));
        assert!(summary.contains("• Added automatic fallback for older GNOME desktops."));
        assert!(!summary.contains("curl"));
        assert!(!summary.contains(".json"));
        assert!(!summary.contains("EGO #"));
    }
}
