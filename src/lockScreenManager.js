/* macos-lockscreen@gunjan-ghangare
 * Decorates GNOME Shell 51 UnlockDialog instances and restores them on disable.
 * Prompt show/hide is a guarded state machine: focus is taken once, layout
 * stays fixed, and only opacity / translation_y animate.
 */

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {AdaptiveThemeController} from './adaptiveThemeController.js';
import {AuthStyler} from './authStyler.js';
import {MacOSLockClock} from './clockWidget.js';
import {
    CROSSFADE_MS,
    DIALOG_CLASS,
    ESC_HINT,
    IDLE_HINT,
    PROMPT_SLIDE_PX,
    SETTINGS_KEYS,
} from './constants.js';
import {
    notificationsRevealedOnLock,
    notificationsVisibleOnLock,
    shouldHandleCtrlN,
    toggleNotificationsRevealed,
} from './notificationSettings.js';
import {MacOSStackLayout, MacOSUnlockLayout} from './unlockLayout.js';
import {MacOSUserBlock} from './userBlock.js';
import {MacOSLockWidgets} from './widgetRow.js';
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
        this._widgets = null;
        this._originalLayout = null;
        this._originalStackLayout = null;
        this._authStyler = new AuthStyler();
        this._panelStyler = null;
        this._theme = new AdaptiveThemeController(settings, () => {
            this._panelStyler?.setInk(this._theme.getPanelInk());
        });
        this._mediaClickUntil = 0;
        this._isPasswordVisible = false;
        this._focusedOnce = false;
        this._swipeActive = false;
        this._notificationsRevealed = notificationsRevealedOnLock();
        this._lastCtrlNTime = 0;
        this._ctrlNHandled = false;
        this._applyingNotificationVisibility = false;
        this._ctrlNIdleId = 0;
        this._disabled = false;
        this._cancellable = new Gio.Cancellable();
    }

    getDialog() {
        return this._dialog;
    }

    getSettings() {
        return this._settings;
    }

    getCancellable() {
        return this._cancellable;
    }

    setPanelStyler(panelStyler) {
        this._panelStyler = panelStyler ?? null;
    }

    isPasswordVisible() {
        return this._isPasswordVisible;
    }

    isSwipeActive() {
        return this._swipeActive;
    }

    enable() {
        this._disabled = false;
        this._settings.connectObject('changed', () => this.refresh(), this);
        this._theme.enable();
        this.attachExistingDialog();
    }

    disable() {
        this._disabled = true;
        this._clearCtrlNIdle();
        try {
            this._cancellable?.cancel();
        } catch {
            // Ignore cancellation races.
        }

        try {
            this._settings.disconnectObject(this);
        } catch {
            // Settings object may already be gone.
        }

        this.undecorateDialog(this._dialog ?? Main.screenShield?._dialog ?? null);
        this._theme?.disable();
        this._theme = null;
        this._panelStyler = null;
        this._authStyler.reset();
        this._cancellable = null;
        this._settings = null;
        this._dialog = null;
    }

    noteMediaPointer() {
        this._mediaClickUntil = GLib.get_monotonic_time() + 450_000;
    }

    shouldSuppressUnlockClick() {
        return GLib.get_monotonic_time() <= this._mediaClickUntil;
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

        this._teardownNotificationControls(dialog);
        this._restoreGnomeNotifications(dialog);

        try {
            clearLockScreenWallpaper(dialog);
        } catch {
            // Ignore destroyed actors.
        }

        this._theme?.detach();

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

            for (const actor of [state.clock, state.userBlock, state.idleHint, state.escHint, ...(state.widgets?.actors ?? [])]) {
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
        this._widgets?.syncSettings();
        this._applyPromptChrome(this._dialog, this._dialog._adjustment?.value ?? 0);
        applyLockScreenWallpaper(this._dialog, this._settings, this._cancellable);
        this._applyNotificationVisibility(this._dialog);
        this._theme?.refresh();
        try {
            this._mainBox?.queue_relayout?.();
            this._dialog.queue_relayout?.();
        } catch {
            // Ignore destroyed actors.
        }
    }

    onAuthPromptReady(dialog) {
        if (!dialog?._macosLockScreen)
            return;

        if (dialog._authPrompt) {
            this._authStyler.apply(dialog._authPrompt);
            if (dialog._promptBox)
                dialog._promptBox.clip_to_allocation = true;
            this._theme?.scheduleApply();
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
        applyLockScreenWallpaper(dialog, this._settings, this._cancellable);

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
        let widgets = null;
        try {
            widgets = new MacOSLockWidgets(this._settings);
            widgets?.setMediaPointerHandler(() => this.noteMediaPointer());
        } catch (e) {
            logError(e, 'macOS Lock Screen: failed to create the lock screen widgets');
            try {
                widgets?.destroy();
            } catch {
                // Ignore a partially constructed widget set.
            }
            widgets = null;
        }

        mainBox.add_child(clock);
        for (const actor of widgets?.actors ?? [])
            mainBox.add_child(actor);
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
            widgets,
            originalLayout,
            originalStackLayout,
            pillBox: null,
        };
        this._theme.attach(dialog, {
            clock,
            userBlock,
            idleHint,
            escHint,
            weather: widgets?.weather,
            system: widgets?.system,
            nowPlaying: widgets?.nowPlaying,
        });
        mainBox.layout_manager = new MacOSUnlockLayout(
            dialog, clock, userBlock, idleHint, escHint, widgets, this._settings,
            () => this._theme?.apply());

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
        this._widgets = widgets;
        this._widgets?.setActive(Boolean(dialog.visible));
        this._originalLayout = originalLayout;
        this._originalStackLayout = originalStackLayout;
        this._isPasswordVisible = false;
        this._focusedOnce = false;
        this._swipeActive = false;
        this._notificationsRevealed = notificationsRevealedOnLock();
        this._lastCtrlNTime = 0;

        dialog.connectObject('destroy', () => this._onDialogDestroy(dialog), this);
        dialog.connectObject('notify::visible', () => this._onDialogVisibleChanged(dialog), this);
        this._setupNotificationControls(dialog);
        this._resetNotificationsForLock(dialog);

        if (dialog._authPrompt)
            this.onAuthPromptReady(dialog);

        this._applyPromptChrome(dialog, dialog._adjustment?.value ?? 0);
        this._userBlock.setPromptVisible(false);
        this._theme.apply();
    }

    _onDialogDestroy(dialog) {
        // The dialog is already destroying: drop references without disconnecting.
        this._authStyler.reset();
        this._theme?.detach();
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
        this._widgets = null;
        this._originalLayout = null;
        this._originalStackLayout = null;
        this._isPasswordVisible = false;
        this._focusedOnce = false;
        this._swipeActive = false;
        this._notificationsRevealed = notificationsRevealedOnLock();
        this._lastCtrlNTime = 0;
        this._ctrlNHandled = false;
        this._applyingNotificationVisibility = false;
    }

    handleLockScreenKey(dialog, controller = null) {
        if (!dialog?._macosLockScreen)
            return false;

        const key = this._readControllerKey(controller) ?? this._readDialogKey(dialog);
        if (!key)
            return false;

        return this._handleCtrlN(dialog, key);
    }

    _onDialogVisibleChanged(dialog) {
        if (!dialog?._macosLockScreen)
            return;

        if (dialog.visible) {
            this._resetNotificationsForLock(dialog);
            this._widgets?.setActive(true);
        } else {
            this._widgets?.setActive(false);
            this._restoreGnomeNotifications(dialog);
        }
    }

    _hideNotificationsUntilToggle() {
        try {
            return this._settings.get_boolean(SETTINGS_KEYS.hideNotificationsUntilToggle);
        } catch {
            return true;
        }
    }

    _setupNotificationControls(dialog) {
        const state = dialog._macosLockScreen;
        if (!state)
            return;

        try {
            const controller = new Clutter.KeyController();
            if (Clutter.PropagationPhase?.CAPTURE !== undefined)
                controller.set_propagation_phase(Clutter.PropagationPhase.CAPTURE);
            controller.connect('key-press', () => {
                if (this.handleLockScreenKey(dialog, controller))
                    return Clutter.EVENT_STOP;
                return Clutter.EVENT_PROPAGATE;
            });
            dialog.add_action(controller);
            state.keyController = controller;
        } catch (e) {
            logError(e, 'macOS Lock Screen: failed to add the Ctrl+N key controller');
        }

        try {
            dialog.connectObject('captured-event', (_actor, event) => {
                return this._onCapturedEvent(dialog, event);
            }, this);
        } catch (e) {
            logError(e, 'macOS Lock Screen: failed to capture lock screen key events');
        }

        this._patchNotificationsBox(dialog);
    }

    _teardownNotificationControls(dialog) {
        const state = dialog?._macosLockScreen;
        const box = dialog?._notificationsBox;

        try {
            if (state?.keyController) {
                dialog.remove_action(state.keyController);
                state.keyController = null;
            }
        } catch {
            // Dialog may already be destroyed.
        }

        try {
            box?.disconnectObject(this);
        } catch {
            // Ignore destroyed actors.
        }

        if (box?._macosOriginalUpdateVisibility) {
            try {
                box._updateVisibility = box._macosOriginalUpdateVisibility;
            } catch {
                // Ignore destroyed actors.
            }
            delete box._macosOriginalUpdateVisibility;
            delete box._macosNotificationsPatched;
        }
    }

    _patchNotificationsBox(dialog) {
        const box = dialog?._notificationsBox;
        if (!box || box._macosNotificationsPatched)
            return;

        try {
            const original = box._updateVisibility.bind(box);
            box._macosOriginalUpdateVisibility = original;
            box._macosNotificationsPatched = true;
            box._updateVisibility = () => {
                original();
                this._applyNotificationVisibility(dialog);
            };
        } catch (e) {
            logError(e, 'macOS Lock Screen: failed to watch lock screen notifications');
        }

        try {
            box.connectObject('notify::visible', () => {
                if (!this._applyingNotificationVisibility)
                    this._applyNotificationVisibility(dialog);
            }, this);
        } catch {
            // Visibility watching is a backup for _updateVisibility.
        }
    }

    _resetNotificationsForLock(dialog) {
        this._notificationsRevealed = notificationsRevealedOnLock();
        this._applyNotificationVisibility(dialog);
    }

    _restoreGnomeNotifications(dialog) {
        const box = dialog?._notificationsBox;
        if (!box)
            return;

        this._applyingNotificationVisibility = true;
        try {
            const update = box._macosOriginalUpdateVisibility;
            if (typeof update === 'function')
                update();
            else
                box._updateVisibility?.();
        } catch {
            try {
                box.show();
            } catch {
                // Ignore destroyed actors.
            }
        } finally {
            this._applyingNotificationVisibility = false;
        }
    }

    _applyNotificationVisibility(dialog) {
        const box = dialog?._notificationsBox;
        if (!box || this._applyingNotificationVisibility)
            return;

        const hideUntilToggle = this._hideNotificationsUntilToggle();
        this._applyingNotificationVisibility = true;
        try {
            if (!hideUntilToggle) {
                const update = box._macosOriginalUpdateVisibility;
                if (typeof update === 'function')
                    update();
                else
                    box._updateVisibility?.();
                return;
            }

            const visible = notificationsVisibleOnLock({
                hideUntilToggle: true,
                revealed: this._notificationsRevealed,
            });
            if (visible) {
                const update = box._macosOriginalUpdateVisibility;
                if (typeof update === 'function')
                    update();
                else
                    box._updateVisibility?.();
            } else {
                box.hide();
            }
        } catch (e) {
            logError(e, 'macOS Lock Screen: failed to apply lock screen notification visibility');
        } finally {
            this._applyingNotificationVisibility = false;
        }

        try {
            dialog.queue_relayout?.();
        } catch {
            // Ignore destroyed actors.
        }
    }

    _onCapturedEvent(dialog, event) {
        try {
            if (event.type() !== Clutter.EventType.KEY_PRESS)
                return Clutter.EVENT_PROPAGATE;
        } catch {
            return Clutter.EVENT_PROPAGATE;
        }

        const key = this._readEventKey(event);
        if (this._handleCtrlN(dialog, key))
            return Clutter.EVENT_STOP;
        return Clutter.EVENT_PROPAGATE;
    }

    _handleCtrlN(dialog, key) {
        if (!dialog?._macosLockScreen || !key)
            return false;

        if (!shouldHandleCtrlN({
            hideUntilToggle: this._hideNotificationsUntilToggle(),
            keySymbol: key.keySymbol,
            ctrl: key.ctrl,
            alt: key.alt,
            superKey: key.superKey,
        }))
            return false;

        if (this._ctrlNHandled || (key.time && key.time === this._lastCtrlNTime))
            return true;

        this._ctrlNHandled = true;
        this._lastCtrlNTime = key.time || this._lastCtrlNTime;
        this._notificationsRevealed = toggleNotificationsRevealed(this._notificationsRevealed);
        this._applyNotificationVisibility(dialog);

        this._clearCtrlNIdle();
        this._ctrlNIdleId = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            this._ctrlNIdleId = 0;
            if (!this._disabled)
                this._ctrlNHandled = false;
            return GLib.SOURCE_REMOVE;
        });
        return true;
    }

    _clearCtrlNIdle() {
        if (!this._ctrlNIdleId)
            return;
        try {
            GLib.Source.remove(this._ctrlNIdleId);
        } catch {
            // Idle may already have run.
        }
        this._ctrlNIdleId = 0;
        this._ctrlNHandled = false;
    }

    _readDialogKey(dialog) {
        return this._readControllerKey(dialog?._macosLockScreen?.keyController) ??
            this._readControllerKey(dialog?._keyController);
    }

    _readControllerKey(controller) {
        if (!controller)
            return null;

        try {
            const result = controller.get_key();
            const keySymbol = Array.isArray(result) ? result[1] : 0;
            const event = controller.get_current_event?.() ?? null;
            const state = event?.get_state?.() ?? controller.get_state?.() ?? 0;
            return this._keyFromSymbolAndState(keySymbol, state, event?.get_time?.() ?? 0);
        } catch {
            return null;
        }
    }

    _readEventKey(event) {
        try {
            return this._keyFromSymbolAndState(
                event.get_key_symbol(),
                event.get_state(),
                event.get_time?.() ?? 0
            );
        } catch {
            return null;
        }
    }

    _keyFromSymbolAndState(keySymbol, state, time) {
        const mask = Clutter.ModifierType ?? {};
        return {
            keySymbol,
            ctrl: Boolean(state & (mask.CONTROL_MASK ?? 0)),
            alt: Boolean(state & (mask.MOD1_MASK ?? 0)),
            superKey: Boolean(state & ((mask.SUPER_MASK ?? 0) | (mask.MOD4_MASK ?? 0))),
            time,
        };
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
