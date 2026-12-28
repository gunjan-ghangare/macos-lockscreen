/* macos-lockscreen@gunjan-ghangare
 * Bakes a one-shot frosted wallpaper crop into each Liquid Glass card.
 * The blur is computed once per wallpaper load; layout only refreshes the
 * card-sized crops when geometry changes.
 */

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {ensureDirectory, isIoCancelled, replaceFileBytes} from './asyncIo.js';
import {GLASS_RADIUS, cardBackgroundCss} from './adaptiveTheme.js';
import {bakeFrostedCard} from './wallpaperBlur.js';
import {encodePngRgba} from './pngEncoder.js';
import {escapeCssUrl} from './wallpaperSettings.js';

function cachePath(name, rect) {
    return GLib.build_filenamev([
        GLib.get_user_cache_dir(),
        'macos-lockscreen',
        `v4-card-${name}-${Math.round(rect.x)}-${Math.round(rect.y)}-${Math.round(rect.width)}x${Math.round(rect.height)}.png`,
    ]);
}

async function writePng(path, pixels, cancellable) {
    await ensureDirectory(GLib.path_get_dirname(path), cancellable);
    const png = encodePngRgba(pixels.width, pixels.height, pixels.buffer);
    await replaceFileBytes(path, png, cancellable);
    return path;
}

function parseTint(css) {
    const match = String(css ?? '').match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([0-9.]+))?/);
    if (!match)
        return {r: 12, g: 18, b: 16, a: 0.22};
    return {
        r: Number(match[1]),
        g: Number(match[2]),
        b: Number(match[3]),
        a: Math.max(0.10, Math.min(0.26, Number(match[4] ?? 0.22))),
    };
}

export class GlassBackdrop {
    constructor() {
        this._frost = null;
        this._screenWidth = 0;
        this._screenHeight = 0;
        this._uris = {};
        this._generation = 0;
    }

    get actors() {
        return {};
    }

    attach(_mainBox) {
        this._uris = {};
    }

    detach() {
        this._generation += 1;
        this._frost = null;
        this._uris = {};
    }

    setFrost(frost, screenWidth, screenHeight) {
        this._frost = frost;
        this._screenWidth = Math.max(1, Math.round(screenWidth) || 1);
        this._screenHeight = Math.max(1, Math.round(screenHeight) || 1);
        this._uris = {};
    }

    async cardImageUri(name, rect, theme, radius = GLASS_RADIUS, cancellable = null) {
        if (!this._frost?.buffer || !rect || rect.width <= 0 || rect.height <= 0)
            return '';

        const key = `${name}:${Math.round(rect.x)}:${Math.round(rect.y)}:${Math.round(rect.width)}x${Math.round(rect.height)}:${theme?.frost}:${theme?.strength}`;
        if (this._uris[key])
            return this._uris[key];

        const generation = this._generation;
        try {
            const baked = bakeFrostedCard({
                frost: this._frost,
                screenWidth: this._screenWidth,
                screenHeight: this._screenHeight,
                rect,
                radius,
                tint: parseTint(cardBackgroundCss(theme)),
            });
            const path = await writePng(cachePath(name, rect), baked, cancellable);
            if (generation !== this._generation)
                return '';
            const uri = escapeCssUrl(Gio.File.new_for_path(path).get_uri());
            this._uris[key] = uri;
            return uri;
        } catch (e) {
            if (!isIoCancelled(e))
                logError(e, `macOS Lock Screen: failed to bake frosted ${name} card`);
            return '';
        }
    }
}
