# macKali GNOME Extensions Architecture

This directory houses the JSON schema and verified extension manifests utilized by **macKali v2** (whose active install profile lives in [`profiles/default.json`](../profiles/default.json)).

## Directory Layout

```
extensions/
├── manifest-schema.json    # JSON Schema definition for all extension manifests
└── manifests/              # Individual verified extension manifests
    ├── mackali-shell.json
    ├── glidedock.json
    ├── macos-control-center.json
    ├── blur-my-shell.json
    ├── rounded-window-corners.json
    ├── compiz-alike-magic-lamp-effect.json
    ├── compiz-windows-effect.json
    ├── desktop-cube.json
    └── dash-to-dock.json   # v1 upgrade / rollback compatibility
```

## Validating Manifests

Run `./install.sh --check` or `./tests/run-tests.sh` to validate all manifests against `manifest-schema.json` and check live GNOME compatibility.
