import assert from 'node:assert/strict';
import test from 'node:test';

import {
    CLOCK_SIZE_MAX,
    CLOCK_SIZE_MIN,
    DEFAULT_CLOCK_SIZE,
    PREVIOUS_CLOCK_SIZE,
    clockBlockHeight,
    clockDateSizeForScreen,
    clockFontSizeForScreen,
    normalizeClockSize,
} from '../src/clockSettings.js';
import {estimateLaptopLayout, placeLockWidgets, resolveLockScreenSize} from '../src/widgetLayout.js';

test('defaults the clock larger than the previous 108px size and clamps prefs', () => {
    assert.equal(DEFAULT_CLOCK_SIZE, 128);
    assert.ok(DEFAULT_CLOCK_SIZE >= Math.round(PREVIOUS_CLOCK_SIZE * 1.15));
    assert.ok(DEFAULT_CLOCK_SIZE <= Math.round(PREVIOUS_CLOCK_SIZE * 1.20));
    assert.equal(normalizeClockSize(undefined), DEFAULT_CLOCK_SIZE);
    assert.equal(normalizeClockSize('140.4'), 140);
    assert.equal(normalizeClockSize(12), CLOCK_SIZE_MIN);
    assert.equal(normalizeClockSize(999), CLOCK_SIZE_MAX);
});

test('fits the preferred clock size to the screen without dropping below the minimum', () => {
    assert.equal(clockFontSizeForScreen(128, 1080), 128);
    assert.equal(clockFontSizeForScreen(128, 1440), 128);
    assert.ok(clockFontSizeForScreen(128, 768) > 92);
    assert.ok(clockFontSizeForScreen(128, 768) <= Math.round(768 * 0.145));
    assert.equal(clockFontSizeForScreen(160, 600), Math.round(600 * 0.145));
    assert.equal(clockDateSizeForScreen(1080, 128) >= 18, true);
    assert.equal(clockBlockHeight(128), 160);
});

test('keeps the larger default clock clear of the center widgets', () => {
    for (const [width, height] of [[1920, 1080], [1366, 768]]) {
        const layout = estimateLaptopLayout(width, height);
        const placed = placeLockWidgets({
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
        assert.ok(layout.clockBottom > layout.clockTop);
        assert.ok(placed.system.y >= layout.clockBottom);
        assert.ok(placed.nowPlaying.y + placed.nowPlaying.height <= layout.userTop);
        assert.equal(placed.system.overlapsClock, false);
        assert.equal(placed.nowPlaying.overlapsClock, false);
    }
});

test('lock screen layout prefers the logical monitor size over a transient allocation', () => {
    assert.deepEqual(
        resolveLockScreenSize({
            boxWidth: 1920,
            boxHeight: 1080,
            monitorWidth: 1536,
            monitorHeight: 864,
        }),
        {width: 1536, height: 864}
    );
    assert.deepEqual(
        resolveLockScreenSize({boxWidth: 1536, boxHeight: 864}),
        {width: 1536, height: 864}
    );
});
