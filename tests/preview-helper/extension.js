// Test-only helper for tests/preview-shell.sh. It runs inside a private, headless
// GNOME Shell: waits, optionally hides the overview, saves a screenshot and reports.
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Shell from 'gi://Shell';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

export default class PreviewHelper extends Extension {
    enable() {
        const out = GLib.getenv('MACKALI_PREVIEW_OUT');
        const delay = parseInt(GLib.getenv('MACKALI_PREVIEW_DELAY') ?? '8', 10);
        const showOverview = GLib.getenv('MACKALI_PREVIEW_OVERVIEW') === '1';
        const clickClock = GLib.getenv('MACKALI_PREVIEW_OPEN') ?? '';

        this._timer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, delay, () => {
            this._timer = 0;
            if (showOverview)
                Main.overview.show();
            else
                Main.overview.hide();
            if (clickClock === 'datemenu')
                Main.panel.statusArea.dateMenu?.menu?.open();
            this._shot = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1500, () => {
                this._shot = 0;
                this._capture(out);
                return GLib.SOURCE_REMOVE;
            });
            return GLib.SOURCE_REMOVE;
        });
    }

    _capture(out) {
        try {
            const file = Gio.File.new_for_path(out);
            const stream = file.replace(null, false, Gio.FileCreateFlags.NONE, null);
            const shooter = new Shell.Screenshot();
            shooter.screenshot(false, stream, (obj, res) => {
                try {
                    obj.screenshot_finish(res);
                    stream.close(null);
                    const enabled = Main.extensionManager.getUuids()
                        .map(u => Main.extensionManager.lookup(u))
                        .filter(e => e)
                        .map(e => `${e.uuid}=${e.state}${e.error ? ' ERROR: ' + e.error : ''}`);
                    console.warn(`MACKALI_PREVIEW_EXTENSIONS ${JSON.stringify(enabled)}`);
                    console.warn('MACKALI_PREVIEW_DONE');
                } catch (e) {
                    console.warn(`MACKALI_PREVIEW_FAIL ${e}`);
                }
            });
        } catch (e) {
            console.warn(`MACKALI_PREVIEW_FAIL ${e}`);
        }
    }

    disable() {
        if (this._timer)
            GLib.source_remove(this._timer);
        if (this._shot)
            GLib.source_remove(this._shot);
        this._timer = this._shot = 0;
    }
}
