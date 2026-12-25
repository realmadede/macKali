# Translating the macKali GNOME Shell Extension

Translations use standard GNU `gettext` (`gettext-domain: mackali-shell`).

## Adding a new language

```bash
cd shell-extension/mackali-shell@realmadede.github.io/po
msginit -i mackali-shell.pot -o <locale>.po -l <locale>
```

1. Translate the `msgstr` entries in `<locale>.po`.
2. Add `<locale>` (for example `fr`, `es`, `de`, `sw`) on a new line in `LINGUAS`.
3. Rebuild and verify the extension bundle:
   ```bash
   ./scripts/pack-extension.sh
   ```
   `pack-extension.sh` automatically compiles any `.po` files into `locale/` inside the EGO zip.
