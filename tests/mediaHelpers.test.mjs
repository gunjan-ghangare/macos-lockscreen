import assert from 'node:assert/strict';
import test from 'node:test';

import {
    artCacheFileName,
    classifyArtUrl,
    filePathFromArtUrl,
    isMprisBusName,
    nowPlayingLabels,
    parseMprisMetadata,
    pickActivePlayer,
    playbackIconName,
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

test('classifies album art urls and cache names', () => {
    assert.equal(classifyArtUrl('file:///tmp/cover.png').kind, 'file');
    assert.equal(classifyArtUrl('https://cdn.example/art.webp').kind, 'remote');
    assert.equal(classifyArtUrl('').kind, 'none');
    assert.equal(filePathFromArtUrl('file:///home/gunjan/Cover%20Art.png'), '/home/gunjan/Cover Art.png');
    assert.match(artCacheFileName('https://cdn.example/art.jpg'), /^[0-9a-f]{8}\.jpg$/);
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
