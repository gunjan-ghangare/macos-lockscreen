/* macos-lockscreen@gunjan-ghangare
 * Applies wallpaper-aware frost and ink to lock screen widgets.
 * Sampling happens once per wallpaper load/change; layout only re-reads the
 * cached downsampled grid.
 */

import GLib from 'gi://GLib';

import {
    fallbackContrastTheme,
    inkColorCss,
    mapScreenRectToImage,
    regionFingerprint,
    sampleRegion,
    chooseContrastTheme,
    themeClassNames,
    widgetSurfaceStyle,
    textShadowCss,
    GLASS_RADIUS,
} from './adaptiveTheme.js';
import {SETTINGS_KEYS} from './constants.js';
import {GlassBackdrop} from './glassBackdrop.js';
import {
    loadFrostedWallpaper,
    loadWallpaperGrid,
    unwatchDesktopBackground,
    watchDesktopBackground,
} from './wallpaperSampler.js';

const INK_CLASSES = ['macos-lockscreen-ink-light', 'macos-lockscreen-ink-dark'];
const FROST_CLASSES = [
    'macos-lockscreen-frost-light',
    'macos-lockscreen-frost-dark',
    'macos-lockscreen-frost-soft',
    'macos-lockscreen-frost-medium',
    'macos-lockscreen-frost-strong',
];

function actorRect(actor, originX = 0, originY = 0) {
    if (!actor?.visible)
        return null;

    try {
        const [x, y] = actor.get_transformed_position?.() ?? [actor.x, actor.y];
        const width = actor.width || actor.get_width?.() || 0;
        const height = actor.height || actor.get_height?.() || 0;
        if (width <= 0 || height <= 0)
            return null;
        return {
            x: Math.round((x || 0) - originX),
            y: Math.round((y || 0) - originY),
            width: Math.round(width),
            height: Math.round(height),
        };
    } catch {
        return null;
    }
}

function setStyleClasses(actor, theme) {
    if (!actor)
        return;

    const names = themeClassNames(theme);
    for (const name of [...INK_CLASSES, ...FROST_CLASSES])
        actor.remove_style_class_name(name);
    actor.add_style_class_name(names.ink);
    actor.add_style_class_name(names.frost);
    actor.add_style_class_name(names.strength);
}

export class AdaptiveThemeController {
    constructor(settings, onApplied = null) {
        this._settings = settings;
        this._onApplied = onApplied;
        this._dialog = null;
        this._actors = null;
        this._idleId = 0;
        this._fingerprint = '';
        this._watchers = [];
        this._panelInk = 'rgba(255, 255, 255, 0.96)';
        this._panelTheme = fallbackContrastTheme({surface: false});
        this._glass = new GlassBackdrop();
        this._onBackgroundChanged = () => this.refresh();
    }

    enable() {
        this._watchers = watchDesktopBackground(this, this._onBackgroundChanged);
    }

    disable() {
        this._clearIdle();
        unwatchDesktopBackground(this._watchers, this);
        this._watchers = [];
        this._dialog = null;
        this._actors = null;
        this._fingerprint = '';
        this._glass.detach();
    }

    attach(dialog, actors) {
        this._dialog = dialog;
        this._actors = actors;
        this._fingerprint = '';
        this._glass.attach(dialog?._macosLockScreen?.mainBox ?? null);
        if (dialog?._macosLockScreen)
            dialog._macosLockScreen.glass = this._glass.actors;
        this.scheduleApply();
    }

    detach() {
        this._clearIdle();
        this._glass.detach();
        this._dialog = null;
        this._actors = null;
        this._fingerprint = '';
    }

    refresh() {
        this._fingerprint = '';
        this.scheduleApply();
    }

