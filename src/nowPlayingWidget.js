/* macos-lockscreen@gunjan-ghangare
 * Translucent Now Playing card backed by session MPRIS players.
 * Album art loads from file:// URLs, http(s) downloads, or data:image URIs.
 * The card hides when no player is active so the lock screen stays uncluttered.
 */

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import St from 'gi://St';

import {SETTINGS_KEYS} from './constants.js';
import {IMAGE_ACCEPT, createHttpSession, fetchBytes} from './httpClient.js';
import {
    FALLBACK_ART_ICON,
    artCacheStem,
    classifyArtUrl,
    filePathFromArtUrl,
    imageExtensionFromBytes,
    imageExtensionFromMime,
    isMprisBusName,
    nowPlayingLabels,
    parseDataImageUri,
    parseMprisMetadata,
    pickActivePlayer,
    playbackIconName,
    shouldReloadAlbumArt,
    shouldShowNowPlaying,
} from './mediaHelpers.js';

const PLAYER_IFACE = 'org.mpris.MediaPlayer2.Player';
const PLAYER_PATH = '/org/mpris/MediaPlayer2';
const ART_SIZE = 56;
const ART_CACHE_EXTS = ['png', 'jpg', 'webp', 'gif', 'bmp'];
const ART_REFRESH_DELAYS_MS = [250, 900, 2000];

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

function bytesFromGLib(bytes) {
    if (!bytes)
        return null;
    if (bytes instanceof Uint8Array)
        return bytes;
    if (typeof bytes.get_data === 'function')
        return bytes.get_data();
    return bytes;
}

function fileBytes(path) {
    try {
        const [ok, contents] = GLib.file_get_contents(path);
        return ok ? contents : null;
    } catch {
        return null;
    }
}

function pathLooksLikeImage(path) {
    if (!path || !GLib.file_test(path, GLib.FileTest.EXISTS))
        return false;
    return Boolean(imageExtensionFromBytes(fileBytes(path)));
}

function resolveFileArtPath(url) {
    try {
        const file = Gio.File.new_for_uri(url);
        const path = file.get_path();
        if (path)
            return path;
    } catch {
        // Fall through to the URI parser used by unit tests.
    }
    return filePathFromArtUrl(url);
}

function findCachedArt(url) {
    const dir = artCacheDir();
    const stem = artCacheStem(url);
    for (const ext of ART_CACHE_EXTS) {
        const path = GLib.build_filenamev([dir, `${stem}.${ext}`]);
        if (pathLooksLikeImage(path))
            return path;
    }
    return '';
}

