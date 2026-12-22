/* macos-lockscreen@gunjan-ghangare
 * Restyle GNOME's AuthPrompt into a translucent macOS capsule password pill.
 * Focus is never grabbed here: the lock screen manager focuses the entry once
 * per idle → password transition.
 */

import Clutter from 'gi://Clutter';
import St from 'gi://St';

import {PASSWORD_HINT, SHAKE_STEP_MS} from './constants.js';

const SHAKE_OFFSETS = [-14, 12, -10, 8, -6, 4, -2, 0];

function useMotion() {
    try {
        const {reducedMotion} = St.Settings.get();
        return reducedMotion !== St.ReducedMotion.REDUCE;
    } catch {
        return true;
    }
}

export class AuthStyler {
    constructor() {
        this._prompt = null;
        this._capsIcon = null;
        this._keymap = null;
        this._shaking = false;
        this._styled = false;
    }

    apply(authPrompt) {
        if (!authPrompt)
            return;

        if (this._prompt === authPrompt) {
            this._refreshChrome();
            return;
        }

        this.reset();
        this._prompt = authPrompt;
        this._styled = false;
        authPrompt.add_style_class_name('macos-lockscreen-auth');

        this._hideIdentity();
        this._styleEntry();
        this._ensureCapsIndicator();
        this._refreshChrome();
        this._styled = true;

        authPrompt.connectObject(
            'prompted', () => this._refreshChrome(),
            'notify::verification-status', () => this._refreshChrome(),
            'destroy', () => this._onPromptDestroy(),
            this
        );
    }

    shake() {
        const target = this._pillActor();
        if (!target || this._shaking)
            return;

        target.remove_all_transitions();
        target.translation_x = 0;

        if (!useMotion())
            return;

        this._shaking = true;
        let index = 0;
        const step = () => {
            if (!this._prompt || index >= SHAKE_OFFSETS.length) {
                if (target)
                    target.translation_x = 0;
                this._shaking = false;
                return;
            }

            target.ease({
                translation_x: SHAKE_OFFSETS[index],
                duration: SHAKE_STEP_MS,
                mode: Clutter.AnimationMode.EASE_IN_OUT_QUAD,
                onComplete: () => {
                    index += 1;
                    step();
                },
            });
        };
        step();
    }

    reset() {
        this._shaking = false;

        if (this._prompt) {
            try {
                this._prompt.disconnectObject(this);
            } catch {
                // Prompt may already be destroyed; never disconnect stale IDs.
            }

            try {
                this._prompt.remove_style_class_name('macos-lockscreen-auth');
                if (this._prompt._userWell) {
                    this._prompt._userWell.set_height(-1);
                    this._prompt._userWell.show();
                    this._prompt._userWell.opacity = 255;
                }
                this._prompt.cancelButton?.show();
                this._prompt._capsLockWarningLabel?.show();
                this._prompt._message?.show();
            } catch {
                // Prompt may already be destroyed.
            }
        }

        this._disconnectKeymap();
        this._prompt = null;
        this._capsIcon = null;
        this._styled = false;
    }

    _onPromptDestroy() {
        // The prompt is already destroying: drop references without disconnecting.
        this._shaking = false;
        this._disconnectKeymap();
        this._prompt = null;
        this._capsIcon = null;
        this._styled = false;
    }

    _disconnectKeymap() {
        if (!this._keymap)
            return;

        try {
            this._keymap.disconnectObject(this);
        } catch {
            // Keymap handlers are cleared with the prompt.
        }
        this._keymap = null;
    }

    _hideIdentity() {
        const userWell = this._prompt._userWell;
        if (userWell) {
            if (userWell.visible)
                userWell.hide();
            userWell.opacity = 0;
            if (userWell.height !== 0)
                userWell.set_height(0);
        }

        const message = this._prompt._message;
        if (message) {
            if (message.text) {
                if (!message.visible)
                    message.show();
            } else if (message.visible) {
                message.hide();
            }
        }

        const warning = this._prompt._capsLockWarningLabel;
        if (warning?.visible)
            warning.hide();
    }

    _styleEntry() {
        const entry = this._prompt._passwordEntry ?? this._prompt._entry;
        if (!entry)
            return;

        if (!entry.has_style_class_name('macos-lockscreen-password-entry'))
            entry.add_style_class_name('macos-lockscreen-password-entry');
        const hint = (entry.hint_text ?? '').replace(/[:：]\s*$/, '').trim();
        if ((!hint || hint === 'Password') && entry.hint_text !== PASSWORD_HINT)
            entry.hint_text = PASSWORD_HINT;

        try {
            if ('show_peek_icon' in entry)
                entry.show_peek_icon = false;
        } catch {
            // Older PasswordEntry builds may not expose the peek icon.
        }

        const entryArea = this._prompt._entryArea;
        if (entryArea) {
            if (!entryArea.has_style_class_name('macos-lockscreen-password-pill'))
                entryArea.add_style_class_name('macos-lockscreen-password-pill');
            if (entryArea.width !== 220)
                entryArea.set_width(220);
        }

        const nextButton = this._prompt._nextButton;
        if (nextButton && !nextButton.has_style_class_name('macos-lockscreen-submit'))
            nextButton.add_style_class_name('macos-lockscreen-submit');
    }

    _ensureCapsIndicator() {
        const entryArea = this._prompt._entryArea;
        if (!entryArea)
            return;

        if (!this._capsIcon) {
            this._capsIcon = new St.Label({
                style_class: 'macos-lockscreen-caps-icon',
                text: '⇪',
                x_align: Clutter.ActorAlign.END,
                y_align: Clutter.ActorAlign.CENTER,
                visible: false,
            });
        }

        if (this._capsIcon.get_parent() !== entryArea)
            entryArea.add_child(this._capsIcon);

        if (!this._keymap) {
            try {
                const backend = this._prompt.get_context().get_backend();
                const seat = backend.get_default_seat();
                this._keymap = seat.get_keymap();
                this._keymap.connectObject('state-changed', () => this._syncCaps(), this);
            } catch (e) {
                logError(e, 'macOS Lock Screen: unable to watch Caps Lock state');
            }
        }

        this._syncCaps();
    }

    _syncCaps() {
        if (!this._capsIcon)
            return;

        let capsOn = false;
        try {
            capsOn = Boolean(this._keymap?.get_caps_lock_state());
        } catch {
            capsOn = false;
        }

        if (this._capsIcon.visible !== capsOn)
            this._capsIcon.visible = capsOn;
    }

    _refreshChrome() {
        if (!this._prompt)
            return;

        this._hideIdentity();
        this._styleEntry();

        const entry = this._prompt._entry;
        const hint = (entry?.hint_text ?? '').replace(/[:：]\s*$/, '').trim();
        if (entry && (!hint || hint === 'Password') && entry.hint_text !== PASSWORD_HINT)
            entry.hint_text = PASSWORD_HINT;

        const cancel = this._prompt.cancelButton;
        if (cancel && this._prompt.promptStep <= 1) {
            cancel.opacity = 0;
            cancel.reactive = false;
            if (cancel.visible)
                cancel.hide();
        }
    }

    _pillActor() {
        return this._prompt?._entryArea ?? this._prompt?._mainBox ?? this._prompt;
    }
}
