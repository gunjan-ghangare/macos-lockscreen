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
    };
}

export function classifyArtUrl(url) {
    const value = String(url ?? '').trim();
    if (!value)
        return {kind: 'none', url: ''};
    if (value.startsWith('file://'))
        return {kind: 'file', url: value};
    if (value.startsWith('http://') || value.startsWith('https://'))
        return {kind: 'remote', url: value};
    if (value.startsWith('/'))
        return {kind: 'file', url: `file://${value}`};
    return {kind: 'unknown', url: value};
}

export function filePathFromArtUrl(url) {
    const classified = classifyArtUrl(url);
    if (classified.kind !== 'file')
        return '';

    try {
        return decodeURIComponent(classified.url.replace(/^file:\/\//, ''));
    } catch {
        return classified.url.replace(/^file:\/\//, '');
    }
}

export function artCacheFileName(url) {
    const value = String(url ?? '');
    let hash = 2166136261;
    for (let i = 0; i < value.length; i++) {
        hash ^= value.charCodeAt(i);
        hash = Math.imul(hash, 16777619);
    }
    const hex = (hash >>> 0).toString(16).padStart(8, '0');
    const extMatch = value.toLowerCase().match(/\.(png|jpe?g|webp|gif|bmp)(?:$|\?)/);
    const ext = extMatch ? extMatch[1].replace('jpeg', 'jpg') : 'img';
    return `${hex}.${ext}`;
}

export function normalizePlaybackStatus(status) {
    const value = String(status ?? '').trim();
    if (value === 'Playing' || value === 'Paused' || value === 'Stopped')
        return value;
    return 'Stopped';
}

export function pickActivePlayer(players = []) {
    const list = Array.isArray(players) ? players.filter(Boolean) : [];
    const playing = list.find(player => normalizePlaybackStatus(player.playbackStatus) === 'Playing');
    if (playing)
        return playing;

    const paused = list.find(player => {
        if (normalizePlaybackStatus(player.playbackStatus) !== 'Paused')
            return false;
        const metadata = parseMprisMetadata(player.metadata);
        return Boolean(metadata.title || metadata.artist || player.identity);
    });
    return paused ?? null;
}

export function shouldShowNowPlaying({enabled = true, player = null} = {}) {
    if (!enabled || !player)
        return false;
    const status = normalizePlaybackStatus(player.playbackStatus);
    return status === 'Playing' || status === 'Paused';
}

export function playbackIconName(status) {
    return normalizePlaybackStatus(status) === 'Playing'
        ? 'media-playback-pause-symbolic'
        : 'media-playback-start-symbolic';
}

export function nowPlayingLabels(player) {
    const metadata = parseMprisMetadata(player?.metadata);
    return {
        title: metadata.title || player?.identity || 'Now Playing',
        artist: metadata.artist || player?.identity || '',
        artUrl: metadata.artUrl,
        status: normalizePlaybackStatus(player?.playbackStatus),
    };
}