function writeCachedArt(url, bytes, fallbackExt = 'png') {
    const data = bytesFromGLib(bytes);
    const ext = imageExtensionFromBytes(data) || fallbackExt;
    if (!imageExtensionFromBytes(data))
        return '';

    const path = GLib.build_filenamev([artCacheDir(), `${artCacheStem(url)}.${ext}`]);
    GLib.file_set_contents(path, data);
    return path;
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
        this._loadedArtUrl = '';
        this._pendingArtUrl = '';
        this._showingArt = false;
        this._artRequestId = 0;

        this._artBin = new St.Bin({
            style_class: 'macos-lockscreen-album-art',
            width: ART_SIZE,
            height: ART_SIZE,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
            clip_to_allocation: true,
        });
        this._artFallback = new St.Icon({
            style_class: 'macos-lockscreen-album-art-fallback',
            icon_name: FALLBACK_ART_ICON,
            icon_size: 22,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
            x_expand: false,
            y_expand: false,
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

        const clickGesture = new Clutter.ClickGesture();
        clickGesture.connectObject('recognize', () => {}, this);
        this.add_action(clickGesture);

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
        if (!labels.artUrl)
            this._scheduleArtRefresh(this._activePlayer);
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
                        refreshIds: [],
                    };
                    record.propsId = proxy.connect('g-properties-changed', () => {
                        this._syncPlayer(record);
                    });
                    this._players.set(busName, record);
                    this._syncPlayer(record);
                    this._scheduleArtRefresh(record);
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

    _scheduleArtRefresh(record) {
        if (this._destroyed || !record)
            return;

        const metadata = parseMprisMetadata(record.metadata);
        if (metadata.artUrl)
            return;

        this._clearArtRefresh(record);
        record.refreshIds = ART_REFRESH_DELAYS_MS.map(delay => GLib.timeout_add(
            GLib.PRIORITY_DEFAULT,
            delay,
            () => {
                if (!this._destroyed)
                    this._syncPlayer(record);
                return GLib.SOURCE_REMOVE;
            }
        ));
    }

    _clearArtRefresh(record) {
        if (!record?.refreshIds)
            return;

        for (const id of record.refreshIds) {
            try {
                if (id)
                    GLib.source_remove(id);
            } catch {
                // Timeout may already have fired.
            }
        }
        record.refreshIds = [];
    }

    _removePlayer(busName) {
        const record = this._players.get(busName);
        if (!record)
            return;

        this._clearArtRefresh(record);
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
        this._artFallback.x_align = Clutter.ActorAlign.CENTER;
        this._artFallback.y_align = Clutter.ActorAlign.CENTER;
        this._artFallback.x_expand = false;
        this._artFallback.y_expand = false;
        this._artFallback.show();
        this._showingArt = false;
    }

    _showArtFile(path) {
        if (!pathLooksLikeImage(path)) {
            this._showFallbackArt();
            return false;
        }

        const uri = Gio.File.new_for_path(path).get_uri();
        this._artFallback.hide();
        this._artBin.style = `background-image: url("${uri}"); background-size: cover; background-repeat: no-repeat;`;
        this._showingArt = true;
        return true;
    }

    _finishArtLoad(url, path, requestId) {
        if (this._destroyed || requestId !== this._artRequestId)
            return;

        this._pendingArtUrl = '';
        if (this._showArtFile(path)) {
            this._loadedArtUrl = url;
            return;
        }

        this._loadedArtUrl = '';
    }

    _failArtLoad(requestId) {
        if (this._destroyed || requestId !== this._artRequestId)
            return;

        this._pendingArtUrl = '';
        this._loadedArtUrl = '';
        this._showFallbackArt();
    }

    _updateArt(artUrl) {
        const classified = classifyArtUrl(artUrl);
        if (!shouldReloadAlbumArt({
            nextUrl: classified.url,
            loadedUrl: this._loadedArtUrl,
            pendingUrl: this._pendingArtUrl,
            showingArt: this._showingArt,
        }))
            return;

        this._artRequestId += 1;
        const requestId = this._artRequestId;
        this._pendingArtUrl = '';

        if (classified.kind === 'none' || classified.kind === 'unknown') {
            this._loadedArtUrl = '';
            this._showFallbackArt();
            return;
        }

        if (classified.kind === 'file') {
            const path = resolveFileArtPath(classified.url);
            if (this._showArtFile(path))
                this._loadedArtUrl = classified.url;
            else
                this._loadedArtUrl = '';
            return;
        }

        const cached = findCachedArt(classified.url);
        if (cached) {
            if (this._showArtFile(cached))
                this._loadedArtUrl = classified.url;
            else
                this._loadedArtUrl = '';
            return;
        }

        this._pendingArtUrl = classified.url;
        this._loadedArtUrl = '';
        this._showFallbackArt();

        if (classified.kind === 'data') {
            this._loadDataArt(classified.url, requestId);
            return;
        }

        if (classified.kind === 'remote') {
            this._loadRemoteArt(classified.url, requestId);
            return;
        }

        this._failArtLoad(requestId);
    }

    _loadDataArt(url, requestId) {
        try {
            const parsed = parseDataImageUri(url);
            if (!parsed) {
                this._failArtLoad(requestId);
                return;
            }

            const decoded = GLib.base64_decode(parsed.base64);
            const path = writeCachedArt(url, decoded, imageExtensionFromMime(parsed.mimeType));
            this._finishArtLoad(url, path, requestId);
        } catch (e) {
            logError(e, 'macOS Lock Screen: failed to decode album art data URI');
            this._failArtLoad(requestId);
        }
    }

    _loadRemoteArt(url, requestId) {
        fetchBytes(this._session, url, this._cancellable, {accept: IMAGE_ACCEPT}).then(bytes => {
            if (this._destroyed || requestId !== this._artRequestId)
                return;
            try {
                const path = writeCachedArt(url, bytes);
                this._finishArtLoad(url, path, requestId);
            } catch (e) {
                logError(e, 'macOS Lock Screen: failed to cache album art');
                this._failArtLoad(requestId);
            }
        }).catch(e => {
            if (this._destroyed || requestId !== this._artRequestId)
                return;
            if (e?.message !== 'cancelled')
                this._failArtLoad(requestId);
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
