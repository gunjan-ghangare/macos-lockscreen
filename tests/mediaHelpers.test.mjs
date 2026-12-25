import assert from 'node:assert/strict';
import test from 'node:test';

import {
    artCacheFileName,
    artCacheStem,
    classifyArtUrl,
    filePathFromArtUrl,
    imageExtensionFromBytes,
    imageExtensionFromMime,
    formatMediaTime,
    isMprisBusName,
    clickFraction,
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
    seekPositionFromFraction,
    shouldReloadAlbumArt,
    shouldShowNowPlaying,
} from '../src/mediaHelpers.js';
import {
    DEFAULT_WIDGET_POSITIONS,
    WIDGET_POSITIONS,
    clampWidgetOffset,
    estimateLaptopLayout,
    normalizeWidgetPosition,
    placeLockWidgets,
    placeWidget,
} from '../src/widgetLayout.js';
import {
    hasRealTrackTitle,
    isRawMprisInstanceName,
    isUsableNowPlayingPlayer,
} from '../src/mediaHelpers.js';

test('detects MPRIS names and parses metadata', () => {
    assert.equal(isMprisBusName('org.mpris.MediaPlayer2.spotify'), true);
    assert.equal(isMprisBusName('org.gnome.Shell'), false);

    const metadata = parseMprisMetadata({
        'xesam:title': 'Nightcall',
        'xesam:artist': ['Kavinsky'],
        'mpris:artUrl': 'https://example.com/cover.jpg',
    });
    assert.equal(metadata.title, 'Nightcall');
    assert.equal(metadata.artist, 'Kavinsky');
    assert.equal(metadata.artUrl, 'https://example.com/cover.jpg');
});

test('classifies album art urls including data URIs and local files', () => {
    assert.equal(classifyArtUrl('file:///tmp/cover.png').kind, 'file');
    assert.equal(classifyArtUrl('file://localhost/tmp/cover.png').kind, 'file');
    assert.equal(classifyArtUrl('https://cdn.example/art.webp').kind, 'remote');
    assert.equal(classifyArtUrl('http://cdn.example/art.jpg').kind, 'remote');
    assert.equal(classifyArtUrl('data:image/png;base64,abcd').kind, 'data');
    assert.equal(classifyArtUrl('/tmp/Cover Art.png').kind, 'file');
    assert.equal(classifyArtUrl('').kind, 'none');
    assert.equal(filePathFromArtUrl('file:///home/gunjan/Cover%20Art.png'), '/home/gunjan/Cover Art.png');
    assert.equal(filePathFromArtUrl('file://localhost/tmp/Cover%20Art.png'), '/tmp/Cover Art.png');
    assert.match(artCacheFileName('https://cdn.example/art.jpg'), /^[0-9a-f]{8}\.jpg$/);
    assert.equal(artCacheFileName('https://i.scdn.co/image/abc', 'png'), `${artCacheStem('https://i.scdn.co/image/abc')}.png`);
});

test('parses data image URIs and detects image bytes', () => {
    const png = parseDataImageUri('data:image/png;base64,iVBORw0KGgo=');
    assert.equal(png.mimeType, 'image/png');
    assert.equal(png.base64, 'iVBORw0KGgo=');
    assert.equal(parseDataImageUri('data:text/plain;base64,abcd'), null);
    assert.equal(imageExtensionFromMime('image/jpeg'), 'jpg');

    assert.equal(imageExtensionFromBytes(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), 'png');
    assert.equal(imageExtensionFromBytes(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0])), 'jpg');
    assert.equal(imageExtensionFromBytes(Uint8Array.from([0x47, 0x49, 0x46, 0x38, 0x39, 0x61])), 'gif');
    assert.equal(imageExtensionFromBytes(Uint8Array.from([
        0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50,
    ])), 'webp');
    assert.equal(imageExtensionFromBytes(Uint8Array.from([0x00, 0x01, 0x02])), '');
});

test('reloads album art when a delayed artUrl arrives or a load failed', () => {
    assert.equal(shouldReloadAlbumArt({
        nextUrl: '',
        loadedUrl: '',
        pendingUrl: '',
        showingArt: false,
    }), false);
    assert.equal(shouldReloadAlbumArt({
        nextUrl: 'https://cdn.example/cover.jpg',
        loadedUrl: '',
        pendingUrl: '',
        showingArt: false,
    }), true);
    assert.equal(shouldReloadAlbumArt({
        nextUrl: 'https://cdn.example/cover.jpg',
        loadedUrl: '',
        pendingUrl: 'https://cdn.example/cover.jpg',
        showingArt: false,
    }), false);
    assert.equal(shouldReloadAlbumArt({
        nextUrl: 'https://cdn.example/cover.jpg',
        loadedUrl: 'https://cdn.example/cover.jpg',
        pendingUrl: '',
        showingArt: true,
    }), false);
    assert.equal(shouldReloadAlbumArt({
        nextUrl: 'https://cdn.example/cover.jpg',
        loadedUrl: 'https://cdn.example/cover.jpg',
        pendingUrl: '',
        showingArt: false,
    }), true);
    assert.equal(shouldReloadAlbumArt({
        nextUrl: 'https://cdn.example/next.jpg',
        loadedUrl: 'https://cdn.example/cover.jpg',
        pendingUrl: '',
        showingArt: true,
    }), true);
    assert.equal(shouldReloadAlbumArt({
        nextUrl: '',
        loadedUrl: 'https://cdn.example/cover.jpg',
        pendingUrl: '',
        showingArt: true,
    }), true);
});

