/* macos-lockscreen@gunjan-ghangare
 * Lower-center user avatar, logged-in badge, and display name.
 */

import AccountsService from 'gi://AccountsService';
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';

import {fileExists, isIoCancelled} from './asyncIo.js';
import {
    AVATAR_SIZE,
    BADGE_SIZE,
    SETTINGS_KEYS,
} from './constants.js';
import {inkColorCss} from './adaptiveTheme.js';

function initialsFromName(name) {
    const parts = (name ?? '').trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0)
        return '?';
    if (parts.length === 1)
        return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function iconFilePath(iconFile) {
    if (!iconFile)
        return '';
    if (iconFile.startsWith('file:')) {
        try {
            return Gio.File.new_for_uri(iconFile).get_path() ?? '';
        } catch {
            return '';
        }
    }
    return iconFile;
}

export const MacOSUserBlock = GObject.registerClass(
class MacOSUserBlock extends St.BoxLayout {
    _init(settings, onActivate) {
        super._init({
            style_class: 'macos-lockscreen-user-block',
            orientation: Clutter.Orientation.VERTICAL,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.END,
            reactive: true,
            can_focus: true,
            track_hover: false,
        });

        this._settings = settings;
        this._onActivate = onActivate;
        this._promptVisible = false;
        this._theme = null;
        this._destroyed = false;
        this._syncSerial = 0;
        this._cancellable = new Gio.Cancellable();

        this._userManager = AccountsService.UserManager.get_default();
        this._user = this._userManager.get_user(GLib.get_user_name());

        this._avatarBin = new St.Widget({
            style_class: 'macos-lockscreen-avatar-bin',
            layout_manager: new Clutter.BinLayout(),
            x_align: Clutter.ActorAlign.CENTER,
            width: AVATAR_SIZE,
            height: AVATAR_SIZE,
        });
        this.add_child(this._avatarBin);

        this._avatar = new St.Bin({
            style_class: 'macos-lockscreen-avatar',
            width: AVATAR_SIZE,
            height: AVATAR_SIZE,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._avatarBin.add_child(this._avatar);

        this._monogram = new St.Label({
            style_class: 'macos-lockscreen-monogram',
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
        });

        this._badge = new St.Bin({
            style_class: 'macos-lockscreen-badge',
            width: BADGE_SIZE,
            height: BADGE_SIZE,
            x_align: Clutter.ActorAlign.END,
            y_align: Clutter.ActorAlign.END,
            child: new St.Label({
                style_class: 'macos-lockscreen-badge-check',
                text: '✓',
                x_align: Clutter.ActorAlign.CENTER,
                y_align: Clutter.ActorAlign.CENTER,
            }),
        });
        this._avatarBin.add_child(this._badge);

        this._nameLabel = new St.Label({
            style_class: 'macos-lockscreen-username',
            x_align: Clutter.ActorAlign.CENTER,
        });
        this.add_child(this._nameLabel);

        const clickGesture = new Clutter.ClickGesture();
        clickGesture.connectObject('recognize', () => this._activate(), this);
        this.add_action(clickGesture);

        const keyController = new Clutter.KeyController();
        keyController.connectObject('key-press', () => this._onKeyPress(keyController), this);
        this.add_action(keyController);

        this._user.connectObject(
            'notify::is-loaded', () => this._syncUser(),
            'changed', () => this._syncUser(),
            this
        );
        this._settings.connectObject(
            `changed::${SETTINGS_KEYS.showLoggedInBadge}`,
            () => this._syncBadge(),
            this
        );

        this.connectObject('destroy', () => this._onDestroy(), this);

        this._syncUser();
        this._syncBadge();
        this._syncAvatarSize();
    }

    setPromptVisible(visible) {
        if (this._promptVisible === visible)
            return;

        this._promptVisible = visible;
        this.reactive = !visible;
        this.can_focus = !visible;
    }

    syncSettings() {
        this._syncBadge();
        this._syncUser();
    }

    applyContrast(theme) {
        this._theme = theme ?? null;
        const nameColor = theme ? inkColorCss(theme, 'primary') : '#ffffff';
        const shadow = theme?.ink === 'dark'
            ? '0 1px 2px rgba(255, 255, 255, 0.35)'
            : '0 1px 2px rgba(0, 0, 0, 0.55)';
        this._nameLabel.style = `color: ${nameColor}; text-shadow: ${shadow};`;
        this._monogram.style = `color: ${theme?.ink === 'dark' ? '#1c1c1e' : '#ffffff'};`;
    }

    _activate() {
        if (this._promptVisible)
            return;
        this._onActivate?.();
    }

    _onKeyPress(keyController) {
        if (this._promptVisible)
            return Clutter.EVENT_PROPAGATE;

        const [, symbol] = keyController.get_key();
        if (symbol === Clutter.KEY_Return ||
            symbol === Clutter.KEY_KP_Enter ||
            symbol === Clutter.KEY_space) {
            this._activate();
            return Clutter.EVENT_STOP;
        }
        return Clutter.EVENT_PROPAGATE;
    }

    _syncAvatarSize() {
        // Actor sizes are logical pixels. Multiplying by the UI scale factor
        // made the avatar grow after the first frame on fractional scaling.
        this._avatarBin.set_size(AVATAR_SIZE, AVATAR_SIZE);
        this._avatar.set_size(AVATAR_SIZE, AVATAR_SIZE);
        this._badge.set_size(BADGE_SIZE, BADGE_SIZE);
    }

    _syncUser() {
        this._syncUserAsync().catch(e => {
            if (!this._destroyed && !isIoCancelled(e))
                logError(e, 'macOS Lock Screen: failed to refresh the lock screen avatar');
        });
    }

    async _syncUserAsync() {
        if (this._destroyed || !this._user)
            return;

        const serial = ++this._syncSerial;
        const realName = this._user.is_loaded
            ? (this._user.get_real_name() || this._user.get_user_name())
            : GLib.get_real_name() || GLib.get_user_name();
        const userName = this._user.is_loaded
            ? this._user.get_user_name()
            : GLib.get_user_name();

        this._nameLabel.text = realName || userName || '';

        const iconFile = this._user.is_loaded ? this._user.get_icon_file() : null;
        const iconPath = iconFilePath(iconFile);
        const hasIcon = Boolean(iconPath) && await fileExists(iconPath, this._cancellable);
        if (this._destroyed || serial !== this._syncSerial)
            return;

        if (hasIcon) {
            this._avatar.style = `background-image: url("${iconFile}"); background-size: cover;`;
            this._avatar.child = null;
            this._avatar.remove_style_class_name('macos-lockscreen-avatar-fallback');
        } else {
            this._avatar.style = null;
            this._avatar.add_style_class_name('macos-lockscreen-avatar-fallback');
            this._monogram.text = initialsFromName(realName || userName);
            this._avatar.child = this._monogram;
        }
    }

    _syncBadge() {
        this._badge.visible = this._settings.get_boolean(SETTINGS_KEYS.showLoggedInBadge);
    }

    _onDestroy() {
        this._destroyed = true;
        this._syncSerial += 1;
        try {
            this._cancellable?.cancel();
        } catch {
            // Ignore cancellation races.
        }
        this._cancellable = null;
        this._settings = null;
        this._user = null;
        this._onActivate = null;
    }
});
