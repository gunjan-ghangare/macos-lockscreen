/* macos-lockscreen@gunjan-ghangare
 * Translucent Now Playing card backed by session MPRIS players.
 * Album art loads from file:// URLs or a cached http(s) download. The card
 * hides when no player is active so the lock screen stays uncluttered.
 */

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import St from 'gi://St';

import {SETTINGS_KEYS} from './constants.js';
import {createHttpSession, fetchBytes} from './httpClient.js';
import {
    FALLBACK_ART_ICON,
    artCacheFileName,
    classifyArtUrl,
    filePathFromArtUrl,
    isMprisBusName,
    nowPlayingLabels,
    parseMprisMetadata,
    pickActivePlayer,
    playbackIconName,
    shouldShowNowPlaying,
} from './mediaHelpers.js';

const PLAYER_IFACE = 'org.mpris.MediaPlayer2.Player';
const PLAYER_PATH = '/org/mpris/MediaPlayer2';
const ART_SIZE = 56;

function unpackValue(value) {
    if (value instanceof GLib.Variant)
        return unpackValue(value.deep_unpack());
    if (Array.isArray(value))
        return value.map(item => unpackValue(item));
    if (value && typeof value === 'object') {
        const result = {};
        for (const [key, item] of Object.entries(value))
            result[key] = unpackValue(item);
        return result;
    }
    return value;
}

function readProxyMetadata(proxy) {
    try {
        const variant = proxy.get_cached_property('Metadata');
        return parseMprisMetadata(unpackValue(variant) ?? {});
    } catch {
        return parseMprisMetadata({});
    }
}

function artCacheDir() {
    const dir = GLib.build_filenamev([GLib.get_user_cache_dir(), 'macos-lockscreen', 'album-art']);
    GLib.mkdir_with_parents(dir, 0o755);
    return dir;
}

