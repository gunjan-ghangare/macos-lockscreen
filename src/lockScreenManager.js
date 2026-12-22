/* macos-lockscreen@gunjan-ghangare
 * Decorates GNOME Shell 51 UnlockDialog instances and restores them on disable.
 */

import Clutter from 'gi://Clutter';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {AuthStyler} from './authStyler.js';
import {MacOSLockClock} from './clockWidget.js';
import {DIALOG_CLASS, ESC_HINT} from './constants.js';
import {MacOSUnlockLayout} from './unlockLayout.js';
import {MacOSUserBlock} from './userBlock.js';

function findMainBox(dialog) {
    if (!dialog)
        return null;

    for (const child of dialog.get_children()) {
        if (child === dialog._backgroundGroup)
            continue;
        try {
            if (dialog._stack && child.contains(dialog._stack))
                return child;
        } catch {
            // Child may not implement contains().
        }
    }

    const children = dialog.get_children();
    return children.length > 1 ? children[children.length - 1] : null;
}

export function stripLockScreenBlur(dialog) {
    if (!dialog?._backgroundGroup)
        return;

    for (const widget of dialog._backgroundGroup) {
        try {
            const effect = widget.get_effect('blur');
            if (!effect)
                continue;
            effect.set({
                radius: 0,
                brightness: 1.0,
            });
            widget.remove_effect(effect);
        } catch (e) {
            logError(e, 'macOS Lock Screen: failed to remove lock screen blur');
        }
    }
}

export class LockScreenManager {
    constructor(settings) {
        this._settings = settings;
        this._dialog = null;
        this._mainBox = null;
        this._clock = null;
        this._userBlock = null;
        this._escHint = null;
        this._originalLayout = null;
        this._authStyler = new AuthStyler();
        this._settingsId = 0;
        this._dialogDestroyId = 0;
        this._promptVisible = false;
    }

    getDialog() {
        return this._dialog;
    }

    enable() {
        this._settingsId = this._settings.connect('changed', () => this.refresh());
        this.attachExistingDialog();
    }

    disable() {
        if (this._settingsId) {
            this._settings.disconnect(this._settingsId);
            this._settingsId = 0;
        }

        this.undecorateDialog(this._dialog ?? Main.screenShield?._dialog ?? null);
        this._authStyler.reset();
        this._dialog = null;
    }

    attachExistingDialog() {
        const dialog = Main.screenShield?._dialog;
        if (dialog)
            this.decorateDialog(dialog);
    }

    decorateDialog(dialog) {
        if (!dialog)
            return;

        if (this._dialog === dialog && dialog._macosLockScreen)
            return;

        if (this._dialog && this._dialog !== dialog)
            this.undecorateDialog(this._dialog);

        try {
            this._decorateDialog(dialog);
        } catch (e) {
            logError(e, 'macOS Lock Screen: failed to restyle the unlock dialog');
            this.undecorateDialog(dialog);
        }
    }

    undecorateDialog(dialog) {
        if (!dialog)
            return;

        const state = dialog._macosLockScreen;
        this._authStyler.reset();

        if (this._dialogDestroyId && dialog === this._dialog) {
            try {
                dialog.disconnect(this._dialogDestroyId);
            } catch {
                // Dialog may already be destroyed.
            }
            this._dialogDestroyId = 0;
        }

        if (state) {
            try {
                dialog.remove_style_class_name(DIALOG_CLASS);
            } catch {
                // Ignore destroyed actors.
            }

            try {
                if (dialog._clock) {
                    dialog._clock.show();
                    dialog._clock.opacity = 255;
                }
            } catch {
                // Ignore destroyed actors.
            }

            try {
                if (state.mainBox && state.originalLayout)
                    state.mainBox.layout_manager = state.originalLayout;
            } catch (e) {
                logError(e, 'macOS Lock Screen: failed to restore the unlock dialog layout');
            }

            for (const actor of [state.clock, state.userBlock, state.escHint]) {
                try {
                    actor?.destroy();
                } catch {
                    // Ignore destroyed actors.
                }
            }

            try {
                if (dialog._authPrompt?._userWell) {
                    dialog._authPrompt._userWell.set_height(-1);
                    dialog._authPrompt._userWell.show();
                    dialog._authPrompt._userWell.opacity = 255;
                }
                dialog._authPrompt?.cancelButton?.show();
                dialog._authPrompt?._capsLockWarningLabel?.show();
                dialog._authPrompt?._message?.show();
            } catch {
                // Ignore destroyed actors.
            }

            delete dialog._macosLockScreen;
        }

        try {
            dialog._updateBackgrounds?.();
        } catch (e) {
            logError(e, 'macOS Lock Screen: failed to restore lock screen backgrounds');
        }

        if (this._dialog === dialog) {
            this._dialog = null;
            this._mainBox = null;
            this._clock = null;
            this._userBlock = null;
            this._escHint = null;
            this._originalLayout = null;
        }
    }

    refresh() {
        if (!this._dialog?._macosLockScreen)
            return;

        this._clock?.applySettings();
        this._userBlock?.syncSettings();
        this._syncPromptState(this._dialog, false);
        this._dialog.queue_relayout();
    }

