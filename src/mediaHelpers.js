/* macos-lockscreen@gunjan-ghangare
 * Pure helpers for MPRIS Now Playing metadata, player selection, and album art
 * URL handling. Kept free of GI imports for Node unit tests.
 */

export const MPRIS_PREFIX = 'org.mpris.MediaPlayer2.';
export const FALLBACK_ART_ICON = 'audio-x-generic-symbolic';

export function isMprisBusName(name) {
    return String(name ?? '').startsWith(MPRIS_PREFIX);
}

function firstString(value) {
    if (Array.isArray(value))
        return firstString(value[0]);
    if (value === null || value === undefined)
        return '';
    return String(value).trim();
}

export function parseMprisMetadata(metadata = {}) {
    const source = metadata && typeof metadata === 'object' ? metadata : {};
    return {
        title: firstString(source['xesam:title'] ?? source.title),
        artist: firstString(source['xesam:artist'] ?? source.artist),
        album: firstString(source['xesam:album'] ?? source.album),
        artUrl: firstString(source['mpris:artUrl'] ?? source.artUrl),
        trackId: firstString(source['mpris:trackid'] ?? source.trackId),
        length: parseMediaLength(source['mpris:length'] ?? source.length),
    };
}

export function parseMediaLength(value) {
    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? number : 0;
}

export function formatMediaTime(microseconds) {
    const total = Math.max(0, Math.floor(Number(microseconds) / 1_000_000) || 0);
    const minutes = Math.floor(total / 60);
    const seconds = total % 60;
    return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export function playbackProgress(position, length) {
    const duration = parseMediaLength(length);
    const elapsed = Math.max(0, Number(position) || 0);
    if (!duration)
        return 0;
    return Math.max(0, Math.min(1, elapsed / duration));
}

export function classifyArtUrl(url) {
    const value = String(url ?? '').trim();
    if (!value)
        return {kind: 'none', url: ''};
    if (value.startsWith('data:image/'))
        return {kind: 'data', url: value};
    if (value.startsWith('file:'))
        return {kind: 'file', url: value};
    if (value.startsWith('http://') || value.startsWith('https://'))
        return {kind: 'remote', url: value};
    if (value.startsWith('/'))
        return {kind: 'file', url: `file://${encodeURI(value)}`};
    return {kind: 'unknown', url: value};
}

export function filePathFromArtUrl(url) {
    const classified = classifyArtUrl(url);
    if (classified.kind !== 'file')
        return '';

    let value = classified.url;
    if (value.startsWith('file://'))
        value = value.slice('file://'.length);
    else if (value.startsWith('file:'))
        value = value.slice('file:'.length);

    if (value.startsWith('localhost/'))
        value = value.slice('localhost'.length);

    try {
        return decodeURIComponent(value);
    } catch {
        return value;
    }
}

export function parseDataImageUri(url) {
    const value = String(url ?? '').trim();
    const match = value.match(/^data:(image\/[a-zA-Z0-9.+-]+)(;charset=[^;,]+)?;base64,([A-Za-z0-9+/=\s]+)$/i);
    if (!match)
        return null;

    return {
        mimeType: match[1].toLowerCase(),
        base64: match[3].replace(/\s+/g, ''),
    };
}

export function imageExtensionFromMime(mimeType) {
    const mime = String(mimeType ?? '').toLowerCase();
    if (mime.includes('png'))
        return 'png';
    if (mime.includes('jpeg') || mime.includes('jpg'))
        return 'jpg';
    if (mime.includes('webp'))
        return 'webp';
    if (mime.includes('gif'))
        return 'gif';
    if (mime.includes('bmp'))
        return 'bmp';
    return 'png';
}

export function imageExtensionFromBytes(bytes) {
    const data = bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes ?? []);
    if (data.length >= 8 && data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47)
        return 'png';
    if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff)
        return 'jpg';
    if (data.length >= 6 && data[0] === 0x47 && data[1] === 0x49 && data[2] === 0x46)
        return 'gif';
    if (data.length >= 12 && data[8] === 0x57 && data[9] === 0x45 && data[10] === 0x42 && data[11] === 0x50)
        return 'webp';
    if (data.length >= 2 && data[0] === 0x42 && data[1] === 0x4d)
        return 'bmp';
    return '';
}

