/* macos-lockscreen@gunjan-ghangare
 * Transparent lock-screen top bar with optional right-side status items.
 */

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {PANEL_LOCK_CLASS, SETTINGS_KEYS} from './constants.js';

const HIDDEN_LOCK_ROLES = ['a11y', 'dwellClick'];

export class PanelStyler {
    constructor(settings) {
        this._settings = settings;
        this._hiddenRoles = [];
        this._leftVisible = true;
        this._centerVisible = true;
        this._rightVisible = true;
        this._applied = false;
        this._ink = '#ffffff';
    }

    setInk(color) {
        this._ink = color || '#ffffff';
        if (this._applied)
            this._applyInk();
    }

    _applyInk() {
        const panel = Main.panel;
        if (!panel)
            return;

        const ink = this._ink;
        try {
            panel.style = `color: ${ink};`;
        } catch {
            // Panel may already be destroyed.
        }

        for (const button of panel._rightBox?.get_children?.() ?? []) {
            try {
                button.style = `color: ${ink};`;
            } catch {
                // Status button may already be destroyed.
            }
        }
    }

    enable() {
        Main.sessionMode.connectObject('updated', () => this.sync(), this);
        this._settings.connectObject(
            `changed::${SETTINGS_KEYS.showStatusItems}`,
            () => this.sync(),
            this
        );
        this.sync();
    }

    disable() {
        try {
            Main.sessionMode.disconnectObject(this);
        } catch {
            // Session mode may already be gone.
        }
        try {
            this._settings.disconnectObject(this);
        } catch {
            // Settings object may already be gone.
        }
        this._restore();
    }

    sync() {
        const locked = Main.sessionMode.currentMode === 'unlock-dialog' ||
            Boolean(Main.sessionMode.isLocked);
        if (locked)
            this._apply();
        else
            this._restore();
    }

    _apply() {
        const panel = Main.panel;
        if (!panel)
            return;

        panel.add_style_class_name(PANEL_LOCK_CLASS);

        if (!this._applied) {
            this._leftVisible = panel._leftBox?.visible ?? true;
            this._centerVisible = panel._centerBox?.visible ?? true;
            this._rightVisible = panel._rightBox?.visible ?? true;
        }

        panel._leftBox?.hide();
        panel._centerBox?.hide();

        const showStatus = this._settings.get_boolean(SETTINGS_KEYS.showStatusItems);
        if (showStatus)
            panel._rightBox?.show();
        else
            panel._rightBox?.hide();

        this._hiddenRoles = [];
        for (const role of HIDDEN_LOCK_ROLES) {
            const indicator = panel.statusArea?.[role];
            if (indicator?.container?.visible) {
                indicator.container.hide();
                this._hiddenRoles.push(role);
            }
        }

        this._applyInk();
        this._applied = true;
    }

    _restore() {
        const panel = Main.panel;
        if (!panel || !this._applied)
            return;

        panel.remove_style_class_name(PANEL_LOCK_CLASS);
        try {
            panel.style = null;
            for (const button of panel._rightBox?.get_children?.() ?? [])
                button.style = null;
        } catch {
            // Panel may already be destroyed.
        }

        if (this._leftVisible)
            panel._leftBox?.show();
        if (this._centerVisible)
            panel._centerBox?.show();
        if (this._rightVisible)
            panel._rightBox?.show();

        for (const role of this._hiddenRoles) {
            const indicator = panel.statusArea?.[role];
            indicator?.container?.show();
        }
        this._hiddenRoles = [];

        // Let GNOME rebuild the panel for the current session mode.
        try {
            panel._updatePanel();
        } catch (e) {
            logError(e, 'macOS Lock Screen: failed to restore the default panel');
        }

        this._applied = false;
    }
}
