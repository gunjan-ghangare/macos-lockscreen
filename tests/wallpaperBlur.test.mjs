import assert from 'node:assert/strict';
import test from 'node:test';

import {
    bakeFrostedCard,
    boxBlurRgba,
    buildFrostedWallpaper,
    downscaleRgba,
    frostBlurChangesSharpPixels,
} from '../src/wallpaperBlur.js';
import {encodePngRgba} from '../src/pngEncoder.js';

function solid(width, height, rgb) {
    const buffer = new Uint8Array(width * height * 4);
    for (let i = 0; i < width * height; i++) {
        buffer[i * 4] = rgb[0];
        buffer[i * 4 + 1] = rgb[1];
        buffer[i * 4 + 2] = rgb[2];
        buffer[i * 4 + 3] = 255;
    }
    return buffer;
}

test('downscales and blurs a sharp checkerboard into a softer frost buffer', () => {
    const width = 32;
    const height = 24;
    const buffer = solid(width, height, [20, 80, 24]);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            if ((x + y) % 2 === 0) {
                const i = (y * width + x) * 4;
                buffer[i] = 240;
                buffer[i + 1] = 240;
                buffer[i + 2] = 240;
            }
        }
    }

    const small = downscaleRgba({buffer, width, height, factor: 4});
    assert.equal(small.width, 8);
    assert.equal(small.height, 6);

    const blurred = boxBlurRgba(buffer, width, height, 2, 3);
    assert.equal(blurred.length, buffer.length);
    assert.equal(frostBlurChangesSharpPixels(buffer, blurred), true);

    const frosted = buildFrostedWallpaper(
        {buffer, width, height, stride: width * 4, format: 'rgba'},
        {screenWidth: 32, screenHeight: 24, fit: 'cover', factor: 4}
    );
    assert.equal(frosted.width, 8);
    assert.equal(frosted.height, 6);
    assert.equal(frosted.screenWidth, 32);
    assert.equal(frosted.screenHeight, 24);

    const card = bakeFrostedCard({
        frost: frosted,
        screenWidth: 32,
        screenHeight: 24,
        rect: {x: 4, y: 4, width: 12, height: 10},
        radius: 3,
        tint: {r: 18, g: 22, b: 28, a: 0.55},
    });
    assert.equal(card.width, 12);
    assert.equal(card.height, 10);
    assert.ok(card.buffer[3] < 40);
    assert.ok(card.buffer[(5 * 12 + 6) * 4 + 3] > 200);

    const png = encodePngRgba(card.width, card.height, card.buffer);
    assert.equal(png[0], 137);
    assert.equal(png[1], 80);
    assert.equal(png[2], 78);
    assert.equal(png[3], 71);
});
