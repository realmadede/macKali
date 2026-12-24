// Test-only helper for tests/preview-shell.sh. It runs inside a private, headless
// GNOME Shell: waits, optionally hides the overview, saves a screenshot and reports.
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Shell from 'gi://Shell';
import Clutter from 'gi://Clutter';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

export default class PreviewHelper extends Extension {
    enable() {
        const out = GLib.getenv('MACKALI_PREVIEW_OUT');
        const delay = parseInt(GLib.getenv('MACKALI_PREVIEW_DELAY') ?? '8', 10);
        const showOverview = GLib.getenv('MACKALI_PREVIEW_OVERVIEW') === '1';
        const clickClock = GLib.getenv('MACKALI_PREVIEW_OPEN') ?? '';
        // "X,Y" in screen pixels, or "win:X,Y" relative to the focused window's frame
        const pointerSpec = GLib.getenv('MACKALI_PREVIEW_POINTER') ?? '';
        const relative = pointerSpec.startsWith('win:');
        const pointer = pointerSpec.replace(/^win:/, '').split(',').map(Number);

        this._timer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, delay, () => {
            this._timer = 0;
            if (showOverview)
                Main.overview.show();
            else
                Main.overview.hide();
            if (clickClock === 'datemenu')
                Main.panel.statusArea.dateMenu?.menu?.open();
            const hasPointer = pointer.length === 2 && pointer.every(n => Number.isFinite(n));
            // Move the pointer once the overview animation is over, then give the app time to repaint
            this._move = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1200, () => {
                this._move = 0;
                this._runEval();
                if (hasPointer) {
                    const rect = relative ? global.display.focus_window?.get_frame_rect() : null;
                    this._movePointer(pointer[0] + (rect?.x ?? 0), pointer[1] + (rect?.y ?? 0));
                }
                return GLib.SOURCE_REMOVE;
            });
            const late = hasPointer || Boolean(GLib.getenv('MACKALI_PREVIEW_EVAL'));
            this._shot = GLib.timeout_add(GLib.PRIORITY_DEFAULT, late ? 2500 : 1500, () => {
                this._shot = 0;
                this._capture(out);
                return GLib.SOURCE_REMOVE;
            });
            return GLib.SOURCE_REMOVE;
        });
    }

    _movePointer(x, y) {
        const seat = Clutter.get_default_backend().get_default_seat();
        this._pointer ??= seat.create_virtual_device(Clutter.InputDeviceType.POINTER_DEVICE);
        // Leave the top-left hot corner vertically first: its pointer barrier would
        // otherwise pin x to 0 on a diagonal move from the origin
        seat.warp_pointer(global.get_pointer()[0], y);
        seat.warp_pointer(x - 2, y);
        // A real motion event so the client under the pointer gets enter + motion
        this._pointer.notify_relative_motion(GLib.get_monotonic_time(), 2, 0);
    }

    // Test-only debugging: evaluate MACKALI_PREVIEW_EVAL inside the preview shell
    _runEval() {
        const code = GLib.getenv('MACKALI_PREVIEW_EVAL');
        if (!code)
            return;
        try {
            // eslint-disable-next-line no-new-func
            const result = new Function('Main', 'global', code)(Main, global);
            console.warn(`MACKALI_PREVIEW_EVAL ${JSON.stringify(result)}`);
        } catch (e) {
            console.warn(`MACKALI_PREVIEW_EVAL_ERROR ${e}`);
        }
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
        if (this._move)
            GLib.source_remove(this._move);
        this._move = 0;
        this._timer = this._shot = 0;
        this._pointer = null;
    }
}