    onPromptShown(dialog) {
        if (!dialog?._macosLockScreen)
            return;

        if (dialog._authPrompt)
            this._authStyler.apply(dialog._authPrompt);

        this._syncPromptState(dialog, false);
        this._focusPassword(dialog);
        dialog.queue_relayout();
    }

    onClockShown(dialog) {
        if (!dialog?._macosLockScreen)
            return;

        this._syncPromptState(dialog, false);
        dialog.queue_relayout();
    }

    onTransition(dialog, progress) {
        if (!dialog?._macosLockScreen)
            return;

        if (dialog._clock) {
            dialog._clock.hide();
            dialog._clock.opacity = 0;
        }

        const promptVisible = progress > 0.01;
        if (dialog._promptBox) {
            dialog._promptBox.opacity = Math.round(255 * Math.max(progress, promptVisible ? 1 : 0));
            dialog._promptBox.translation_y = 0;
            dialog._promptBox.scale_x = 1;
            dialog._promptBox.scale_y = 1;
        }

        if (promptVisible === this._promptVisible)
            return;

        this._promptVisible = promptVisible;
        this._userBlock?.setPromptVisible(promptVisible, false);
        this._setEscHintVisible(promptVisible, promptVisible ? 1 : 0, false);
        if (promptVisible)
            this._focusPassword(dialog);
        dialog.queue_relayout();
    }

    onAuthFailed(dialog) {
        if (!dialog?._macosLockScreen)
            return;
        this._authStyler.shake();
    }

    _decorateDialog(dialog) {
        const mainBox = findMainBox(dialog);
        if (!mainBox)
            throw new Error('UnlockDialog main box was not found');

        stripLockScreenBlur(dialog);

        dialog.add_style_class_name(DIALOG_CLASS);

        if (dialog._clock) {
            dialog._clock.hide();
            dialog._clock.opacity = 0;
        }

        const clock = new MacOSLockClock(this._settings);
        const userBlock = new MacOSUserBlock(this._settings, () => {
            try {
                dialog._showPrompt();
            } catch (e) {
                logError(e, 'macOS Lock Screen: failed to open the password prompt');
            }
        });
        const escHint = new St.Label({
            style_class: 'macos-lockscreen-esc-hint',
            text: ESC_HINT,
            x_align: Clutter.ActorAlign.CENTER,
            opacity: 0,
        });

        mainBox.add_child(clock);
        mainBox.add_child(userBlock);
        mainBox.add_child(escHint);

        const originalLayout = mainBox.layout_manager;
        dialog._macosLockScreen = {
            mainBox,
            clock,
            userBlock,
            escHint,
            originalLayout,
        };
        mainBox.layout_manager = new MacOSUnlockLayout(dialog, clock, userBlock, escHint);

        this._dialog = dialog;
        this._mainBox = mainBox;
        this._clock = clock;
        this._userBlock = userBlock;
        this._escHint = escHint;
        this._originalLayout = originalLayout;

        this._dialogDestroyId = dialog.connect('destroy', () => {
            this._authStyler.reset();
            this._dialog = null;
            this._mainBox = null;
            this._clock = null;
            this._userBlock = null;
            this._escHint = null;
            this._originalLayout = null;
            this._dialogDestroyId = 0;
        });

        if (dialog._authPrompt)
            this._authStyler.apply(dialog._authPrompt);

        this._syncPromptState(dialog, false);
        dialog.queue_relayout();
    }

    _syncPromptState(dialog, _animate) {
        const promptVisible = Boolean(dialog._promptBox?.visible) &&
            (dialog._adjustment?.value ?? (dialog._activePage === dialog._promptBox ? 1 : 0)) > 0.01;

        this._promptVisible = promptVisible;
        this._userBlock?.setPromptVisible(promptVisible, false);
        this._setEscHintVisible(promptVisible, promptVisible ? 1 : 0, false);

        if (dialog._clock) {
            dialog._clock.hide();
            dialog._clock.opacity = 0;
        }

        if (dialog._promptBox) {
            dialog._promptBox.opacity = promptVisible ? 255 : 0;
            dialog._promptBox.translation_y = 0;
            dialog._promptBox.scale_x = 1;
            dialog._promptBox.scale_y = 1;
        }
    }

    _setEscHintVisible(visible, progress = visible ? 1 : 0, _animate = false) {
        if (!this._escHint)
            return;

        this._escHint.remove_all_transitions();
        this._escHint.visible = visible;
        this._escHint.opacity = Math.round(255 * (visible ? progress : 0));
    }

    _focusPassword(dialog) {
        const entry = dialog._authPrompt?._entry;
        if (!entry)
            return;

        try {
            entry.grab_key_focus();
        } catch (e) {
            logError(e, 'macOS Lock Screen: failed to focus the password entry');
        }
    }

    snapPrompt(dialog, showPrompt) {
        if (!dialog?._macosLockScreen || !dialog._adjustment)
            return;

        dialog._adjustment.remove_transition('value');
        dialog._adjustment.value = showPrompt ? 1 : 0;
        this._syncPromptState(dialog, false);
        if (showPrompt) {
            this._focusPassword(dialog);
        } else {
            try {
                dialog._maybeDestroyAuthPrompt?.();
            } catch (e) {
                logError(e, 'macOS Lock Screen: failed to release the auth prompt');
            }
        }
        dialog.queue_relayout();
    }
}
