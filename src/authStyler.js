/* macos-lockscreen@gunjan-ghangare
 * Restyle GNOME's AuthPrompt into a translucent macOS capsule password pill.
 * Unused AuthPrompt chrome is collapsed so the prompt is only as tall as the
 * pill. Focus is never grabbed here.
 */

import Clutter from 'gi://Clutter';
import St from 'gi://St';

import {PASSWORD_HINT, PILL_HEIGHT, PILL_WIDTH, SHAKE_STEP_MS} from './constants.js';

const SHAKE_OFFSETS = [-14, 12, -10, 8, -6, 4, -2, 0];

function useMotion() {
    try {
        const {reducedMotion} = St.Settings.get();
        return reducedMotion !== St.ReducedMotion.REDUCE;
    } catch {
        return true;
    }
}

function collapseActor(actor, height = 0) {
    if (!actor)
        return;

    actor.y_expand = false;
    actor.x_expand = false;
    if (actor.visible)
        actor.hide();
    actor.opacity = 0;
    if (actor.height !== height)
        actor.set_height(height);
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

        this._refreshChrome();
        this._ensureCapsIndicator();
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
                this._restoreChrome(this._prompt);
            } catch {
                // Prompt may already be destroyed.
            }
        }

        this._disconnectKeymap();
        this._destroyCapsIcon();
        this._prompt = null;
        this._styled = false;
    }

    _onPromptDestroy() {
        this._shaking = false;
        this._disconnectKeymap();
        this._capsIcon = null;
        this._prompt = null;
        this._styled = false;
    }

    _destroyCapsIcon() {
        if (!this._capsIcon)
            return;
        try {
            this._capsIcon.destroy();
        } catch {
            // Caps indicator may already be destroyed with the prompt.
        }
        this._capsIcon = null;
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

    _needsExpandedAuthUi() {
        const prompt = this._prompt;
        return Boolean(
            prompt?._authList?.visible ||
            prompt?._authButton?.visible ||
            prompt?._webLoginDialog?.visible
        );
    }

    _refreshChrome() {
        if (!this._prompt)
            return;

        if (this._needsExpandedAuthUi()) {
            this._styleEntry();
            return;
        }

        this._collapseChrome();
        this._styleEntry();
    }

    _collapseChrome() {
        const prompt = this._prompt;

        prompt.y_expand = false;
        prompt.x_expand = false;
        prompt.clip_to_allocation = true;
        if (prompt.height !== PILL_HEIGHT)
            prompt.set_height(PILL_HEIGHT);
        if (prompt.width !== PILL_WIDTH)
            prompt.set_width(PILL_WIDTH);

        collapseActor(prompt._userWell);
        if (prompt._userWell)
            prompt._userWell.y_expand = false;

        const inputWell = prompt._inputWell;
        if (inputWell) {
            inputWell.y_expand = false;
            inputWell.spacing = 0;
            if (inputWell.height !== PILL_HEIGHT)
                inputWell.set_height(PILL_HEIGHT);

            for (const child of inputWell.get_children()) {
                if (child === prompt._mainBox)
                    continue;
                if (child === prompt._message && prompt._message?.text)
                    continue;
                collapseActor(child);
            }
        }

        const message = prompt._message;
        if (message) {
            message.y_expand = false;
            if (message.text) {
                message.opacity = 255;
                if (!message.visible)
                    message.show();
                message.set_height(-1);
            } else {
                collapseActor(message);
            }
        }

        const warning = prompt._capsLockWarningLabel;
        collapseActor(warning);

        collapseActor(prompt._timedLoginIndicator);
        collapseActor(prompt._authList);
        collapseActor(prompt._authListTitle);
        collapseActor(prompt._authButton);
        collapseActor(prompt.cancelButton);

        const mainBox = prompt._mainBox;
        if (mainBox) {
            mainBox.y_expand = false;
            mainBox.spacing = 0;
            if (mainBox.height !== PILL_HEIGHT)
                mainBox.set_height(PILL_HEIGHT);
            if (!mainBox.visible)
                mainBox.show();

            for (const child of mainBox.get_children()) {
                if (child === prompt._entryArea)
                    continue;
                if (child === prompt.cancelButton ||
                    child === prompt._authListTitle ||
                    child === prompt._authButton) {
                    collapseActor(child);
                    continue;
                }
                // Hide the cancel-button width spacer.
                if (!(child instanceof St.Widget) || child.get_n_children?.() === 0)
                    collapseActor(child);
            }
        }

        const entryArea = prompt._entryArea;
        if (entryArea) {
            entryArea.y_expand = false;
            entryArea.x_expand = false;
            entryArea.clip_to_allocation = true;
            if (entryArea.width !== PILL_WIDTH)
                entryArea.set_width(PILL_WIDTH);
            if (entryArea.height !== PILL_HEIGHT)
                entryArea.set_height(PILL_HEIGHT);
        }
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
            if (entryArea.width !== PILL_WIDTH)
                entryArea.set_width(PILL_WIDTH);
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

    _restoreChrome(prompt) {
        prompt.remove_style_class_name('macos-lockscreen-auth');
        prompt.clip_to_allocation = false;
        prompt.set_height(-1);
        prompt.set_width(-1);

        if (prompt._userWell) {
            prompt._userWell.set_height(-1);
            prompt._userWell.show();
            prompt._userWell.opacity = 255;
            prompt._userWell.y_expand = true;
        }

        prompt._inputWell?.set_height(-1);
        prompt._mainBox?.set_height(-1);
        prompt._entryArea?.set_height(-1);
        prompt._entryArea?.set_width(-1);
        prompt.cancelButton?.set_height(-1);
        prompt.cancelButton?.show();
        prompt.cancelButton && (prompt.cancelButton.opacity = 255);
        prompt._capsLockWarningLabel?.set_height(-1);
        prompt._capsLockWarningLabel?.show();
        prompt._message?.set_height(-1);
        prompt._message?.show();
        prompt._mainBox?.show();
    }

    _pillActor() {
        return this._prompt?._entryArea ?? this._prompt?._mainBox ?? this._prompt;
    }
}
