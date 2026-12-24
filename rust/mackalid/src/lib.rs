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
}
