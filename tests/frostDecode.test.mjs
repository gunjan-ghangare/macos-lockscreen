import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, readFileSync, statSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import test from 'node:test';

import {buildFrostedWallpaper, pixelVariance} from '../src/wallpaperBlur.js';
import {encodePngRgba} from '../src/pngEncoder.js';

const SRC = fileURLToPath(new URL('../src', import.meta.url));

function colorfulBuffer(width, height) {
    const buffer = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const i = (y * width + x) * 4;
            buffer[i] = (x * 7) % 256;
            buffer[i + 1] = (y * 11) % 256;
            buffer[i + 2] = (x * 3 + y * 5) % 256;
            buffer[i + 3] = 255;
        }
    }
    return buffer;
}

test('frost pipeline writes a non-blank PNG with real color variance', () => {
    const width = 64;
    const height = 48;
    const frost = buildFrostedWallpaper(
        {buffer: colorfulBuffer(width, height), width, height, stride: width * 4, format: 'rgba'},
        {screenWidth: width, screenHeight: height, fit: 'cover', factor: 4}
    );
    assert.ok(pixelVariance(frost.buffer, frost.stride, frost.width, frost.height) > 12);

    const png = encodePngRgba(frost.width, frost.height, frost.buffer);
    const dir = mkdtempSync(join(tmpdir(), 'macos-lockscreen-frost-'));
    const path = join(dir, 'frost.png');
    writeFileSync(path, png);
    assert.ok(statSync(path).size > 256);
});

test('gjs decodes a JPEG and writes a non-blank frosted wallpaper PNG', t => {
    const gjs = spawnSync('gjs', ['--version'], {encoding: 'utf8'});
    if (gjs.status !== 0) {
        t.skip('gjs is not installed');
        return;
    }

    const dir = mkdtempSync(join(tmpdir(), 'macos-lockscreen-gjs-'));
    const jpeg = join(dir, 'wall.jpg');
    const frostPng = join(dir, 'pipeline-frost.png');
    const made = spawnSync('ffmpeg', [
        '-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=1',
        '-frames:v', '1', jpeg,
    ], {encoding: 'utf8'});
    if (made.status !== 0) {
        t.skip('ffmpeg is not available to create a JPEG fixture');
        return;
    }

    const pipeline = join(dir, 'pipeline.js');
    writeFileSync(pipeline, `
globalThis.logError = (error, message) => { print(message || error); };
const {loadImagePixels} = await import(${JSON.stringify(pathToFileURL(join(SRC, 'wallpaperDecode.js')).href)});
const {buildFrostedWallpaper} = await import(${JSON.stringify(pathToFileURL(join(SRC, 'wallpaperBlur.js')).href)});
const {encodePngRgba} = await import(${JSON.stringify(pathToFileURL(join(SRC, 'pngEncoder.js')).href)});
const GLib = (await import('gi://GLib')).default;
const pixels = await loadImagePixels(${JSON.stringify(jpeg)});
if (!pixels)
  throw new Error('loadImagePixels returned null');
const frost = buildFrostedWallpaper(pixels, {screenWidth: 1920, screenHeight: 1080, fit: 'cover'});
const png = encodePngRgba(frost.width, frost.height, frost.buffer);
GLib.file_set_contents(${JSON.stringify(frostPng)}, png);
let min = 765, max = 0;
for (let i = 0; i < frost.buffer.length; i += 64) {
  const value = frost.buffer[i] + frost.buffer[i + 1] + frost.buffer[i + 2];
  min = Math.min(min, value);
  max = Math.max(max, value);
}
print(JSON.stringify({width: frost.width, height: frost.height, bytes: png.length, variance: max - min, source: pixels.width + 'x' + pixels.height}));
`);

    const pipelineRun = spawnSync('gjs', ['-m', pipeline], {encoding: 'utf8'});
    assert.equal(pipelineRun.status, 0, pipelineRun.stderr || pipelineRun.stdout);
    const frostInfo = JSON.parse(pipelineRun.stdout.trim().split('\n').pop());
    assert.equal(frostInfo.source, '640x360');
    assert.ok(frostInfo.width > 100);
    assert.ok(frostInfo.height > 100);
    assert.ok(frostInfo.variance >= 12);
    assert.ok(frostInfo.bytes > 1000);
    assert.ok(statSync(frostPng).size > 1000);
    assert.deepEqual([...readFileSync(frostPng).subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
});
