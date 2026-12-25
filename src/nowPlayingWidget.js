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
import {inkColorCss, textShadowCss} from './adaptiveTheme.js';
import {
    FALLBACK_ART_ICON,
    artCacheStem,
    classifyArtUrl,
    clickFraction,
    filePathFromArtUrl,
    imageExtensionFromBytes,
    imageExtensionFromMime,
    isMprisBusName,
    formatMediaTime,
    listUsablePlayers,
    loopIconName,
    nextLoopStatus,
    nextPlayerBusName,
    nowPlayingLabels,
    parseDataImageUri,
    parseMprisMetadata,
    pickActivePlayer,
    playbackIconName,
    playbackProgress,
    readMprisBoolean,
    seekPositionFromFraction,
    shouldReloadAlbumArt,
    shouldShowNowPlaying,
} from './mediaHelpers.js';

const PLAYER_IFACE = 'org.mpris.MediaPlayer2.Player';
const PLAYER_PATH = '/org/mpris/MediaPlayer2';
const ART_SIZE = 104;
const PROGRESS_WIDTH = 196;
const PROGRESS_HIT_HEIGHT = 12;
const POSITION_TICK_MS = 500;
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
            style_class: 'macos-lockscreen-now-playing',
            orientation: Clutter.Orientation.HORIZONTAL,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
            reactive: true,
            track_hover: false,
            visible: false,
            clip_to_allocation: true,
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
        this._positionTimerId = 0;
        this._active = false;
        this._lastPositionAt = 0;
        this._preferredBusName = '';
        this._theme = null;
        this._onMediaPointer = null;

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
            icon_size: 36,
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
        this._albumLabel = new St.Label({
            style_class: 'macos-lockscreen-now-playing-album',
            text: '',
        });
        this._titleLabel.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        this._artistLabel.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        this._albumLabel.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        this._meta.add_child(this._titleLabel);
        this._meta.add_child(this._artistLabel);
        this._meta.add_child(this._albumLabel);

        const progressRow = new St.BoxLayout({
            style_class: 'macos-lockscreen-now-playing-progress',
            orientation: Clutter.Orientation.HORIZONTAL,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._elapsedLabel = new St.Label({
            style_class: 'macos-lockscreen-now-playing-time',
            text: '0:00',
        });
        this._progressTrack = new St.BoxLayout({
            style_class: 'macos-lockscreen-now-playing-track',
            orientation: Clutter.Orientation.HORIZONTAL,
            width: PROGRESS_WIDTH,
            height: PROGRESS_HIT_HEIGHT,
            y_align: Clutter.ActorAlign.CENTER,
            reactive: true,
        });
        this._progressFill = new St.Widget({
            style_class: 'macos-lockscreen-now-playing-fill',
            width: 4,
            height: 4,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._progressTrack.add_child(this._progressFill);
        this._durationLabel = new St.Label({
            style_class: 'macos-lockscreen-now-playing-time',
            text: '0:00',
        });
        progressRow.add_child(this._elapsedLabel);
        progressRow.add_child(this._progressTrack);
        progressRow.add_child(this._durationLabel);
        this._meta.add_child(progressRow);

        this._controls = new St.BoxLayout({
            style_class: 'macos-lockscreen-now-playing-controls',
            orientation: Clutter.Orientation.HORIZONTAL,
            x_align: Clutter.ActorAlign.CENTER,
        });
        this._shuffleButton = this._makeControl(
            'media-playlist-shuffle-symbolic',
            () => this._toggleShuffle(),
            'macos-lockscreen-now-playing-shuffle'
        );
        this._prevButton = this._makeControl('media-skip-backward-symbolic', () => this._callPlayer('Previous'));
        this._playButton = this._makeControl(
            'media-playback-start-symbolic',
            () => this._callPlayer('PlayPause'),
            'macos-lockscreen-now-playing-play'
        );
        this._nextButton = this._makeControl('media-skip-forward-symbolic', () => this._callPlayer('Next'));
        this._repeatButton = this._makeControl(
            'media-playlist-repeat-symbolic',
            () => this._cycleLoop(),
            'macos-lockscreen-now-playing-repeat'
        );
        this._playerButton = this._makeControl(
            'media-playlist-consecutive-symbolic',
            () => this._cyclePlayer(),
            'macos-lockscreen-now-playing-player'
        );
        this._controls.add_child(this._shuffleButton);
        this._controls.add_child(this._prevButton);
        this._controls.add_child(this._playButton);
        this._controls.add_child(this._nextButton);
        this._controls.add_child(this._repeatButton);
        this._controls.add_child(this._playerButton);
        this._meta.add_child(this._controls);

        this._claimPointer(this);
        this._claimPointer(this._progressTrack);
        const seekGesture = new Clutter.ClickGesture();
        seekGesture.connectObject('recognize', () => {
            this._noteMediaPointer();
            this._seekFromGesture(seekGesture);
        }, this);
        this._progressTrack.add_action(seekGesture);

        this._settings.connectObject('changed', () => this.syncSettings(), this);
        this.connectObject('destroy', () => this._onDestroy(), this);

        this._watchBusNames();
        this._discoverPlayers();
        this.syncSettings();
    }

    _makeControl(iconName, callback, extraClass = '') {
        const button = new St.Button({
            style_class: extraClass
                ? `macos-lockscreen-now-playing-button ${extraClass}`
                : 'macos-lockscreen-now-playing-button',
            reactive: true,
            can_focus: true,
            track_hover: true,
            child: new St.Icon({
                icon_name: iconName,
                icon_size: extraClass ? 16 : 14,
                style: 'color: rgba(255, 255, 255, 0.96);',
            }),
        });
        button.connectObject('clicked', () => {
            this._noteMediaPointer();
            callback();
        }, this);
        this._claimPointer(button);
        return button;
    }

    setMediaPointerHandler(handler) {
        this._onMediaPointer = handler;
    }

    _noteMediaPointer() {
        try {
            this._onMediaPointer?.();
        } catch {
            // Lock screen manager may already be gone.
        }
    }

    _claimPointer(actor) {
        if (!actor)
            return;

        const gesture = new Clutter.ClickGesture();
        gesture.connectObject('recognize', () => {
            this._noteMediaPointer();
            try {
                gesture.set_state(Clutter.GestureState.CLAIMED);
            } catch {
                // Claiming is best-effort; _showPrompt also checks the media flag.
            }
        }, this);
        actor.add_action(gesture);

        try {
            actor.connectObject('captured-event', (_actor, event) => {
                const type = event.type();
                if (type === Clutter.EventType.BUTTON_PRESS ||
                    type === Clutter.EventType.TOUCH_BEGIN)
                    this._noteMediaPointer();
                return Clutter.EVENT_PROPAGATE;
            }, this);
        } catch {
            // Captured events are a backup for ClickGesture claiming.
        }
    }

    setActive(active) {
        this._active = Boolean(active);
        if (this._active && this.visible)
            this._startPositionTimer();
        else
            this._clearPositionTimer();
    }

    syncSettings() {
        if (this._destroyed || !this._settings)
            return;

        const enabled = this._settings.get_boolean(SETTINGS_KEYS.nowPlayingEnabled);
        const showControls = this._settings.get_boolean(SETTINGS_KEYS.nowPlayingShowControls);
        this._controls.visible = showControls;
        this._refreshActivePosition();
        const players = [...this._players.values()];
        this._activePlayer = pickActivePlayer(players, this._preferredBusName);
        if (this._activePlayer)
            this._preferredBusName = this._activePlayer.busName;
        const visible = shouldShowNowPlaying({enabled, player: this._activePlayer});
        this.visible = visible;
        if (!visible) {
            this._clearPositionTimer();
            return;
        }

        const labels = nowPlayingLabels(this._activePlayer);
        this._titleLabel.text = labels.title;
        this._artistLabel.text = labels.artist;
        this._albumLabel.text = labels.album;
        this._albumLabel.visible = true;
        this._albumLabel.opacity = labels.album ? 255 : 0;
        this._playButton.child.icon_name = playbackIconName(labels.status);
        this._syncControlState(labels, players);
        this._updateProgress(labels.position, labels.length);
        this._updateArt(labels.artUrl);
        if (!labels.artUrl)
            this._scheduleArtRefresh(this._activePlayer);

        if (this._active && labels.status === 'Playing')
            this._startPositionTimer();
        else
            this._clearPositionTimer();
    }

    applyContrast(theme) {
        this._theme = theme ?? null;
        const primary = theme ? inkColorCss(theme, 'primary') : '#ffffff';
        const muted = theme ? inkColorCss(theme, 'muted') : 'rgba(255, 255, 255, 0.72)';
        const secondary = theme ? inkColorCss(theme, 'secondary') : 'rgba(255, 255, 255, 0.92)';
        const shadow = textShadowCss(theme);
        this._titleLabel.style = `color: ${primary}; text-shadow: ${shadow};`;
        this._artistLabel.style = `color: ${muted}; text-shadow: ${shadow};`;
        this._albumLabel.style = `color: ${muted}; text-shadow: ${shadow};`;
        this._elapsedLabel.style = `color: ${muted}; text-shadow: ${shadow};`;
        this._durationLabel.style = `color: ${muted}; text-shadow: ${shadow};`;
        this._artFallback.style = `color: ${secondary};`;
        const track = theme?.ink === 'dark' ? 'rgba(20, 24, 32, 0.22)' : 'rgba(255, 255, 255, 0.22)';
        this._progressTrack.style = `background-color: ${track};`;
        const buttonBg = theme?.ink === 'dark' ? 'rgba(20, 24, 32, 0.12)' : 'rgba(255, 255, 255, 0.16)';
        for (const button of [
            this._shuffleButton,
            this._prevButton,
            this._nextButton,
            this._repeatButton,
            this._playerButton,
        ]) {
            if (!button)
                continue;
            button.style = `background-color: ${buttonBg}; color: ${primary};`;
            if (button.child)
                button.child.style = `color: ${primary};`;
        }
        if (this._playButton?.child)
            this._playButton.child.style = 'color: #ffffff;';
        if (this._activePlayer)
            this._syncControlState(nowPlayingLabels(this._activePlayer), [...this._players.values()]);
    }

    _syncControlState(labels, players) {
        const canControl = labels.canControl !== false;
        this._prevButton.reactive = canControl && this._activePlayer?.canGoPrevious !== false;
        this._nextButton.reactive = canControl && this._activePlayer?.canGoNext !== false;
        this._playButton.reactive = canControl;
        this._prevButton.opacity = this._prevButton.reactive ? 255 : 120;
        this._nextButton.opacity = this._nextButton.reactive ? 255 : 120;

        this._shuffleButton.visible = Boolean(labels.canShuffle);
        this._shuffleButton.reactive = canControl && labels.canShuffle;
        this._shuffleButton.opacity = labels.shuffle ? 255 : 170;
        this._shuffleButton.style = labels.shuffle
            ? 'background-color: rgba(48, 209, 88, 0.88);'
            : (this._shuffleButton.style ?? '');

        this._repeatButton.visible = Boolean(labels.canLoop);
        this._repeatButton.reactive = canControl && labels.canLoop;
        this._repeatButton.child.icon_name = loopIconName(labels.loopStatus);
        this._repeatButton.opacity = labels.loopStatus === 'None' ? 170 : 255;
        if (labels.loopStatus !== 'None')
            this._repeatButton.style = 'background-color: rgba(48, 209, 88, 0.88);';

        const multiple = listUsablePlayers(players).length > 1;
        this._playerButton.visible = multiple;
        this._progressTrack.reactive = Boolean(labels.canSeek && labels.length);
    }

    _updateProgress(position, length) {
        this._elapsedLabel.text = formatMediaTime(position);
        this._durationLabel.text = formatMediaTime(length);
        const fraction = playbackProgress(position, length);
        this._progressFill.set_width(Math.max(4, Math.round(PROGRESS_WIDTH * fraction)));
        this._progressFill.set_height(4);
    }

    _seekFromGesture(gesture) {
        const player = this._activePlayer;
        if (!player?.canSeek || !player.proxy)
            return;

        const labels = nowPlayingLabels(player);
        if (!labels.length || !labels.trackId)
            return;

        let localX = 0;
        try {
            const [stageX] = gesture.get_coords();
            const [ok, x] = this._progressTrack.transform_stage_point(stageX, 0);
            localX = ok ? x : stageX;
        } catch {
            return;
        }

        const width = this._progressTrack.width || PROGRESS_WIDTH;
        const position = seekPositionFromFraction(clickFraction(localX, width), labels.length);
        try {
            player.proxy.call(
                'SetPosition',
                new GLib.Variant('(ox)', [labels.trackId, position]),
                Gio.DBusCallFlags.NONE,
                -1,
                this._cancellable,
                null
            );
            player.position = position;
            this._updateProgress(position, labels.length);
        } catch (e) {
            logError(e, 'macOS Lock Screen: MPRIS SetPosition failed');
        }
    }

    _toggleShuffle() {
        const player = this._activePlayer;
        if (!player?.proxy || !player.canShuffle)
            return;

        const next = !player.shuffle;
        this._setPlayerProperty(player, 'Shuffle', new GLib.Variant('b', next));
        player.shuffle = next;
        this.syncSettings();
    }

    _cycleLoop() {
        const player = this._activePlayer;
        if (!player?.proxy || !player.canLoop)
            return;

        const next = nextLoopStatus(player.loopStatus);
        this._setPlayerProperty(player, 'LoopStatus', new GLib.Variant('s', next));
        player.loopStatus = next;
        this.syncSettings();
    }

    _cyclePlayer() {
        const next = nextPlayerBusName([...this._players.values()], this._preferredBusName);
        if (!next)
            return;
        this._preferredBusName = next;
        this.syncSettings();
    }

    _setPlayerProperty(player, name, variant) {
        try {
            player.proxy.call(
                'org.freedesktop.DBus.Properties.Set',
                new GLib.Variant('(ssv)', [PLAYER_IFACE, name, variant]),
                Gio.DBusCallFlags.NONE,
                -1,
                this._cancellable,
                null
            );
        } catch (e) {
            logError(e, `macOS Lock Screen: MPRIS ${name} update failed`);
        }
    }

    _refreshActivePosition() {
        const player = this._activePlayer;
        if (!player?.proxy)
            return;

        try {
            const cached = player.proxy.get_cached_property('Position');
            const unpacked = cached?.deep_unpack?.() ?? cached;
            if (Number.isFinite(Number(unpacked))) {
                player.position = Number(unpacked);
                this._lastPositionAt = GLib.get_monotonic_time();
                return;
            }
        } catch {
            // Position is often uncached; query it below.
        }

        try {
            player.proxy.call(
                'org.freedesktop.DBus.Properties.Get',
                new GLib.Variant('(ss)', [PLAYER_IFACE, 'Position']),
                Gio.DBusCallFlags.NONE,
                800,
                this._cancellable,
                (proxy, result) => {
                    if (this._destroyed)
                        return;
                    try {
                        const value = proxy.call_finish(result).deep_unpack()[0];
                        const unpacked = value?.deep_unpack?.() ?? value;
                        if (Number.isFinite(Number(unpacked))) {
                            player.position = Number(unpacked);
                            this._lastPositionAt = GLib.get_monotonic_time();
                            if (this.visible)
                                this._updateProgress(player.position, nowPlayingLabels(player).length);
                        }
                    } catch {
                        // Ignore missing Position support.
                    }
                }
            );
        } catch {
            // Player may not expose Position.
        }
    }

    _startPositionTimer() {
        if (this._positionTimerId || this._destroyed)
            return;

        this._positionTimerId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, POSITION_TICK_MS, () => {
            if (this._destroyed || !this._active || !this.visible) {
                this._positionTimerId = 0;
                return GLib.SOURCE_REMOVE;
            }

            const player = this._activePlayer;
            if (!player || player.playbackStatus !== 'Playing') {
                this._positionTimerId = 0;
                return GLib.SOURCE_REMOVE;
            }

            player.position = Math.max(0, Number(player.position) || 0) + POSITION_TICK_MS * 1000;
            if (!this._positionPollCount)
                this._positionPollCount = 0;
            this._positionPollCount += 1;
            if (this._positionPollCount % 4 === 0)
                this._refreshActivePosition();
            const labels = nowPlayingLabels(player);
            this._updateProgress(labels.position, labels.length);
            return GLib.SOURCE_CONTINUE;
        });
    }

    _clearPositionTimer() {
        if (this._positionTimerId) {
            GLib.source_remove(this._positionTimerId);
            this._positionTimerId = 0;
        }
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
        if (this._discoverPlayersSync())
            return;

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

    _discoverPlayersSync() {
        try {
            const result = Gio.DBus.session.call_sync(
                'org.freedesktop.DBus',
                '/org/freedesktop/DBus',
                'org.freedesktop.DBus',
                'ListNames',
                null,
                null,
                Gio.DBusCallFlags.NONE,
                200,
                this._cancellable
            );
            const [names] = result.deep_unpack();
            let added = 0;
            for (const name of names) {
                if (!isMprisBusName(name) || added >= 4)
                    continue;
                if (this._addPlayerSync(name))
                    added += 1;
            }
            this.syncSettings();
            return true;
        } catch {
            return false;
        }
    }

    _addPlayerSync(busName) {
        if (this._destroyed || this._players.has(busName))
            return false;

        try {
            const proxy = Gio.DBusProxy.new_for_bus_sync(
                Gio.BusType.SESSION,
                Gio.DBusProxyFlags.NONE,
                null,
                busName,
                PLAYER_PATH,
                PLAYER_IFACE,
                this._cancellable
            );
            this._attachPlayer(busName, proxy);
            return true;
        } catch {
            this._addPlayer(busName);
            return false;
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
                    this._attachPlayer(busName, proxy);
                } catch (e) {
                    if (!this._destroyed)
                        logError(e, `macOS Lock Screen: failed to watch ${busName}`);
                }
            }
        );
    }

    _attachPlayer(busName, proxy) {
        if (this._destroyed || !proxy || this._players.has(busName))
            return;

        const record = {
            busName,
            proxy,
            identity: busName.slice('org.mpris.MediaPlayer2.'.length),
            playbackStatus: 'Stopped',
            position: 0,
            metadata: {},
            canControl: true,
            canSeek: false,
            canGoNext: true,
            canGoPrevious: true,
            canShuffle: false,
            shuffle: false,
            canLoop: false,
            loopStatus: 'None',
            propsId: 0,
            refreshIds: [],
        };
        record.propsId = proxy.connect('g-properties-changed', () => {
            this._syncPlayer(record);
        });
        this._players.set(busName, record);
        this._syncPlayer(record);
        this._scheduleArtRefresh(record);
    }

    _syncPlayer(record) {
        if (this._destroyed || !record?.proxy)
            return;

        try {
            const status = record.proxy.get_cached_property('PlaybackStatus');
            record.playbackStatus = unpackValue(status) ?? 'Stopped';
            record.metadata = readProxyMetadata(record.proxy);
            record.canControl = readMprisBoolean(record.proxy.get_cached_property('CanControl'), true);
            record.canSeek = readMprisBoolean(record.proxy.get_cached_property('CanSeek'), false);
            record.canGoNext = readMprisBoolean(record.proxy.get_cached_property('CanGoNext'), true);
            record.canGoPrevious = readMprisBoolean(record.proxy.get_cached_property('CanGoPrevious'), true);
            const shuffle = record.proxy.get_cached_property('Shuffle');
            record.canShuffle = shuffle !== null && shuffle !== undefined;
            record.shuffle = readMprisBoolean(shuffle, false);
            const loop = record.proxy.get_cached_property('LoopStatus');
            record.canLoop = loop !== null && loop !== undefined;
            record.loopStatus = unpackValue(loop) ?? 'None';
            const position = record.proxy.get_cached_property('Position');
            const unpacked = position?.deep_unpack?.() ?? position;
            if (Number.isFinite(Number(unpacked)))
                record.position = Number(unpacked);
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
        const player = this._activePlayer;
        const proxy = player?.proxy;
        if (!proxy || player.canControl === false)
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
        this._active = false;
        this._artRequestId += 1;
        this._clearPositionTimer();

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
