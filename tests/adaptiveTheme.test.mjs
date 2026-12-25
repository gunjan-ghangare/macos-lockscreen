import assert from 'node:assert/strict';
import test from 'node:test';

import {
    FROST_DARK,
    FROST_LIGHT,
    INK_DARK,
    INK_LIGHT,
    STRENGTH_STRONG,
    backgroundFitFromPictureOptions,
    chooseContrastTheme,
    chooseDesktopPictureUri,
    downsampleRgba,
    extractBackgroundXmlFiles,
    mapScreenRectToImage,
    parseCssColor,
    pathFromPictureUri,
    relativeLuminance,
    sampleRegion,
    solidColorGrid,
    widgetSurfaceStyle,
    glassGradientCss,
    glassBorderSides,
} from '../src/adaptiveTheme.js';

function rgbaBuffer(width, height, fill) {
    const buffer = new Uint8Array(width * height * 4);
    for (let i = 0; i < width * height; i++) {
        buffer[i * 4] = fill[0];
        buffer[i * 4 + 1] = fill[1];
        buffer[i * 4 + 2] = fill[2];
        buffer[i * 4 + 3] = 255;
    }
    return buffer;
}

test('computes relative luminance and parses wallpaper colors', () => {
    assert.ok(relativeLuminance(255, 255, 255) > 0.95);
    assert.ok(relativeLuminance(0, 0, 0) < 0.02);
    assert.deepEqual(parseCssColor('#5e81a8'), {r: 94, g: 129, b: 168});
    assert.equal(pathFromPictureUri('file:///home/gunjan/Wallpapers/lock%20screen.png'), '/home/gunjan/Wallpapers/lock screen.png');
    assert.equal(backgroundFitFromPictureOptions('scaled'), 'contain');
    assert.equal(backgroundFitFromPictureOptions('zoom'), 'cover');
    assert.equal(chooseDesktopPictureUri({
        pictureUri: 'file:///light.jpg',
        pictureUriDark: 'file:///dark.jpg',
        colorScheme: 'prefer-dark',
    }), 'file:///dark.jpg');
});

test('extracts slideshow files from GNOME background XML', () => {
    const xml = `
      <background>
        <static><file>/usr/share/backgrounds/gnome/adwaita-l.jpg</file></static>
        <static><file>/usr/share/backgrounds/gnome/adwaita-d.jpg</file></static>
      </background>
    `;
    assert.deepEqual(extractBackgroundXmlFiles(xml), [
        '/usr/share/backgrounds/gnome/adwaita-l.jpg',
        '/usr/share/backgrounds/gnome/adwaita-d.jpg',
    ]);
});

test('maps cover and contain widget rects onto the wallpaper image', () => {
    const cover = mapScreenRectToImage({
        screenWidth: 1920,
        screenHeight: 1080,
        imageWidth: 1920,
        imageHeight: 1280,
        rect: {x: 0, y: 800, width: 240, height: 240},
        fit: 'cover',
    });
    assert.ok(cover.y > 0);
    assert.equal(cover.letterbox, false);

    const contain = mapScreenRectToImage({
        screenWidth: 1920,
        screenHeight: 1080,
        imageWidth: 800,
        imageHeight: 800,
        rect: {x: 0, y: 0, width: 40, height: 40},
        fit: 'contain',
    });
    assert.equal(contain.letterbox, true);
});

test('samples a downscaled grid and chooses readable frost themes', () => {
    const dark = downsampleRgba({
        buffer: rgbaBuffer(16, 10, [12, 18, 24]),
        width: 16,
        height: 10,
        gridWidth: 8,
        gridHeight: 5,
    });
    const darkStats = sampleRegion(dark, {x: 0, y: 0, width: 16, height: 10});
    const darkTheme = chooseContrastTheme(darkStats, {surface: true});
    assert.equal(darkTheme.ink, INK_LIGHT);
    assert.equal(darkTheme.frost, FROST_DARK);

    const bright = downsampleRgba({
        buffer: rgbaBuffer(16, 10, [245, 246, 248]),
        width: 16,
        height: 10,
        gridWidth: 8,
        gridHeight: 5,
    });
    const brightTheme = chooseContrastTheme(
        sampleRegion(bright, {x: 0, y: 0, width: 16, height: 10}),
        {surface: false}
    );
    assert.equal(brightTheme.ink, INK_DARK);
    assert.equal(brightTheme.frost, FROST_LIGHT);
    assert.equal(brightTheme.strength, STRENGTH_STRONG);

    const busyBuffer = rgbaBuffer(16, 10, [20, 80, 24]);
    for (let y = 0; y < 10; y++) {
        for (let x = 0; x < 8; x++) {
            const i = y * 16 + x;
            busyBuffer[i * 4] = 240;
            busyBuffer[i * 4 + 1] = 240;
            busyBuffer[i * 4 + 2] = 240;
        }
    }
    const busy = downsampleRgba({
        buffer: busyBuffer,
        width: 16,
        height: 10,
        gridWidth: 8,
        gridHeight: 5,
    });
    const busyTheme = chooseContrastTheme(
        sampleRegion(busy, {x: 0, y: 0, width: 16, height: 10}),
        {surface: true}
    );
    assert.equal(busyTheme.busy, true);
    assert.equal(busyTheme.frost, FROST_DARK);
    assert.equal(busyTheme.strength, STRENGTH_STRONG);
    const glass = widgetSurfaceStyle(busyTheme);
    assert.match(glass, /background-color:/);
    assert.match(glass, /background-gradient-start:/);
    assert.match(glass, /background-gradient-end:/);
    assert.match(glass, /border-top: 1px solid rgba\(255, 255, 255/);
    assert.match(glass, /border-radius: 26px/);
    assert.match(glass, /box-shadow: 0 8px 16px/);
    assert.ok(glassGradientCss(busyTheme).start);
    assert.ok(glassBorderSides(busyTheme).top);

    const solid = sampleRegion(solidColorGrid('#ffffff'), null);
    assert.ok(solid.luminance > 0.9);
});
