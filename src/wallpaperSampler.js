/* macos-lockscreen@gunjan-ghangare
 * One-shot wallpaper sampling for adaptive lock screen contrast.
 * Loads the active image with Gdk.Texture, downsamples once per wallpaper
 * change, and never runs per frame.
 */

import Gdk from 'gi://Gdk';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {SETTINGS_KEYS} from './constants.js';
import {
    SAMPLE_GRID_HEIGHT,
    SAMPLE_GRID_WIDTH,
    backgroundFitFromPictureOptions,
    chooseDesktopPictureUri,
    downsampleRgba,
    extractBackgroundXmlFiles,
    pathFromPictureUri,
    solidColorGrid,
} from './adaptiveTheme.js';
import {buildFrostedWallpaper} from './wallpaperBlur.js';
import {encodePngRgba} from './pngEncoder.js';
import {readWallpaperConfig} from './wallpaperRenderer.js';

const DESKTOP_BACKGROUND_SCHEMA = 'org.gnome.desktop.background';
const DESKTOP_INTERFACE_SCHEMA = 'org.gnome.desktop.interface';

let cache = {
    key: '',
    grid: null,
    fit: 'cover',
    source: '',
};

let frostCache = {
    key: '',
    path: '',
    frost: null,
};

function fileMtime(path) {
    try {
        const info = Gio.File.new_for_path(path).query_info(
            'time::modified',
            Gio.FileQueryInfoFlags.NONE,
            null
        );
        return String(info.get_modification_date_time()?.to_unix() ?? 0);
    } catch {
        return '0';
    }
}

function fileIsReadable(path) {
    if (!path)
        return false;
    try {
        return Gio.File.new_for_path(path).query_exists(null);
    } catch {
        return false;
    }
}

function readTextFile(path) {
    try {
        const [ok, contents] = GLib.file_get_contents(path);
        if (!ok || !contents)
            return '';
        return new TextDecoder().decode(contents);
    } catch {
        return '';
    }
}

function resolveXmlWallpaper(path) {
    const files = extractBackgroundXmlFiles(readTextFile(path));
    return files.find(fileIsReadable) ?? '';
}

function resolveImagePath(path) {
    const normalized = pathFromPictureUri(path);
    if (!normalized)
        return '';
    if (normalized.toLowerCase().endsWith('.xml'))
        return resolveXmlWallpaper(normalized);
    return fileIsReadable(normalized) ? normalized : '';
}

function desktopSettings() {
    try {
        return new Gio.Settings({schema_id: DESKTOP_BACKGROUND_SCHEMA});
    } catch {
        return null;
    }
}

function interfaceSettings() {
    try {
        return new Gio.Settings({schema_id: DESKTOP_INTERFACE_SCHEMA});
    } catch {
        return null;
    }
}

function downloadTexturePixels(texture) {
    const width = texture.get_width();
    const height = texture.get_height();
    if (width <= 0 || height <= 0)
        return null;

    try {
        if (Gdk.TextureDownloader) {
            const downloader = new Gdk.TextureDownloader({texture});
            downloader.set_format(Gdk.MemoryFormat.R8G8B8A8);
            const downloaded = downloader.download_bytes();
            const bytes = Array.isArray(downloaded) ? downloaded[0] : downloaded;
            const stride = Array.isArray(downloaded) ? downloaded[1] : width * 4;
            const data = bytes?.get_data?.() ?? bytes;
            if (data)
                return {buffer: data, width, height, stride: stride || width * 4, format: 'rgba'};
        }
    } catch {
        // Fall through to texture.download().
    }

    try {
        const stride = width * 4;
        const data = new Uint8Array(stride * height);
        texture.download(data, stride);
        return {buffer: data, width, height, stride, format: 'bgra'};
    } catch {
        return null;
    }
}

function loadImagePixels(path) {
    const texture = Gdk.Texture.new_from_filename(path);
    return downloadTexturePixels(texture);
}

function loadImageGrid(path, scrim) {
    try {
        const pixels = loadImagePixels(path);
        if (!pixels)
            return null;
        return downsampleRgba({
            ...pixels,
            gridWidth: SAMPLE_GRID_WIDTH,
            gridHeight: SAMPLE_GRID_HEIGHT,
            scrim,
        });
    } catch (e) {
        logError(e, `macOS Lock Screen: failed to sample wallpaper ${path}`);
        return null;
    }
}

function frostCachePath(source, screenWidth, screenHeight) {
    const safe = String(source ?? 'wallpaper').replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 80);
    return GLib.build_filenamev([
        GLib.get_user_cache_dir(),
        'macos-lockscreen',
        `frost-${safe}-${screenWidth}x${screenHeight}.png`,
    ]);
}

