/* macos-lockscreen@gunjan-ghangare
 * Lightweight custom lock screen wallpaper overlays.
 * Uses a static St background image plus an optional scrim. No blur or
 * per-frame effects. Overlays live in their own group so GNOME background
 * actor swaps cannot cover the chosen image.
 */

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import St from 'gi://St';

import {fileIsReadable, isIoCancelled} from './asyncIo.js';
import {SETTINGS_KEYS} from './constants.js';
import {
    escapeCssUrl,
    resolveWallpaperConfig,
} from './wallpaperSettings.js';

const GROUP_NAME = 'macosLockScreenWallpaperGroup';
const GROUP_CLASS = 'macos-lockscreen-wallpaper-group';
const WALLPAPER_CLASS = 'macos-lockscreen-wallpaper';
const SCRIM_CLASS = 'macos-lockscreen-wallpaper-scrim';

export async function readWallpaperConfig(settings, cancellable = null) {
    if (!settings) {
        return resolveWallpaperConfig({
            enabled: false,
            fileExists: false,
        });
    }

    const path = settings.get_string(SETTINGS_KEYS.customWallpaperPath);
    return resolveWallpaperConfig({
        enabled: settings.get_boolean(SETTINGS_KEYS.customWallpaperEnabled),
        path,
        fit: settings.get_string(SETTINGS_KEYS.customWallpaperFit),
        scrim: settings.get_double(SETTINGS_KEYS.customWallpaperScrim),
        fileExists: await fileIsReadable(path.trim(), cancellable),
    });
}

function wallpaperUri(path) {
    try {
        return Gio.File.new_for_path(path).get_uri();
    } catch {
        return `file://${path}`;
    }
}

function destroyActor(actor) {
    try {
        actor?.destroy();
    } catch {
        // Actor may already be destroyed with the unlock dialog.
    }
}

function findWallpaperGroup(dialog) {
    if (!dialog)
        return null;

    try {
        for (const child of dialog.get_children()) {
            if (child.name === GROUP_NAME ||
                child.has_style_class_name?.(GROUP_CLASS))
                return child;
        }
    } catch {
        // Dialog may already be destroyed.
    }

    return null;
}

function clearBackgroundWidgetOverlays(dialog) {
    if (!dialog?._backgroundGroup)
        return;

    for (const widget of dialog._backgroundGroup) {
        try {
            for (const child of [...widget.get_children()]) {
                if (child.has_style_class_name?.(WALLPAPER_CLASS) ||
                    child.has_style_class_name?.(SCRIM_CLASS))
                    destroyActor(child);
            }
        } catch {
            // Background widget may already be destroyed.
        }
    }
}

export function clearLockScreenWallpaper(dialog) {
    destroyActor(findWallpaperGroup(dialog));
    clearBackgroundWidgetOverlays(dialog);
}

function syncMonitorOverlay(overlay, widget) {
    try {
        overlay.set_position(
            Math.round(widget.x || 0),
            Math.round(widget.y || 0)
        );
        overlay.set_size(
            Math.max(0, Math.round(widget.width || widget.get_width?.() || 0)),
            Math.max(0, Math.round(widget.height || widget.get_height?.() || 0))
        );
    } catch {
        // Monitor widget or overlay may already be destroyed.
    }
}

function addMonitorWallpaper(group, widget, config) {
    const overlay = new St.Widget({
        style_class: WALLPAPER_CLASS,
        reactive: false,
        clip_to_allocation: true,
        layout_manager: new Clutter.BinLayout(),
    });
    overlay.style = [
        `background-image: url("${escapeCssUrl(wallpaperUri(config.path))}")`,
        `background-size: ${config.backgroundSize}`,
        'background-repeat: no-repeat',
        config.fit === 'contain' ? 'background-color: #000000' : '',
    ].filter(Boolean).join('; ');

    const scrim = new St.Widget({
        style_class: SCRIM_CLASS,
        reactive: false,
        x_expand: true,
        y_expand: true,
    });
    scrim.style = `background-color: rgba(0, 0, 0, ${config.scrim});`;
    overlay.add_child(scrim);

    syncMonitorOverlay(overlay, widget);
    group.add_child(overlay);

    widget.connectObject(
        'notify::x', () => syncMonitorOverlay(overlay, widget),
        'notify::y', () => syncMonitorOverlay(overlay, widget),
        'notify::width', () => syncMonitorOverlay(overlay, widget),
        'notify::height', () => syncMonitorOverlay(overlay, widget),
        overlay
    );
}

function insertWallpaperGroup(dialog, group) {
    dialog.add_child(group);
    if (dialog._backgroundGroup)
        dialog.set_child_above_sibling(group, dialog._backgroundGroup);
}

function dialogAlive(dialog) {
    try {
        return Boolean(dialog?.get_stage?.() !== undefined || dialog?.visible !== undefined);
    } catch {
        return false;
    }
}

async function applyLockScreenWallpaperAsync(dialog, settings, cancellable) {
    if (!dialog)
        return false;

    const generation = (dialog._macosWallpaperGeneration ?? 0) + 1;
    dialog._macosWallpaperGeneration = generation;
    clearLockScreenWallpaper(dialog);

    let config;
    try {
        config = await readWallpaperConfig(settings, cancellable);
    } catch (e) {
        if (!isIoCancelled(e))
            logError(e, 'macOS Lock Screen: failed to read the custom lock screen wallpaper');
        return false;
    }

    if (dialog._macosWallpaperGeneration !== generation || !dialogAlive(dialog))
        return false;
    if (!config.active || !dialog._backgroundGroup)
        return false;

    try {
        const group = new St.Widget({
            name: GROUP_NAME,
            style_class: GROUP_CLASS,
            reactive: false,
            layout_manager: new Clutter.FixedLayout(),
        });
        insertWallpaperGroup(dialog, group);

        for (const widget of dialog._backgroundGroup)
            addMonitorWallpaper(group, widget, config);

        return true;
    } catch (e) {
        logError(e, 'macOS Lock Screen: failed to apply the custom lock screen wallpaper');
        clearLockScreenWallpaper(dialog);
        return false;
    }
}

export function applyLockScreenWallpaper(dialog, settings, cancellable = null) {
    applyLockScreenWallpaperAsync(dialog, settings, cancellable).catch(e => {
        if (!isIoCancelled(e))
            logError(e, 'macOS Lock Screen: failed to apply the custom lock screen wallpaper');
    });
}
