/* macos-lockscreen@gunjan-ghangare
 * Decodes a wallpaper file into RGBA pixels with Gdk.TextureDownloader.
 * Kept separate from Shell widgets so the GJS decode path can be tested.
 */

import Gdk from 'gi://Gdk?version=4.0';
import GLib from 'gi://GLib';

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

function downloadTexturePixels(texture) {
    const width = texture.get_width();
    const height = texture.get_height();
    if (width <= 0 || height <= 0)
        return null;

    // GJS rejects TextureDownloader({texture}); the texture must be the
    // constructor argument. Gdk.Texture.download() also does not fill a
    // Uint8Array here, so a failed download used to look like a black image.
    try {
        const downloader = new Gdk.TextureDownloader(texture);
        downloader.set_format(Gdk.MemoryFormat.R8G8B8A8);
        const downloaded = downloader.download_bytes();
        const bytes = Array.isArray(downloaded) ? downloaded[0] : downloaded;
        const stride = Array.isArray(downloaded) ? downloaded[1] : width * 4;
        const data = copyPixelBuffer(bytes?.get_data?.() ?? bytes);
        if (validPixelDownload(data, width, height, stride))
            return {buffer: data, width, height, stride: stride || width * 4, format: 'rgba'};
    } catch (e) {
        reportError(e, 'macOS Lock Screen: TextureDownloader failed');
    }

    return null;
}

export function loadImagePixels(path) {
    try {
        const texture = Gdk.Texture.new_from_filename(path);
        const pixels = downloadTexturePixels(texture);
        if (pixels)
            return pixels;
    } catch (e) {
        reportError(e, `macOS Lock Screen: failed to decode wallpaper ${path}`);
    }

    try {
        const [ok, contents] = GLib.file_get_contents(path);
        if (!ok || !contents)
            return null;
        const texture = Gdk.Texture.new_from_bytes(GLib.Bytes.new(contents));
        return downloadTexturePixels(texture);
    } catch (e) {
        reportError(e, `macOS Lock Screen: failed to decode wallpaper bytes ${path}`);
        return null;
    }
}
