# macKali Configuration Templates

This directory contains `dconf` templates, CSS overrides, and icon overlay mappings used by **macKali v2**.

## Structure

```
config/
├── animations/          # Magic Lamp, Wobbly Windows, and Desktop Cube dconf templates
├── blur/                # Blur My Shell and opt-in Liquid Glass dconf templates
├── control-center/      # macOS Control Center dconf template
├── dock/                # GlideDock (v2) and Dash to Dock (v1 compat) dconf templates
├── firefox/             # Firefox circular traffic-lights CSS
├── gnome/               # GTK3/GTK4 traffic-lights CSS, MacTahoe overrides, and SVG assets
├── icons/               # Apple app icon overlay mapping (golden-gate-map.tsv)
├── rounded/             # Rounded Window Corners dconf template
└── shell/               # MacTahoe GNOME Shell CSS overrides
```

## Safety & Application

All configuration templates in this directory are applied non-destructively via `./install.sh` (which creates an automatic timestamped backup first) and reverted cleanly via `./scripts/uninstall.sh` or `./scripts/restore.sh`.