export const MacOSNowPlayingWidget = GObject.registerClass(
class MacOSNowPlayingWidget extends St.BoxLayout {
    _init(settings) {
        super._init({
            style_class: 'macos-lockscreen-widget macos-lockscreen-now-playing',
            orientation: Clutter.Orientation.HORIZONTAL,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
            reactive: true,
            track_hover: false,
            visible: false,
        });

        this._settings = settings;
        this._session = createHttpSession();
        this._cancellable = new Gio.Cancellable();
        this._destroyed = false;
        this._players = new Map();
        this._nameWatchId = 0;
        this._activePlayer = null;
        this._artUrl = '';
        this._artRequestId = 0;

        this._artBin = new St.Bin({
            style_class: 'macos-lockscreen-album-art',
            width: ART_SIZE,
            height: ART_SIZE,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
            x_fill: false,
            y_fill: false,
            clip_to_allocation: true,
        });
        this._artFallback = new St.Icon({
            style_class: 'macos-lockscreen-album-art-fallback',
            icon_name: FALLBACK_ART_ICON,
            icon_size: 22,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
            style: 'color: rgba(255, 255, 255, 0.92);',
        });
        this._artBin.child = this._artFallback;
        this.add_child(this._artBin);

        this._meta = new St.BoxLayout({
            style_class: 'macos-lockscreen-now-playing-meta',
            orientation: Clutter.Orientation.VERTICAL,
            y_align: Clutter.ActorAlign.CENTER,
            x_expand: true,
        });
        this.add_child(this._meta);

        this._titleLabel = new St.Label({
            style_class: 'macos-lockscreen-now-playing-title',
            text: 'Now Playing',
        });
        this._artistLabel = new St.Label({
            style_class: 'macos-lockscreen-now-playing-artist',
            text: '',
        });
        this._titleLabel.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        this._artistLabel.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        this._meta.add_child(this._titleLabel);
        this._meta.add_child(this._artistLabel);

        this._controls = new St.BoxLayout({
            style_class: 'macos-lockscreen-now-playing-controls',
            orientation: Clutter.Orientation.HORIZONTAL,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._prevButton = this._makeControl('media-skip-backward-symbolic', () => this._callPlayer('Previous'));
        this._playButton = this._makeControl('media-playback-start-symbolic', () => this._callPlayer('PlayPause'));
        this._nextButton = this._makeControl('media-skip-forward-symbolic', () => this._callPlayer('Next'));
        this._controls.add_child(this._prevButton);
        this._controls.add_child(this._playButton);
        this._controls.add_child(this._nextButton);
        this.add_child(this._controls);

        this.connectObject(
            'button-press-event',
            () => Clutter.EVENT_STOP,
            'touch-event',
            () => Clutter.EVENT_STOP,
            this
        );

        this._settings.connectObject('changed', () => this.syncSettings(), this);
        this.connectObject('destroy', () => this._onDestroy(), this);

        this._watchBusNames();
        this._discoverPlayers();
        this.syncSettings();
    }

    _makeControl(iconName, callback) {
        const button = new St.Button({
            style_class: 'macos-lockscreen-now-playing-button',
            reactive: true,
            can_focus: true,
            track_hover: true,
            child: new St.Icon({
                icon_name: iconName,
                icon_size: 14,
                style: 'color: rgba(255, 255, 255, 0.92);',
            }),
        });
        button.connectObject('clicked', callback, this);
        return button;
    }

    syncSettings() {
        if (this._destroyed || !this._settings)
            return;

        const enabled = this._settings.get_boolean(SETTINGS_KEYS.nowPlayingEnabled);
        const showControls = this._settings.get_boolean(SETTINGS_KEYS.nowPlayingShowControls);
        this._controls.visible = showControls;
        this._activePlayer = pickActivePlayer([...this._players.values()]);
        const visible = shouldShowNowPlaying({enabled, player: this._activePlayer});
        this.visible = visible;
        if (!visible)
            return;

        const labels = nowPlayingLabels(this._activePlayer);
        this._titleLabel.text = labels.title;
        this._artistLabel.text = labels.artist;
        this._playButton.child.icon_name = playbackIconName(labels.status);
        this._updateArt(labels.artUrl);
    }

    _watchBusNames() {
        try {
            this._nameWatchId = Gio.DBus.session.signal_subscribe(
                'org.freedesktop.DBus',
                'org.freedesktop.DBus',
                'NameOwnerChanged',
                '/org/freedesktop/DBus',
                null,
                Gio.DBusSignalFlags.NONE,
                (_conn, _sender, _path, _iface, _signal, params) => {
                    if (this._destroyed)
                        return;
                    const [name, oldOwner, newOwner] = params.deep_unpack();
                    if (!isMprisBusName(name))
                        return;
                    if (newOwner && !oldOwner)
                        this._addPlayer(name);
                    else if (!newOwner && oldOwner)
                        this._removePlayer(name);
                }
            );
        } catch (e) {
            logError(e, 'macOS Lock Screen: failed to watch MPRIS bus names');
        }
    }

    _discoverPlayers() {
        try {
            Gio.DBus.session.call(
                'org.freedesktop.DBus',
                '/org/freedesktop/DBus',
                'org.freedesktop.DBus',
                'ListNames',
                null,
                null,
                Gio.DBusCallFlags.NONE,
                -1,
                this._cancellable,
                (connection, result) => {
                    if (this._destroyed)
                        return;
                    try {
                        const [names] = connection.call_finish(result).deep_unpack();
                        for (const name of names) {
                            if (isMprisBusName(name))
                                this._addPlayer(name);
                        }
                    } catch (e) {
                        if (!this._destroyed)
                            logError(e, 'macOS Lock Screen: failed to list MPRIS players');
                    }
                }
            );
        } catch (e) {
            logError(e, 'macOS Lock Screen: failed to query the session bus');
        }
    }

    _addPlayer(busName) {
        if (this._destroyed || this._players.has(busName))
            return;

        Gio.DBusProxy.new_for_bus(
            Gio.BusType.SESSION,
            Gio.DBusProxyFlags.NONE,
            null,
            busName,
            PLAYER_PATH,
            PLAYER_IFACE,
            this._cancellable,
            (_source, result) => {
                if (this._destroyed)
                    return;
                try {
                    const proxy = Gio.DBusProxy.new_for_bus_finish(result);
                    const record = {
                        busName,
                        proxy,
                        identity: busName.slice('org.mpris.MediaPlayer2.'.length),
                        playbackStatus: 'Stopped',
                        metadata: {},
                        propsId: 0,
                    };
                    record.propsId = proxy.connect('g-properties-changed', () => {
                        this._syncPlayer(record);
                    });
                    this._players.set(busName, record);
                    this._syncPlayer(record);
                } catch (e) {
                    if (!this._destroyed)
                        logError(e, `macOS Lock Screen: failed to watch ${busName}`);
                }
            }
        );
    }

    _syncPlayer(record) {
        if (this._destroyed || !record?.proxy)
            return;

        try {
            const status = record.proxy.get_cached_property('PlaybackStatus');
            record.playbackStatus = unpackValue(status) ?? 'Stopped';
            record.metadata = readProxyMetadata(record.proxy);
        } catch {
            record.playbackStatus = 'Stopped';
        }
        this.syncSettings();
    }

    _removePlayer(busName) {
        const record = this._players.get(busName);
        if (!record)
            return;

        try {
            if (record.propsId)
                record.proxy.disconnect(record.propsId);
        } catch {
            // Proxy may already be gone.
        }
        this._players.delete(busName);
        this.syncSettings();
    }

    _callPlayer(method) {
        const proxy = this._activePlayer?.proxy;
        if (!proxy)
            return;

        try {
            proxy.call(
                method,
                null,
                Gio.DBusCallFlags.NONE,
                -1,
                this._cancellable,
                null
            );
        } catch (e) {
            logError(e, `macOS Lock Screen: MPRIS ${method} failed`);
        }
    }

    _showFallbackArt() {
        this._artBin.style = null;
        this._artBin.x_fill = false;
        this._artBin.y_fill = false;
        this._artFallback.show();
    }

    _showArtFile(path) {
        if (!path || !GLib.file_test(path, GLib.FileTest.EXISTS)) {
            this._showFallbackArt();
            return;
        }

        const uri = Gio.File.new_for_path(path).get_uri();
        this._artFallback.hide();
        this._artBin.x_fill = true;
        this._artBin.y_fill = true;
        this._artBin.style = `background-image: url("${uri}"); background-size: cover; background-repeat: no-repeat;`;
    }

    _updateArt(artUrl) {
        const classified = classifyArtUrl(artUrl);
        if (classified.url === this._artUrl && classified.kind !== 'none')
            return;

        this._artUrl = classified.url;
        this._artRequestId += 1;
        const requestId = this._artRequestId;

        if (classified.kind === 'file') {
            this._showArtFile(filePathFromArtUrl(classified.url));
            return;
        }

        if (classified.kind !== 'remote') {
            this._showFallbackArt();
            return;
        }

        const cachePath = GLib.build_filenamev([artCacheDir(), artCacheFileName(classified.url)]);
        if (GLib.file_test(cachePath, GLib.FileTest.EXISTS)) {
            this._showArtFile(cachePath);
            return;
        }

        this._showFallbackArt();
        fetchBytes(this._session, classified.url, this._cancellable).then(bytes => {
            if (this._destroyed || requestId !== this._artRequestId)
                return;
            try {
                GLib.file_set_contents(cachePath, bytes.get_data());
                this._showArtFile(cachePath);
            } catch (e) {
                logError(e, 'macOS Lock Screen: failed to cache album art');
                this._showFallbackArt();
            }
        }).catch(e => {
            if (!this._destroyed && e?.message !== 'cancelled')
                this._showFallbackArt();
        });
    }

    _onDestroy() {
        this._destroyed = true;
        this._artRequestId += 1;

        if (this._nameWatchId) {
            try {
                Gio.DBus.session.signal_unsubscribe(this._nameWatchId);
            } catch {
                // Ignore unsubscribe races.
            }
            this._nameWatchId = 0;
        }

        for (const busName of [...this._players.keys()])
            this._removePlayer(busName);

        try {
            this._cancellable?.cancel();
        } catch {
            // Ignore cancellation races.
        }
        try {
            this._session?.abort();
        } catch {
            // Session may already be gone.
        }

        this._session = null;
        this._settings = null;
        this._activePlayer = null;
    }
});
