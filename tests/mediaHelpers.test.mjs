import assert from 'node:assert/strict';
import test from 'node:test';

import {
    artCacheFileName,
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
} from '../src/mediaHelpers.js';
import {
    estimateLaptopLayout,
    placeWidgetRow,
} from '../src/widgetLayout.js';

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

test('places the widget row between the clock and user block on laptop screens', () => {
    for (const [width, height] of [[1920, 1080], [1366, 768]]) {
        const layout = estimateLaptopLayout(width, height);
        const placed = placeWidgetRow(layout);
        assert.equal(placed.overlapsClock, false, `${width}x${height} overlaps clock`);
        assert.equal(placed.overlapsUser, false, `${width}x${height} overlaps user block`);
        assert.equal(placed.fitsScreen, true, `${width}x${height} leaves the screen`);
        assert.ok(placed.y > layout.clockBottom);
        assert.ok(placed.y + placed.height < layout.userTop);
    }
});
