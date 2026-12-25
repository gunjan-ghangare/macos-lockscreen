/* macos-lockscreen@gunjan-ghangare
 * Bakes a one-shot frosted wallpaper crop into each Liquid Glass card.
 * The blur is computed once per wallpaper load; layout only refreshes the
 * card-sized crops when geometry changes.
 */

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import {GLASS_RADIUS, cardBackgroundCss} from './adaptiveTheme.js';
import {bakeFrostedCard} from './wallpaperBlur.js';
import {encodePngRgba} from './pngEncoder.js';
import {escapeCssUrl} from './wallpaperSettings.js';

function cachePath(name, rect) {
    return GLib.build_filenamev([
        GLib.get_user_cache_dir(),
        'macos-lockscreen',
        `card-v3-${name}-${Math.round(rect.x)}-${Math.round(rect.y)}-${Math.round(rect.width)}x${Math.round(rect.height)}.png`,
    ]);
}

function writePng(path, pixels) {
    GLib.mkdir_with_parents(GLib.path_get_dirname(path), 0o755);
    const png = encodePngRgba(pixels.width, pixels.height, pixels.buffer);
    GLib.file_set_contents(path, png);
    return path;
}

function parseTint(css) {
    const match = String(css ?? '').match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([0-9.]+))?/);
    if (!match)
        return {r: 255, g: 255, b: 255, a: 0.17};
    return {
        r: Number(match[1]),
        g: Number(match[2]),
        b: Number(match[3]),
        a: Math.max(0.14, Math.min(0.20, Number(match[4] ?? 0.17))),
    };
}

export class GlassBackdrop {
    constructor() {
        this._frost = null;
        this._screenWidth = 0;
        this._screenHeight = 0;
        this._uris = {};
    }

    get actors() {
        return {};
    }

    attach(_mainBox) {
        this._uris = {};
    }

    detach() {
        this._frost = null;
        this._uris = {};
    }

    setFrost(frost, screenWidth, screenHeight) {
        this._frost = frost;
        this._screenWidth = Math.max(1, Math.round(screenWidth) || 1);
        this._screenHeight = Math.max(1, Math.round(screenHeight) || 1);
        this._uris = {};
    }

    cardImageUri(name, rect, theme, radius = GLASS_RADIUS) {
        if (!this._frost?.buffer || !rect || rect.width <= 0 || rect.height <= 0)
            return '';

        const key = `${name}:${Math.round(rect.x)}:${Math.round(rect.y)}:${Math.round(rect.width)}x${Math.round(rect.height)}:${theme?.frost}:${theme?.strength}`;
        if (this._uris[key])
            return this._uris[key];

        try {
            const baked = bakeFrostedCard({
                frost: this._frost,
                screenWidth: this._screenWidth,
                screenHeight: this._screenHeight,
                rect,
                radius,
                tint: parseTint(cardBackgroundCss(theme)),
            });
            const path = writePng(cachePath(name, rect), baked);
            const uri = escapeCssUrl(Gio.File.new_for_path(path).get_uri());
            this._uris[key] = uri;
            return uri;
        } catch (e) {
            logError(e, `macOS Lock Screen: failed to bake frosted ${name} card`);
            return '';
        }
    }
}
