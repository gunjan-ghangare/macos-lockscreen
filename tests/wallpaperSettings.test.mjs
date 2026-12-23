import assert from 'node:assert/strict';
import test from 'node:test';

import {
    backgroundSizeForFit,
    clampScrim,
    escapeCssUrl,
    isSupportedWallpaperPath,
    normalizeWallpaperFit,
    resolveWallpaperConfig,
    shouldUseCustomWallpaper,
    wallpaperBasename,
    wallpaperExtension,
} from '../src/wallpaperSettings.js';

test('accepts common image extensions and rejects others', () => {
    assert.equal(isSupportedWallpaperPath('/home/gunjan/Pictures/lock.PNG'), true);
    assert.equal(isSupportedWallpaperPath('/tmp/photo.jpeg'), true);
    assert.equal(isSupportedWallpaperPath('/tmp/photo.webp'), true);
    assert.equal(isSupportedWallpaperPath('/tmp/notes.txt'), false);
    assert.equal(isSupportedWallpaperPath(''), false);
    assert.equal(wallpaperExtension('/tmp/My Photo.JPG'), '.jpg');
});

test('falls back when wallpaper is disabled, missing, or unsupported', () => {
    assert.equal(shouldUseCustomWallpaper({
        enabled: true,
        path: '/tmp/lock.png',
        fileExists: true,
    }), true);
    assert.equal(shouldUseCustomWallpaper({
        enabled: false,
        path: '/tmp/lock.png',
        fileExists: true,
    }), false);
    assert.equal(shouldUseCustomWallpaper({
        enabled: true,
        path: '/tmp/lock.png',
        fileExists: false,
    }), false);
    assert.equal(shouldUseCustomWallpaper({
        enabled: true,
        path: '/tmp/lock.txt',
        fileExists: true,
    }), false);
    assert.equal(shouldUseCustomWallpaper({
        enabled: true,
        path: '   ',
        fileExists: true,
    }), false);
});

test('normalizes fit, scrim, and resolved config', () => {
    assert.equal(normalizeWallpaperFit('contain'), 'contain');
    assert.equal(normalizeWallpaperFit('stretch'), 'cover');
    assert.equal(backgroundSizeForFit('contain'), 'contain');
    assert.equal(backgroundSizeForFit('cover'), 'cover');
    assert.equal(clampScrim(-1), 0);
    assert.equal(clampScrim(2), 0.7);
    assert.equal(clampScrim('nope'), 0.28);

    const active = resolveWallpaperConfig({
        enabled: true,
        path: '  /home/gunjan/Wallpapers/desk.webp  ',
        fit: 'contain',
        scrim: 0.4,
        fileExists: true,
    });
    assert.equal(active.active, true);
    assert.equal(active.path, '/home/gunjan/Wallpapers/desk.webp');
    assert.equal(active.backgroundSize, 'contain');
    assert.equal(active.basename, 'desk.webp');

    const fallback = resolveWallpaperConfig({
        enabled: true,
        path: '/missing/lock.png',
        fileExists: false,
    });
    assert.equal(fallback.active, false);
});

test('escapes CSS urls and extracts basenames', () => {
    assert.equal(wallpaperBasename('/home/gunjan/lock.png'), 'lock.png');
    assert.equal(escapeCssUrl('file:///tmp/a"b.png'), 'file:///tmp/a\\"b.png');
});