test('picks a playing player and hides when nothing is active', () => {
    const paused = {
        busName: 'org.mpris.MediaPlayer2.vlc',
        playbackStatus: 'Paused',
        identity: 'VLC',
        metadata: {'xesam:title': 'Paused Track'},
    };
    const playing = {
        busName: 'org.mpris.MediaPlayer2.spotify',
        playbackStatus: 'Playing',
        identity: 'Spotify',
        metadata: {'xesam:title': 'Live Track', 'xesam:artist': 'Artist'},
    };

    assert.equal(pickActivePlayer([paused, playing]).busName, playing.busName);
    assert.equal(pickActivePlayer([paused]).busName, paused.busName);
    assert.equal(pickActivePlayer([{playbackStatus: 'Stopped'}]), null);
    assert.equal(shouldShowNowPlaying({enabled: true, player: playing}), true);
    assert.equal(shouldShowNowPlaying({enabled: true, player: null}), false);
    assert.equal(shouldShowNowPlaying({enabled: false, player: playing}), false);
    assert.equal(playbackIconName('Playing'), 'media-playback-pause-symbolic');
    assert.equal(nowPlayingLabels(playing).title, 'Live Track');
});

test('ignores idle KDE Connect players and never shows raw MPRIS instance names', () => {
    const kdeIdle = {
        busName: 'org.mpris.MediaPlayer2.kdeconnect.mpris_363f6abc',
        playbackStatus: 'Paused',
        identity: 'kdeconnect.mpris_363f6abc',
        metadata: {},
    };
    const kdePlayingEmpty = {
        busName: 'org.mpris.MediaPlayer2.kdeconnect.mpris_363f6abc',
        playbackStatus: 'Playing',
        identity: 'kdeconnect.mpris_363f6abc',
        metadata: {'xesam:artist': 'kdeconnect.mpris_363f6abc'},
    };
    const spotify = {
        busName: 'org.mpris.MediaPlayer2.spotify',
        playbackStatus: 'Playing',
        identity: 'Spotify',
        metadata: {'xesam:title': 'Nightcall', 'xesam:artist': 'Kavinsky'},
    };

    assert.equal(isRawMprisInstanceName('kdeconnect.mpris_363f6abc'), true);
    assert.equal(isRawMprisInstanceName('Spotify'), false);
    assert.equal(hasRealTrackTitle(kdeIdle.metadata), false);
    assert.equal(isUsableNowPlayingPlayer(kdeIdle), false);
    assert.equal(isUsableNowPlayingPlayer(kdePlayingEmpty), false);
    assert.equal(isUsableNowPlayingPlayer({
        playbackStatus: 'Playing',
        identity: 'kdeconnect.mpris_363f6abc',
        metadata: {'xesam:title': 'kdeconnect.mpris_363f6abc'},
    }), false);
    assert.equal(pickActivePlayer([kdeIdle, kdePlayingEmpty]), null);
    assert.equal(pickActivePlayer([kdePlayingEmpty, spotify]).busName, spotify.busName);
    assert.equal(shouldShowNowPlaying({enabled: true, player: kdeIdle}), false);
    assert.equal(nowPlayingLabels(kdePlayingEmpty).title, 'Now Playing');
    assert.equal(nowPlayingLabels(kdePlayingEmpty).artist, '');
    assert.equal(nowPlayingLabels({
        identity: 'kdeconnect.mpris_363f6abc',
        metadata: {'xesam:title': 'Nightcall'},
    }).artist, '');
    assert.equal(formatMediaTime(171_000_000), '2:51');
    assert.equal(formatMediaTime(217_000_000), '3:37');
    assert.equal(playbackProgress(171_000_000, 217_000_000) > 0.78, true);
    assert.equal(parseMprisMetadata({
        'xesam:title': 'Die On This Hill',
        'xesam:album': 'Album',
        'mpris:length': 217_000_000,
        'mpris:trackid': '/org/mpris/MediaPlayer2/Track/1',
    }).album, 'Album');
    assert.equal(parseMprisMetadata({
        'mpris:trackid': '/org/mpris/MediaPlayer2/Track/1',
    }).trackId, '/org/mpris/MediaPlayer2/Track/1');
});

