/* macos-lockscreen@gunjan-ghangare
 * Decorates GNOME Shell 51 UnlockDialog instances and restores them on disable.
 * Prompt show/hide is a guarded state machine: focus is taken once, layout
 * stays fixed, and only opacity / translation_y animate.
 */

import Clutter from 'gi://Clutter';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {AuthStyler} from './authStyler.js';
import {MacOSLockClock} from './clockWidget.js';
import {
    CROSSFADE_MS,
    DIALOG_CLASS,
    ESC_HINT,
    IDLE_HINT,
    PROMPT_SLIDE_PX,
} from './constants.js';
import {MacOSStackLayout, MacOSUnlockLayout} from './unlockLayout.js';
import {MacOSUserBlock} from './userBlock.js';
import {MacOSWidgetRow} from './widgetRow.js';
import {
    applyLockScreenWallpaper,
    clearLockScreenWallpaper,
} from './wallpaperRenderer.js';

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

function useMotion() {
    try {
        const {reducedMotion} = St.Settings.get();
        return reducedMotion !== St.ReducedMotion.REDUCE;
    } catch {
        return true;
    }
}

function isBlurEffect(effect) {
    if (!effect)
        return false;

    const name = effect.name ?? '';
    if (name === 'blur')
        return true;

    const typeName = effect.constructor?.$gtype?.name ?? effect.constructor?.name ?? '';
    return typeName.includes('Blur');
}

