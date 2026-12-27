/* macos-lockscreen@gunjan-ghangare
 * Decodes a wallpaper file into RGBA pixels with GdkPixbuf.
 * Kept separate from Shell widgets so the GJS decode path can be tested.
 * GdkPixbuf is used instead of Gdk so the Shell process stays free of GTK.
 */

import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {isIoCancelled} from './asyncIo.js';

function reportError(error, message) {
    if (typeof logError === 'function')
        logError(error, message);
}

function copyPixelBuffer(data) {
    if (!data)
        return null;
    if (data instanceof Uint8Array)
        return new Uint8Array(data);
    if (typeof data.length === 'number')
        return Uint8Array.from(data);
    return null;
}

export function pixelBufferHasVariance(buffer, stride, width, height) {
    if (!buffer?.length || width <= 0 || height <= 0)
        return false;

    const rowStride = stride || width * 4;
    let min = 255 * 3;
    let max = 0;
    const stepX = Math.max(1, Math.floor(width / 24));
    const stepY = Math.max(1, Math.floor(height / 16));
    for (let y = 0; y < height; y += stepY) {
        for (let x = 0; x < width; x += stepX) {
            const index = y * rowStride + x * 4;
            const value = (buffer[index] ?? 0) + (buffer[index + 1] ?? 0) + (buffer[index + 2] ?? 0);
            min = Math.min(min, value);
            max = Math.max(max, value);
        }
    }
    return max - min >= 12;
}

function validPixelDownload(buffer, width, height, stride) {
    const rowStride = stride || width * 4;
    return Boolean(buffer) &&
        buffer.length >= rowStride * height &&
        pixelBufferHasVariance(buffer, rowStride, width, height);
}

function pixbufToRgba(pixbuf) {
    const width = pixbuf.get_width();
    const height = pixbuf.get_height();
    if (width <= 0 || height <= 0)
        return null;

    const channels = pixbuf.get_n_channels();
    const srcStride = pixbuf.get_rowstride();
    const src = copyPixelBuffer(pixbuf.get_pixels());
    if (!src)
        return null;

    const stride = width * 4;
    const buffer = new Uint8Array(stride * height);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const si = y * srcStride + x * channels;
            const di = y * stride + x * 4;
            buffer[di] = src[si] ?? 0;
            buffer[di + 1] = src[si + 1] ?? 0;
            buffer[di + 2] = src[si + 2] ?? 0;
            buffer[di + 3] = channels >= 4 ? (src[si + 3] ?? 255) : 255;
        }
    }

    if (!validPixelDownload(buffer, width, height, stride))
        return null;

    return {buffer, width, height, stride, format: 'rgba'};
}

function readFileStream(path, cancellable) {
    return new Promise((resolve, reject) => {
        Gio.File.new_for_path(path).read_async(
            GLib.PRIORITY_DEFAULT,
            cancellable,
            (file, result) => {
                try {
                    resolve(file.read_finish(result));
                } catch (e) {
                    reject(e);
                }
            }
        );
    });
}

function loadPixbufFromStream(stream, cancellable) {
    return new Promise((resolve, reject) => {
        GdkPixbuf.Pixbuf.new_from_stream_async(stream, cancellable, (_source, result) => {
            try {
                resolve(GdkPixbuf.Pixbuf.new_from_stream_finish(result));
            } catch (e) {
                reject(e);
            }
        });
    });
}

function closeStream(stream) {
    return new Promise(resolve => {
        if (!stream) {
            resolve();
            return;
        }
        try {
            stream.close_async(GLib.PRIORITY_DEFAULT, null, (source, result) => {
                try {
                    source.close_finish(result);
                } catch {
                    // Stream may already be closed.
                }
                resolve();
            });
        } catch {
            resolve();
        }
    });
}

export async function loadImagePixels(path, cancellable = null) {
    if (!path)
        return null;

    let stream = null;
    try {
        stream = await readFileStream(path, cancellable);
        const pixbuf = await loadPixbufFromStream(stream, cancellable);
        return pixbufToRgba(pixbuf);
    } catch (e) {
        if (!isIoCancelled(e))
            reportError(e, `macOS Lock Screen: failed to decode wallpaper ${path}`);
        return null;
    } finally {
        await closeStream(stream);
    }
}