export function artCacheStem(url) {
    const value = String(url ?? '');
    let hash = 2166136261;
    for (let i = 0; i < value.length; i++) {
        hash ^= value.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(16).padStart(8, '0');
}

export function artCacheFileName(url, extension = '') {
    const ext = extension || (() => {
        const extMatch = String(url ?? '').toLowerCase().match(/\.(png|jpe?g|webp|gif|bmp)(?:$|\?)/);
        return extMatch ? extMatch[1].replace('jpeg', 'jpg') : 'png';
    })();
    return `${artCacheStem(url)}.${ext}`;
}

export function shouldReloadAlbumArt({
    nextUrl = '',
    loadedUrl = '',
    pendingUrl = '',
    showingArt = false,
} = {}) {
    const next = String(nextUrl ?? '').trim();
    const loaded = String(loadedUrl ?? '').trim();
    const pending = String(pendingUrl ?? '').trim();

    if (!next)
        return Boolean(loaded || pending || showingArt);
    if (pending && next === pending)
        return false;
    if (showingArt && next === loaded)
        return false;
    return true;
}

export function normalizePlaybackStatus(status) {
    const value = String(status ?? '').trim();
    if (value === 'Playing' || value === 'Paused' || value === 'Stopped')
        return value;
    return 'Stopped';
}

export function isRawMprisInstanceName(value) {
    const text = String(value ?? '').trim();
    if (!text)
        return false;
    if (/^org\.mpris\.MediaPlayer2\./i.test(text))
        return true;
    if (/^kdeconnect\.mpris[_-]/i.test(text))
        return true;
    return /(?:^|[.\-_])mpris_[0-9a-f]{6,}/i.test(text);
}

export function hasRealTrackTitle(metadata) {
    return Boolean(parseMprisMetadata(metadata).title);
}

export function isUsableNowPlayingPlayer(player) {
    if (!player)
        return false;
    const status = normalizePlaybackStatus(player.playbackStatus);
    if (status !== 'Playing' && status !== 'Paused')
        return false;
    const title = parseMprisMetadata(player.metadata).title;
    return Boolean(title) && !isRawMprisInstanceName(title);
}

export function listUsablePlayers(players = []) {
    return (Array.isArray(players) ? players : []).filter(isUsableNowPlayingPlayer);
}

export function pickActivePlayer(players = [], preferredBusName = '') {
    const usable = listUsablePlayers(players);
    const preferred = String(preferredBusName ?? '').trim();
    if (preferred) {
        const match = usable.find(player => player.busName === preferred);
        if (match)
            return match;
    }

    const playing = usable.find(player => normalizePlaybackStatus(player.playbackStatus) === 'Playing');
    if (playing)
        return playing;
    return usable.find(player => normalizePlaybackStatus(player.playbackStatus) === 'Paused') ?? null;
}

export function nextPlayerBusName(players = [], currentBusName = '') {
    const usable = listUsablePlayers(players);
    if (usable.length < 2)
        return '';

    const current = String(currentBusName ?? '');
    const index = usable.findIndex(player => player.busName === current);
    const next = usable[(index + 1) % usable.length];
    return next?.busName ?? '';
}

export function normalizeLoopStatus(value) {
    const status = String(value ?? '').trim();
    if (status === 'Track' || status === 'Playlist' || status === 'None')
        return status;
    return 'None';
}

export function nextLoopStatus(value) {
    const status = normalizeLoopStatus(value);
    if (status === 'None')
        return 'Playlist';
    if (status === 'Playlist')
        return 'Track';
    return 'None';
}

export function loopIconName(value) {
    return normalizeLoopStatus(value) === 'Track'
        ? 'media-playlist-repeat-song-symbolic'
        : 'media-playlist-repeat-symbolic';
}

export function seekPositionFromFraction(fraction, length) {
    const duration = parseMediaLength(length);
    if (!duration)
        return 0;
    return Math.round(Math.max(0, Math.min(1, Number(fraction) || 0)) * duration);
}

export function clickFraction(localX, width) {
    const size = Math.max(1, Number(width) || 1);
    return Math.max(0, Math.min(1, (Number(localX) || 0) / size));
}

export function readMprisBoolean(value, fallback = false) {
    if (typeof value === 'boolean')
        return value;
    if (value === null || value === undefined)
        return fallback;
    const unpacked = value?.deep_unpack?.() ?? value;
    if (typeof unpacked === 'boolean')
        return unpacked;
    return fallback;
}

export function shouldShowNowPlaying({enabled = true, player = null} = {}) {
    return Boolean(enabled) && isUsableNowPlayingPlayer(player);
}

export function playbackIconName(status) {
    return normalizePlaybackStatus(status) === 'Playing'
        ? 'media-playback-pause-symbolic'
        : 'media-playback-start-symbolic';
}

export function nowPlayingLabels(player) {
    const metadata = parseMprisMetadata(player?.metadata);
    const identity = String(player?.identity ?? '').trim();
    const safeIdentity = identity && !isRawMprisInstanceName(identity) ? identity : '';
    const artist = metadata.artist && !isRawMprisInstanceName(metadata.artist)
        ? metadata.artist
        : safeIdentity;
    const album = metadata.album && !isRawMprisInstanceName(metadata.album)
        ? metadata.album
        : '';
    return {
        title: metadata.title && !isRawMprisInstanceName(metadata.title)
            ? metadata.title
            : 'Now Playing',
        artist,
        album,
        artUrl: metadata.artUrl,
        length: metadata.length,
        position: Math.max(0, Number(player?.position) || 0),
        status: normalizePlaybackStatus(player?.playbackStatus),
        trackId: metadata.trackId,
        canSeek: Boolean(player?.canSeek),
        canControl: player?.canControl !== false,
        shuffle: Boolean(player?.shuffle),
        loopStatus: normalizeLoopStatus(player?.loopStatus),
        canShuffle: Boolean(player?.canShuffle),
        canLoop: Boolean(player?.canLoop),
    };
}
