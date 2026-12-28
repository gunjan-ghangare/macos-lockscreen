/* macos-lockscreen@gunjan-ghangare
 * One-shot wallpaper sampling for adaptive lock screen contrast.
 * Loads the active image with GdkPixbuf, downsamples once per wallpaper
 * change, and never runs per frame.
 */

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {
    enumerateChildNames,
    deleteFile,
    ensureDirectory,
    fileExists,
    fileIsReadable,
    fileMtime,
    isIoCancelled,
    loadFileText,
    replaceFileBytes,
} from './asyncIo.js';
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
import {loadImagePixels, pixelBufferHasVariance} from './wallpaperDecode.js';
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

async function resolveXmlWallpaper(path, cancellable) {
    const files = extractBackgroundXmlFiles(await loadFileText(path, cancellable));
    for (const file of files) {
        if (await fileIsReadable(file, cancellable))
            return file;
    }
    return '';
}

async function resolveImagePath(path, cancellable) {
    const normalized = pathFromPictureUri(path);
    if (!normalized)
        return '';
    if (normalized.toLowerCase().endsWith('.xml'))
        return resolveXmlWallpaper(normalized, cancellable);
    return (await fileIsReadable(normalized, cancellable)) ? normalized : '';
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

async function loadImageGrid(path, scrim, cancellable) {
    try {
        const pixels = await loadImagePixels(path, cancellable);
        if (!pixels)
            return null;
        return downsampleRgba({
            ...pixels,
            gridWidth: SAMPLE_GRID_WIDTH,
            gridHeight: SAMPLE_GRID_HEIGHT,
            scrim,
        });
    } catch (e) {
        if (!isIoCancelled(e))
            logError(e, `macOS Lock Screen: failed to sample wallpaper ${path}`);
        return null;
    }
}

const FROST_CACHE_PREFIX = 'v4-frost-';

function frostCacheDir() {
    return GLib.build_filenamev([GLib.get_user_cache_dir(), 'macos-lockscreen']);
}

function frostCachePath(source, screenWidth, screenHeight) {
    const safe = String(source ?? 'wallpaper').replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 80);
    return GLib.build_filenamev([
        frostCacheDir(),
        `${FROST_CACHE_PREFIX}${safe}-${screenWidth}x${screenHeight}.png`,
    ]);
}

export async function clearStaleFrostCache(cancellable = null) {
    const dir = frostCacheDir();
    if (!(await fileExists(dir, cancellable)))
        return;

    const names = await enumerateChildNames(dir, cancellable);
    for (const name of names) {
        if (name && (name.startsWith('frost-') || name.startsWith('card-')) &&
            !name.startsWith(FROST_CACHE_PREFIX) && !name.startsWith('v4-card-')) {
            try {
                await deleteFile(GLib.build_filenamev([dir, name]), cancellable);
            } catch (e) {
                if (isIoCancelled(e))
                    return;
            }
        }
    }
}

async function saveRgbaPng(path, pixels, cancellable) {
    await ensureDirectory(GLib.path_get_dirname(path), cancellable);
    const png = encodePngRgba(pixels.width, pixels.height, pixels.buffer);
    await replaceFileBytes(path, png, cancellable);
    return path;
}

export async function resolveWallpaperSampleSource(settings, cancellable = null) {
    const custom = await readWallpaperConfig(settings, cancellable);
    if (custom.active) {
        return {
            path: custom.path,
            fit: custom.fit,
            scrim: custom.scrim,
            color: '',
            source: `custom:${custom.path}:${custom.fit}:${custom.scrim}:${await fileMtime(custom.path, cancellable)}`,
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
    const path = await resolveImagePath(pictureUri, cancellable);
    const options = background?.get_string('picture-options') ?? 'zoom';
    const color = background?.get_string('primary-color') ?? '#1d2430';

    return {
        path,
        fit: backgroundFitFromPictureOptions(options),
        scrim: 0,
        color,
        source: `desktop:${path || color}:${options}:${colorScheme}:${path ? await fileMtime(path, cancellable) : '0'}`,
    };
}

export async function loadWallpaperGrid(settings, cancellable = null) {
    const resolved = await resolveWallpaperSampleSource(settings, cancellable);
    if (cache.key === resolved.source && cache.grid)
        return {grid: cache.grid, fit: cache.fit, source: cache.source};

    let grid = null;
    if (resolved.path)
        grid = await loadImageGrid(resolved.path, resolved.scrim, cancellable);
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

export async function loadFrostedWallpaper(settings, screenWidth, screenHeight, cancellable = null) {
    const resolved = await resolveWallpaperSampleSource(settings, cancellable);
    const width = Math.max(1, Math.round(Number(screenWidth) || 1));
    const height = Math.max(1, Math.round(Number(screenHeight) || 1));
    if (width < 320 || height < 240)
        return {key: '', path: '', frost: null};

    const key = `v4:${resolved.source}:${resolved.fit}:${width}x${height}`;
    if (frostCache.key === key && frostCache.frost &&
        pixelBufferHasVariance(frostCache.frost.buffer, frostCache.frost.stride, frostCache.frost.width, frostCache.frost.height))
        return frostCache;

    try {
        await clearStaleFrostCache(cancellable);
        let source = null;
        if (resolved.path)
            source = await loadImagePixels(resolved.path, cancellable);
        if (!source || !pixelBufferHasVariance(source.buffer, source.stride, source.width, source.height)) {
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
        await saveRgbaPng(path, frosted, cancellable);
        frostCache = {key, path, frost: frosted};
        return frostCache;
    } catch (e) {
        if (!isIoCancelled(e))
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
