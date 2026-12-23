/* macos-lockscreen@gunjan-ghangare
 * Pure helpers for custom lock screen wallpaper settings.
 * Kept free of GI imports so Node can unit-test the validation logic.
 */

export const WALLPAPER_EXTENSIONS = [
    '.png',
    '.jpg',
    '.jpeg',
    '.webp',
    '.bmp',
    '.gif',
];

export const WALLPAPER_FIT_VALUES = ['cover', 'contain'];

export const DEFAULT_WALLPAPER_FIT = 'cover';
export const DEFAULT_WALLPAPER_SCRIM = 0.28;
export const MIN_WALLPAPER_SCRIM = 0;
export const MAX_WALLPAPER_SCRIM = 0.7;

export function normalizeWallpaperPath(path) {
    return String(path ?? '').trim();
}

export function wallpaperExtension(path) {
    const normalized = normalizeWallpaperPath(path).toLowerCase();
    const slash = Math.max(normalized.lastIndexOf('/'), normalized.lastIndexOf('\\'));
    const base = slash >= 0 ? normalized.slice(slash + 1) : normalized;
    const dot = base.lastIndexOf('.');
    return dot >= 0 ? base.slice(dot) : '';
}

export function isSupportedWallpaperPath(path) {
    const normalized = normalizeWallpaperPath(path);
    if (!normalized)
        return false;
    return WALLPAPER_EXTENSIONS.includes(wallpaperExtension(normalized));
}

export function normalizeWallpaperFit(fit) {
    return WALLPAPER_FIT_VALUES.includes(fit) ? fit : DEFAULT_WALLPAPER_FIT;
}

export function backgroundSizeForFit(fit) {
    return normalizeWallpaperFit(fit) === 'contain' ? 'contain' : 'cover';
}

export function clampScrim(value) {
    const number = Number(value);
    if (!Number.isFinite(number))
        return DEFAULT_WALLPAPER_SCRIM;
    return Math.min(MAX_WALLPAPER_SCRIM, Math.max(MIN_WALLPAPER_SCRIM, number));
}

export function wallpaperBasename(path) {
    const normalized = normalizeWallpaperPath(path);
    if (!normalized)
        return '';
    const slash = Math.max(normalized.lastIndexOf('/'), normalized.lastIndexOf('\\'));
    return slash >= 0 ? normalized.slice(slash + 1) : normalized;
}

export function escapeCssUrl(uri) {
    return String(uri ?? '')
        .replace(/\\/g, '\\\\')
        .replace(/"/g, '\\"');
}

export function shouldUseCustomWallpaper({enabled, path, fileExists} = {}) {
    return Boolean(enabled) &&
        isSupportedWallpaperPath(path) &&
        Boolean(fileExists);
}

export function resolveWallpaperConfig({
    enabled = false,
    path = '',
    fit = DEFAULT_WALLPAPER_FIT,
    scrim = DEFAULT_WALLPAPER_SCRIM,
    fileExists = false,
} = {}) {
    const normalizedPath = normalizeWallpaperPath(path);
    const active = shouldUseCustomWallpaper({
        enabled,
        path: normalizedPath,
        fileExists,
    });

    return {
        active,
        path: normalizedPath,
        fit: normalizeWallpaperFit(fit),
        scrim: clampScrim(scrim),
        backgroundSize: backgroundSizeForFit(fit),
        basename: wallpaperBasename(normalizedPath),
    };
}