test('seeks from progress clicks and cycles loop, shuffle-ready players', () => {
    assert.equal(clickFraction(98, 196), 0.5);
    assert.equal(seekPositionFromFraction(0.5, 200_000_000), 100_000_000);
    assert.equal(nextLoopStatus('None'), 'Playlist');
    assert.equal(nextLoopStatus('Playlist'), 'Track');
    assert.equal(nextLoopStatus('Track'), 'None');
    assert.equal(loopIconName('Track'), 'media-playlist-repeat-song-symbolic');

    const spotify = {
        busName: 'org.mpris.MediaPlayer2.spotify',
        playbackStatus: 'Playing',
        identity: 'Spotify',
        metadata: {'xesam:title': 'Nightcall'},
        canSeek: true,
        canShuffle: true,
        shuffle: true,
        canLoop: true,
        loopStatus: 'Playlist',
    };
    const vlc = {
        busName: 'org.mpris.MediaPlayer2.vlc',
        playbackStatus: 'Paused',
        identity: 'VLC',
        metadata: {'xesam:title': 'Paused Track'},
    };
    assert.equal(listUsablePlayers([spotify, vlc]).length, 2);
    assert.equal(pickActivePlayer([spotify, vlc], vlc.busName).busName, vlc.busName);
    assert.equal(nextPlayerBusName([spotify, vlc], spotify.busName), vlc.busName);
    assert.equal(nowPlayingLabels(spotify).canSeek, true);
    assert.equal(nowPlayingLabels(spotify).shuffle, true);
    assert.equal(nowPlayingLabels(spotify).loopStatus, 'Playlist');
});

test('places every widget preset on screen and clamps offsets', () => {
    assert.equal(normalizeWidgetPosition('nope'), 'center');
    assert.equal(normalizeWidgetPosition('nope', 'bottom-left'), 'bottom-left');
    assert.equal(clampWidgetOffset(-999), -400);
    assert.equal(clampWidgetOffset(999), 400);
    assert.equal(clampWidgetOffset('12.6'), 13);
    assert.equal(DEFAULT_WIDGET_POSITIONS.weather, 'bottom-left');
    assert.equal(DEFAULT_WIDGET_POSITIONS.system, 'center');
    assert.equal(DEFAULT_WIDGET_POSITIONS.nowPlaying, 'center');

    for (const [width, height] of [[1920, 1080], [1366, 768]]) {
        const layout = estimateLaptopLayout(width, height);
        for (const position of WIDGET_POSITIONS) {
            const placed = placeWidget({
                ...layout,
                width: 248,
                height: 132,
                position,
            });
            assert.equal(placed.fitsScreen, true, `${position} ${width}x${height} clips`);
            assert.equal(placed.overlapsUser, false, `${position} overlaps user block`);
            assert.ok(placed.x >= 16);
            assert.ok(placed.y >= 40);
            assert.ok(placed.x + placed.width <= width - 16);
            assert.ok(placed.y + placed.height <= height - 16);
        }

        const nudged = placeWidget({
            ...layout,
            position: 'center',
            width: 248,
            height: 132,
            offsetX: 400,
            offsetY: 400,
        });
        assert.equal(nudged.fitsScreen, true);
        assert.equal(nudged.overlapsUser, false);

        const defaults = placeLockWidgets({
            ...layout,
            weather: {
                visible: true,
                width: layout.weatherWidth,
                height: layout.weatherHeight,
                position: 'bottom-left',
            },
            system: {
                visible: true,
                width: layout.systemWidth,
                height: layout.systemHeight,
                position: 'center',
            },
            nowPlaying: {
                visible: true,
                width: layout.nowPlayingWidth,
                height: layout.nowPlayingHeight,
                position: 'center',
            },
        });
        assert.equal(defaults.weather.fitsScreen, true);
        assert.equal(defaults.system.fitsScreen, true);
        assert.equal(defaults.nowPlaying.fitsScreen, true);
        assert.equal(defaults.weather.overlapsUser, false);
        assert.equal(defaults.system.overlapsUser, false);
        assert.equal(defaults.nowPlaying.overlapsUser, false);
        assert.ok(defaults.weather.x < defaults.system.x);
        assert.ok(defaults.system.y + defaults.system.height <= defaults.nowPlaying.y);
        assert.ok(defaults.system.y >= layout.clockBottom);
        assert.ok(defaults.nowPlaying.y + defaults.nowPlaying.height <= layout.userTop);

        const topLeft = placeWidget({
            ...layout,
            position: 'top-left',
            width: 220,
            height: 120,
        });
        const topRight = placeWidget({
            ...layout,
            position: 'top-right',
            width: 220,
            height: 120,
        });
        assert.ok(topLeft.x < topRight.x);
        assert.equal(topLeft.y, topRight.y);
    }
});
