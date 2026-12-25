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
    let families: [(&str, bool); 3] = [
        ("MacTahoe-", true), // GTK / shell: MacTahoe-Light, MacTahoe-Dark
        ("macKali-", true),  // icon overlay: macKali-Light, macKali-Dark
        ("MacTahoe-", false), // icons: MacTahoe-light, MacTahoe-dark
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
        assert_eq!(themed_name("macKali-Light", Variant::Dark).as_deref(), Some("macKali-Dark"));
        assert_eq!(themed_name("MacTahoe-light", Variant::Dark).as_deref(), Some("MacTahoe-dark"));
    }

    #[test]
    fn already_right_or_foreign_is_left_alone() {
        assert_eq!(themed_name("MacTahoe-Dark", Variant::Dark), None);
        assert_eq!(themed_name("Adwaita", Variant::Dark), None);
        assert_eq!(themed_name("WhiteSur-Dark", Variant::Light), None);
        assert_eq!(themed_name("MacTahoe", Variant::Dark), None);
        assert_eq!(themed_name("MacTahoe-Dark-solid", Variant::Light), None);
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
}