export function stripLockScreenBlur(dialog) {
    if (!dialog?._backgroundGroup)
        return;

    for (const widget of dialog._backgroundGroup) {
        try {
            const named = widget.get_effect('blur');
            if (named)
                widget.remove_effect(named);

            const effects = widget.get_effects?.() ?? [];
            for (const effect of [...effects]) {
                if (isBlurEffect(effect))
                    widget.remove_effect(effect);
            }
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
        this._idleHint = null;
        this._escHint = null;
        this._widgetRow = null;
        this._originalLayout = null;
        this._originalStackLayout = null;
        this._authStyler = new AuthStyler();
        this._isPasswordVisible = false;
        this._focusedOnce = false;
        this._swipeActive = false;
    }

    getDialog() {
        return this._dialog;
    }

    getSettings() {
        return this._settings;
    }

    isPasswordVisible() {
        return this._isPasswordVisible;
    }

    isSwipeActive() {
        return this._swipeActive;
    }

    enable() {
        this._settings.connectObject('changed', () => this.refresh(), this);
        this.attachExistingDialog();
    }

    disable() {
        try {
            this._settings.disconnectObject(this);
        } catch {
            // Settings object may already be gone.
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

        try {
            dialog.disconnectObject(this);
        } catch {
            // Dialog may already be destroyed; never disconnect stale IDs.
        }

        try {
            clearLockScreenWallpaper(dialog);
        } catch {
            // Ignore destroyed actors.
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

            try {
                if (dialog._stack && state.originalStackLayout)
                    dialog._stack.layout_manager = state.originalStackLayout;
            } catch (e) {
                logError(e, 'macOS Lock Screen: failed to restore the unlock dialog stack layout');
            }

            try {
                if (dialog._promptBox)
                    dialog._promptBox.clip_to_allocation = false;
            } catch {
                // Ignore destroyed actors.
            }

            for (const actor of [state.clock, state.widgetRow, state.userBlock, state.idleHint, state.escHint]) {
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

        if (this._dialog === dialog)
            this._clearDialogRefs();
    }

    refresh() {
        if (!this._dialog?._macosLockScreen)
            return;

        this._clock?.applySettings();
        this._userBlock?.syncSettings();
        this._widgetRow?.syncSettings();
        this._applyPromptChrome(this._dialog, this._dialog._adjustment?.value ?? 0);
        applyLockScreenWallpaper(this._dialog, this._settings);
    }

    onAuthPromptReady(dialog) {
        if (!dialog?._macosLockScreen)
            return;

        if (dialog._authPrompt) {
            this._authStyler.apply(dialog._authPrompt);
            if (dialog._promptBox)
                dialog._promptBox.clip_to_allocation = true;
        }
    }

    onPromptShown(dialog) {
        if (!dialog?._macosLockScreen)
            return;

        this.onAuthPromptReady(dialog);
        if (!this._swipeActive)
            this._replacePromptEase(dialog, true);
        this._enterPasswordState(dialog);
    }

    onClockShown(dialog) {
        if (!dialog?._macosLockScreen)
            return;

        // Keep password state until the fade finishes so hide frames cannot
        // re-enter the prompt or grab focus again. Leave swipe settles alone.
        if (!this._swipeActive)
            this._replacePromptEase(dialog, false);
    }

    onTransition(dialog, progress) {
        if (!dialog?._macosLockScreen)
            return;

        this._applyPromptChrome(dialog, progress);

        if (progress <= 0) {
            this._leavePasswordState();
            return;
        }

        // Swipe-to-unlock never goes through _showPrompt(); focus once the
        // prompt page is fully active. Hide frames keep _activePage on clock.
        if (progress >= 0.999 && dialog._activePage === dialog._promptBox)
            this._enterPasswordState(dialog);
    }

    onSwipeBegin(monitor) {
        if (monitor !== Main.layoutManager.primaryIndex)
            return;
        this._swipeActive = true;
    }

    onSwipeEnd(dialog, endProgress) {
        this._swipeActive = false;
        if (!dialog?._macosLockScreen)
            return;

        if (endProgress)
            this._enterPasswordState(dialog);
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
        applyLockScreenWallpaper(dialog, this._settings);

        dialog.add_style_class_name(DIALOG_CLASS);

        if (dialog._clock) {
            dialog._clock.hide();
            dialog._clock.opacity = 0;
        }

        const clock = new MacOSLockClock(this._settings);
        const userBlock = new MacOSUserBlock(this._settings, () => {
            if (this._isPasswordVisible)
                return;
            try {
                dialog._showPrompt();
            } catch (e) {
                logError(e, 'macOS Lock Screen: failed to open the password prompt');
            }
        });
        const idleHint = new St.Label({
            style_class: 'macos-lockscreen-idle-hint',
            text: IDLE_HINT,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
            reactive: false,
        });
        const escHint = new St.Label({
            style_class: 'macos-lockscreen-esc-hint',
            text: ESC_HINT,
            x_align: Clutter.ActorAlign.CENTER,
            opacity: 0,
            reactive: false,
        });
        const widgetRow = new MacOSWidgetRow(this._settings);

        mainBox.add_child(clock);
        mainBox.add_child(widgetRow);
        mainBox.add_child(userBlock);
        mainBox.add_child(idleHint);
        mainBox.add_child(escHint);

        const originalLayout = mainBox.layout_manager;
        const originalStackLayout = dialog._stack?.layout_manager ?? null;
        dialog._macosLockScreen = {
            mainBox,
            clock,
            userBlock,
            idleHint,
            escHint,
            widgetRow,
            originalLayout,
            originalStackLayout,
            pillBox: null,
        };
        mainBox.layout_manager = new MacOSUnlockLayout(
            dialog, clock, userBlock, idleHint, escHint, widgetRow);

        try {
            if (dialog._stack)
                dialog._stack.layout_manager = new MacOSStackLayout(dialog);
        } catch (e) {
            logError(e, 'macOS Lock Screen: unable to replace the unlock dialog stack layout');
        }
        if (dialog._promptBox)
            dialog._promptBox.clip_to_allocation = true;

        this._dialog = dialog;
        this._mainBox = mainBox;
        this._clock = clock;
        this._userBlock = userBlock;
        this._idleHint = idleHint;
        this._escHint = escHint;
        this._widgetRow = widgetRow;
        this._originalLayout = originalLayout;
        this._originalStackLayout = originalStackLayout;
        this._isPasswordVisible = false;
        this._focusedOnce = false;
        this._swipeActive = false;

        dialog.connectObject('destroy', () => this._onDialogDestroy(dialog), this);

        if (dialog._authPrompt)
            this.onAuthPromptReady(dialog);

        this._applyPromptChrome(dialog, dialog._adjustment?.value ?? 0);
        this._userBlock.setPromptVisible(false);
    }

    _onDialogDestroy(dialog) {
        // The dialog is already destroying: drop references without disconnecting.
        this._authStyler.reset();
        if (this._dialog === dialog)
            this._clearDialogRefs();
    }

    _clearDialogRefs() {
        this._dialog = null;
        this._mainBox = null;
        this._clock = null;
        this._userBlock = null;
        this._idleHint = null;
        this._escHint = null;
        this._widgetRow = null;
        this._originalLayout = null;
        this._originalStackLayout = null;
        this._isPasswordVisible = false;
        this._focusedOnce = false;
        this._swipeActive = false;
    }

    _enterPasswordState(dialog) {
        if (this._isPasswordVisible)
            return;

        this._isPasswordVisible = true;
        this._userBlock?.setPromptVisible(true);
        this._focusPasswordOnce(dialog);
    }

    _leavePasswordState() {
        if (!this._isPasswordVisible)
            return;

        this._isPasswordVisible = false;
        this._focusedOnce = false;
        this._userBlock?.setPromptVisible(false);
    }

    _applyPromptChrome(dialog, progress) {
        const clamped = Math.max(0, Math.min(1, progress));

        if (dialog._clock) {
            if (dialog._clock.visible)
                dialog._clock.hide();
            dialog._clock.opacity = 0;
        }

        if (dialog._promptBox) {
            dialog._promptBox.opacity = Math.round(255 * clamped);
            dialog._promptBox.translation_y = PROMPT_SLIDE_PX * (1 - clamped);
            dialog._promptBox.scale_x = 1;
            dialog._promptBox.scale_y = 1;
        }

        if (this._idleHint)
            this._idleHint.opacity = Math.round(255 * (1 - clamped));

        if (this._escHint)
            this._escHint.opacity = Math.round(255 * clamped);
    }

    _focusPasswordOnce(dialog) {
        if (this._focusedOnce)
            return;

        const entry = dialog._authPrompt?._entry;
        if (!entry)
            return;

        this._focusedOnce = true;

        try {
            const focus = global.stage.key_focus;
            if (focus === entry || entry.has_key_focus?.())
                return;
            entry.grab_key_focus();
        } catch (e) {
            this._focusedOnce = false;
            logError(e, 'macOS Lock Screen: failed to focus the password entry');
        }
    }

    _replacePromptEase(dialog, showPrompt) {
        if (!dialog?._adjustment)
            return;

        const duration = useMotion() ? CROSSFADE_MS : 0;
        dialog._adjustment.remove_transition('value');

        if (showPrompt) {
            if (duration === 0) {
                dialog._adjustment.value = 1;
                return;
            }

            dialog._adjustment.ease(1, {
                duration,
                mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            });
            return;
        }

        const releasePrompt = () => {
            try {
                dialog._maybeDestroyAuthPrompt?.();
            } catch (e) {
                logError(e, 'macOS Lock Screen: failed to release the auth prompt');
            }
        };

        if (duration === 0) {
            dialog._adjustment.value = 0;
            releasePrompt();
            return;
        }

        dialog._adjustment.ease(0, {
            duration,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
            onComplete: releasePrompt,
        });
    }
}