function saveRgbaPng(path, pixels) {
    GLib.mkdir_with_parents(GLib.path_get_dirname(path), 0o755);
    try {
        const bytes = GLib.Bytes.new(pixels.buffer);
        let texture = null;
        try {
            texture = new Gdk.MemoryTexture(
                pixels.width,
                pixels.height,
                Gdk.MemoryFormat.R8G8B8A8,
                bytes,
                pixels.stride
            );
        } catch {
            texture = Gdk.MemoryTexture.new(
                pixels.width,
                pixels.height,
                Gdk.MemoryFormat.R8G8B8A8,
                bytes,
                pixels.stride
            );
        }
        texture.save_to_png(path);
        return path;
    } catch {
        GLib.file_set_contents(path, encodePngRgba(pixels.width, pixels.height, pixels.buffer));
        return path;
    }
}

export function resolveWallpaperSampleSource(settings) {
    const custom = readWallpaperConfig(settings);
    if (custom.active) {
        return {
            path: custom.path,
            fit: custom.fit,
            scrim: custom.scrim,
            color: '',
            source: `custom:${custom.path}:${custom.fit}:${custom.scrim}:${fileMtime(custom.path)}`,
        };
    }

    const background = desktopSettings();
    const iface = interfaceSettings();
    const colorScheme = iface?.get_string('color-scheme') ?? '';
    const pictureUri = chooseDesktopPictureUri({
        pictureUri: background?.get_string('picture-uri') ?? '',
        pictureUriDark: background?.get_string('picture-uri-dark') ?? '',
        colorScheme,
    });
    const path = resolveImagePath(pictureUri);
    const options = background?.get_string('picture-options') ?? 'zoom';
    const color = background?.get_string('primary-color') ?? '#1d2430';

    return {
        path,
        fit: backgroundFitFromPictureOptions(options),
        scrim: 0,
        color,
        source: `desktop:${path || color}:${options}:${colorScheme}:${path ? fileMtime(path) : '0'}`,
    };
}

export function loadWallpaperGrid(settings) {
    const resolved = resolveWallpaperSampleSource(settings);
    if (cache.key === resolved.source && cache.grid)
        return {grid: cache.grid, fit: cache.fit, source: cache.source};

    let grid = null;
    if (resolved.path)
        grid = loadImageGrid(resolved.path, resolved.scrim);
    if (!grid)
        grid = solidColorGrid(resolved.color || '#1d2430', resolved.scrim);

    cache = {
        key: resolved.source,
        grid,
        fit: resolved.fit,
        source: resolved.source,
    };
    return {grid, fit: resolved.fit, source: resolved.source};
}

export function loadFrostedWallpaper(settings, screenWidth, screenHeight) {
    const resolved = resolveWallpaperSampleSource(settings);
    const width = Math.max(1, Math.round(Number(screenWidth) || 1));
    const height = Math.max(1, Math.round(Number(screenHeight) || 1));
    const key = `${resolved.source}:${resolved.fit}:${width}x${height}`;
    if (frostCache.key === key && frostCache.frost)
        return frostCache;

    try {
        let source = null;
        if (resolved.path)
            source = loadImagePixels(resolved.path);
        if (!source) {
            const solid = solidColorGrid(resolved.color || '#1d2430', resolved.scrim);
            const buffer = new Uint8Array(solid.width * solid.height * 4);
            solid.pixels.forEach((pixel, index) => {
                buffer[index * 4] = pixel.r;
                buffer[index * 4 + 1] = pixel.g;
                buffer[index * 4 + 2] = pixel.b;
                buffer[index * 4 + 3] = 255;
            });
            source = {
                buffer,
                width: solid.width,
                height: solid.height,
                stride: solid.width * 4,
                format: 'rgba',
            };
        }

        const frosted = buildFrostedWallpaper(source, {
            screenWidth: width,
            screenHeight: height,
            fit: resolved.fit,
            scrim: resolved.scrim,
        });
        const path = frostCachePath(resolved.source, width, height);
        saveRgbaPng(path, frosted);
        frostCache = {key, path, frost: frosted};
        return frostCache;
    } catch (e) {
        logError(e, 'macOS Lock Screen: failed to build the frosted wallpaper');
        return {key: '', path: '', frost: null};
    }
}

export function invalidateWallpaperSampleCache() {
    cache = {key: '', grid: null, fit: 'cover', source: ''};
    frostCache = {key: '', path: '', frost: null};
}

export function watchDesktopBackground(owner, callback) {
    const settings = [];
    const background = desktopSettings();
    const iface = interfaceSettings();
    if (background)
        settings.push(background);
    if (iface)
        settings.push(iface);

    for (const item of settings) {
        try {
            item.connectObject('changed', () => {
                invalidateWallpaperSampleCache();
                callback?.();
            }, owner);
        } catch {
            // Schema may be unavailable in a nested session.
        }
    }

    return settings;
}

export function unwatchDesktopBackground(watchers, owner) {
    for (const item of watchers ?? []) {
        try {
            item.disconnectObject(owner);
        } catch {
            // Settings object may already be gone.
        }
    }
}

export function customWallpaperEnabled(settings) {
    try {
        return Boolean(settings?.get_boolean(SETTINGS_KEYS.customWallpaperEnabled));
    } catch {
        return false;
    }
}
