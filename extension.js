/* macos-lockscreen@gunjan-ghangare
 *
 * GNOME Shell 51 extension that restyles the in-session lock screen to match
 * a macOS Sonoma/Sequoia lock screen. Session modes include unlock-dialog so
 * the extension stays active while the screen is locked.
 */

import Clutter from 'gi://Clutter';
import {Extension, InjectionManager, gettext as _} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as AuthPromptModule from 'resource:///org/gnome/shell/gdm/authPrompt.js';
import * as ScreenShieldModule from 'resource:///org/gnome/shell/ui/screenShield.js';
import * as UnlockDialogModule from 'resource:///org/gnome/shell/ui/unlockDialog.js';

import {PASSWORD_HINT} from './src/constants.js';
import {LockScreenManager, stripLockScreenBlur} from './src/lockScreenManager.js';
import {PanelStyler} from './src/panelStyler.js';
import {applyLockScreenWallpaper} from './src/wallpaperRenderer.js';

export default class MacOSLockScreenExtension extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._injectionManager = new InjectionManager();
        this._manager = new LockScreenManager(this._settings);
        this._panelStyler = new PanelStyler(this._settings);

        this._patchUnlockDialog();
        this._patchScreenShield();
        this._patchAuthPrompt();

        this._manager.setPanelStyler(this._panelStyler);
        this._manager.enable();
        this._panelStyler.enable();
    }

    disable() {
        // unlock-dialog session mode: restore GNOME's lock screen, blur,
        // panel chrome, and every patched prototype before leaving.
        this._panelStyler?.disable();
        this._panelStyler = null;

        // Restore patched prototypes before rebuilding lock screen backgrounds
        // so GNOME's original blur path is available again.
        this._injectionManager?.clear();
        this._injectionManager = null;

        this._manager?.disable();
        this._manager = null;

        this._settings = null;
    }

    _patchUnlockDialog() {
        const manager = this._manager;
        const proto = UnlockDialogModule.UnlockDialog.prototype;

        this._injectionManager.overrideMethod(proto, '_init', originalMethod => {
            return function (...args) {
                originalMethod.apply(this, args);
                manager.decorateDialog(this);
            };
        });

        this._injectionManager.overrideMethod(proto, '_createBackground', originalMethod => {
            return function (monitorIndex) {
                originalMethod.call(this, monitorIndex);
                stripLockScreenBlur(this);
            };
        });

        this._injectionManager.overrideMethod(proto, '_updateBackgrounds', originalMethod => {
            return function (...args) {
                originalMethod.apply(this, args);
                stripLockScreenBlur(this);
                if (this._macosLockScreen)
                    applyLockScreenWallpaper(this, manager.getSettings(), manager.getCancellable());
            };
        });

        // Never re-apply GNOME's lock-screen blur radius on Intel GPUs.
        // Wallpaper overlays sit above the background widgets, so a scale
        // change only needs the blur stripped again.
        this._injectionManager.overrideMethod(proto, '_updateBackgroundEffects', _originalMethod => {
            return function () {
                stripLockScreenBlur(this);
            };
        });

        this._injectionManager.overrideMethod(proto, '_ensureAuthPrompt', originalMethod => {
            return function (...args) {
                originalMethod.apply(this, args);
                manager.onAuthPromptReady(this);
            };
        });

        this._injectionManager.overrideMethod(proto, '_onKeyPress', originalMethod => {
            return function (...args) {
                // Ctrl+N must toggle notifications without opening the prompt
                // or inserting a character into the password field.
                if (this._macosLockScreen && manager.handleLockScreenKey(this, this._keyController))
                    return Clutter.EVENT_STOP;

                return originalMethod.apply(this, args);
            };
        });

        this._injectionManager.overrideMethod(proto, '_showPrompt', originalMethod => {
            return function (...args) {
                // GNOME calls _ensureAuthPrompt() on every _showPrompt(), and
                // that resets AuthPrompt / re-grabs focus. Ignore repeats once
                // the prompt page is already active.
                if (this._macosLockScreen && this._activePage === this._promptBox)
                    return;

                // Now Playing controls claim the click so transport buttons
                // do not also open the password prompt.
                if (this._macosLockScreen && manager.shouldSuppressUnlockClick())
                    return;

                originalMethod.apply(this, args);
                manager.onPromptShown(this);
            };
        });

        this._injectionManager.overrideMethod(proto, '_showClock', originalMethod => {
            return function (...args) {
                const leavingPrompt = this._activePage === this._promptBox ||
                    manager.isPasswordVisible();
                originalMethod.apply(this, args);
                if (leavingPrompt)
                    manager.onClockShown(this);
            };
        });

        this._injectionManager.overrideMethod(proto, '_setTransitionProgress', originalMethod => {
            return function (progress) {
                originalMethod.call(this, progress);
                manager.onTransition(this, progress);
            };
        });

        // Keep GNOME's SwipeTracker in charge of swipe begin/update/end.
        // Only record that a swipe is active so tap/key eases do not cancel it.
        this._injectionManager.overrideMethod(proto, '_swipeBegin', originalMethod => {
            return function (tracker, monitor) {
                originalMethod.call(this, tracker, monitor);
                if (!this._macosLockScreen)
                    return;

                manager.onSwipeBegin(monitor);
                // GNOME confirms the swipe with _stack.height. After restyle
                // the stack is only the password pill, so restore a full-page
                // distance for touch/pan without changing snap behaviour.
                if (manager.isSwipeActive() && this._swipeTracker) {
                    const distance = Math.max(this.height || 0, global.screen_height || 0, 300);
                    this._swipeTracker.distance = distance;
                }
            };
        });

        this._injectionManager.overrideMethod(proto, '_swipeEnd', originalMethod => {
            return function (tracker, duration, endProgress) {
                originalMethod.call(this, tracker, duration, endProgress);
                manager.onSwipeEnd(this, endProgress);
            };
        });
    }

    _patchScreenShield() {
        const manager = this._manager;
        const proto = ScreenShieldModule.ScreenShield.prototype;

        this._injectionManager.overrideMethod(proto, '_ensureUnlockDialog', originalMethod => {
            return function (...args) {
                const result = originalMethod.apply(this, args);
                if (this._dialog)
                    manager.decorateDialog(this._dialog);
                return result;
            };
        });
    }

    _patchAuthPrompt() {
        const manager = this._manager;
        const proto = AuthPromptModule.AuthPrompt.prototype;

        this._injectionManager.overrideMethod(proto, '_onVerificationFailed', originalMethod => {
            return function (...args) {
                originalMethod.apply(this, args);
                manager.onAuthFailed(manager.getDialog());
            };
        });

        this._injectionManager.overrideMethod(proto, 'setQuestion', originalMethod => {
            return function (question) {
                originalMethod.call(this, question);
                const normalized = (question ?? '').replace(/[:：]\s*$/, '').trim();
                if (this._entry &&
                    (normalized === 'Password' || normalized === _('Password')) &&
                    this._entry.hint_text !== PASSWORD_HINT)
                    this._entry.hint_text = PASSWORD_HINT;
            };
        });
    }
}