    scheduleApply() {
        if (this._idleId)
            return;

        this._idleId = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._idleId = 0;
            this.apply();
            return GLib.SOURCE_REMOVE;
        });
    }

    apply() {
        const dialog = this._dialog;
        const actors = this._actors;
        if (!dialog?._macosLockScreen || !actors)
            return;

        const adaptive = this._adaptiveEnabled();
        const screenWidth = Math.max(1, dialog.width || global.screen_width || 1);
        const screenHeight = Math.max(1, dialog.height || global.screen_height || 1);
        const originX = dialog.x || 0;
        const originY = dialog.y || 0;

        const rects = {
            clock: actorRect(actors.clock, originX, originY),
            weather: actorRect(actors.weather, originX, originY),
            system: actorRect(actors.system, originX, originY),
            nowPlaying: actorRect(actors.nowPlaying, originX, originY),
            user: actorRect(actors.userBlock, originX, originY),
            hint: actorRect(actors.idleHint?.visible ? actors.idleHint : actors.escHint, originX, originY),
            panel: {x: Math.round(screenWidth * 0.72), y: 0, width: Math.round(screenWidth * 0.28), height: 36},
        };

        let sample = {grid: null, fit: 'cover', source: 'fallback'};
        if (adaptive) {
            try {
                sample = loadWallpaperGrid(this._settings);
            } catch (e) {
                logError(e, 'macOS Lock Screen: wallpaper sampling failed');
            }
        }

        const passwordVisible = Boolean(dialog?._promptBox?.visible) ||
            (dialog?._adjustment?.value ?? 0) > 0.05;
        const fingerprint = [
            adaptive ? 'on' : 'off',
            sample.source,
            screenWidth,
            screenHeight,
            passwordVisible ? 'prompt' : 'idle',
            regionFingerprint(rects),
        ].join('#');
        if (fingerprint === this._fingerprint)
            return;
        this._fingerprint = fingerprint;

        const themeFor = (rect, surface) => {
            if (!adaptive || !sample.grid || !rect)
                return fallbackContrastTheme({surface});

            const imageRect = mapScreenRectToImage({
                screenWidth,
                screenHeight,
                imageWidth: sample.grid.imageWidth,
                imageHeight: sample.grid.imageHeight,
                rect,
                fit: sample.fit,
            });
            return chooseContrastTheme(sampleRegion(sample.grid, imageRect), {surface});
        };

        this._applyClock(actors.clock, themeFor(rects.clock, false));
        this._applyWeather(actors.weather, themeFor(rects.weather, true));
        this._applyCard(actors.system, themeFor(rects.system, true), GLASS_RADIUS);
        this._applyNowPlaying(actors.nowPlaying, themeFor(rects.nowPlaying, true));
        this._applyUser(actors, themeFor(rects.user ?? rects.hint, false));
        this._panelTheme = themeFor(rects.panel, false);
        this._panelInk = inkColorCss(this._panelTheme, 'primary');
        this._onApplied?.(this._panelTheme);
        const passwordTheme = themeFor(rects.hint ?? rects.user, true);
        this._applyPassword(dialog, passwordTheme);
        this._syncGlass(dialog, rects, screenWidth, screenHeight);
    }

    _syncGlass(dialog, rects, screenWidth, screenHeight) {
        try {
            const path = loadFrostedWallpaper(this._settings, screenWidth, screenHeight);
            this._glass.setImage(path, screenWidth, screenHeight);
        } catch (e) {
            logError(e, 'macOS Lock Screen: frosted wallpaper update failed');
        }

        const pill = dialog?._macosLockScreen?.pillBox ?? null;
        const passwordVisible = Boolean(dialog?._promptBox?.visible) ||
            (dialog?._adjustment?.value ?? 0) > 0.05;
        this._glass.sync({
            weather: rects.weather,
            system: rects.system,
            nowPlaying: rects.nowPlaying,
            password: pill,
            passwordVisible,
        });
    }

    _adaptiveEnabled() {
        try {
            return this._settings.get_boolean(SETTINGS_KEYS.adaptiveWidgetTheme);
        } catch {
            return true;
        }
    }

    _applyClock(clock, theme) {
        if (!clock)
            return;
        setStyleClasses(clock, theme);
        clock.applyContrast?.(theme);
        clock.style = '';
    }

    _applyWeather(weather, theme) {
        if (!weather)
            return;
        setStyleClasses(weather, theme);
        weather.style = widgetSurfaceStyle(theme, {radius: GLASS_RADIUS, padding: '14px 16px'});
        weather.applyContrast?.(theme);
    }

    _applyCard(card, theme, radius) {
        if (!card)
            return;
        setStyleClasses(card, theme);
        card.style = widgetSurfaceStyle(theme, {radius});
        card.applyContrast?.(theme);
    }

    _applyNowPlaying(card, theme) {
        if (!card)
            return;
        setStyleClasses(card, theme);
        card.style = widgetSurfaceStyle(theme, {radius: GLASS_RADIUS, padding: '14px'});
        card.applyContrast?.(theme);
    }

    _applyUser(actors, theme) {
        if (actors.userBlock) {
            setStyleClasses(actors.userBlock, theme);
            actors.userBlock.applyContrast?.(theme);
            actors.userBlock.style = '';
        }

        for (const hint of [actors.idleHint, actors.escHint]) {
            if (!hint)
                continue;
            setStyleClasses(hint, theme);
            hint.style = `color: ${inkColorCss(theme, 'muted')}; text-shadow: ${textShadowCss(theme)};`;
        }
    }

    getPanelInk() {
        return this._panelInk ?? 'rgba(255, 255, 255, 0.96)';
    }

    getPanelTheme() {
        return this._panelTheme ?? fallbackContrastTheme({surface: false});
    }

    _applyPassword(dialog, theme) {
        const prompt = dialog?._authPrompt;
        const entryArea = prompt?._entryArea;
        if (!entryArea)
            return;

        setStyleClasses(entryArea, theme);
        entryArea.style = [
            widgetSurfaceStyle(theme, {radius: 999}),
            'padding: 4px 5px 4px 16px',
            'width: 220px',
            'min-height: 34px',
        ].join('; ');

        const entry = prompt._passwordEntry ?? prompt._entry;
        if (entry)
            entry.style = `color: ${inkColorCss(theme, 'primary')}; caret-color: ${inkColorCss(theme, 'primary')};`;
    }

    _clearIdle() {
        if (!this._idleId)
            return;
        try {
            GLib.source_remove(this._idleId);
        } catch {
            // Idle may already have run.
        }
        this._idleId = 0;
    }
}
