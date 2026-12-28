/* macos-lockscreen@gunjan-ghangare
 * Applies wallpaper-aware frost and ink to lock screen widgets.
 * Sampling happens once per wallpaper load/change; layout only re-reads the
 * cached downsampled grid.
 */

import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {isIoCancelled} from './asyncIo.js';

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
import {resolveLockScreenSize} from './widgetLayout.js';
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

function actorAlive(actor) {
    if (!actor)
        return false;
    try {
        return actor.get_stage?.() !== undefined || actor.visible !== undefined;
    } catch {
        return false;
    }
}

function actorRect(actor) {
    try {
        if (!actorAlive(actor) || !actor.visible)
            return null;
        const width = actor.width || actor.get_width?.() || 0;
        const height = actor.height || actor.get_height?.() || 0;
        if (width <= 0 || height <= 0)
            return null;
        return {
            x: Math.round(actor.x || 0),
            y: Math.round(actor.y || 0),
            width: Math.round(width),
            height: Math.round(height),
        };
    } catch {
        return null;
    }
}

function setStyleClasses(actor, theme) {
    if (!actorAlive(actor))
        return;

    try {
        const names = themeClassNames(theme);
        for (const name of [...INK_CLASSES, ...FROST_CLASSES])
            actor.remove_style_class_name(name);
        actor.add_style_class_name(names.ink);
        actor.add_style_class_name(names.frost);
        actor.add_style_class_name(names.strength);
    } catch {
        // Actor may already be disposed.
    }
}

export class AdaptiveThemeController {
    constructor(settings, onApplied = null) {
        this._settings = settings;
        this._onApplied = onApplied;
        this._dialog = null;
        this._actors = null;
        this._idleId = 0;
        this._applying = false;
        this._pendingApply = false;
        this._destroyed = false;
        this._applyGeneration = 0;
        this._cancellable = new Gio.Cancellable();
        this._fingerprint = '';
        this._watchers = [];
        this._panelInk = 'rgba(255, 255, 255, 0.96)';
        this._panelTheme = fallbackContrastTheme({surface: false});
        this._glass = new GlassBackdrop();
        this._onBackgroundChanged = () => this.refresh();
    }

    enable() {
        this._destroyed = false;
        this._watchers = watchDesktopBackground(this, this._onBackgroundChanged);
    }

    disable() {
        this._destroyed = true;
        this._pendingApply = false;
        this._applyGeneration += 1;
        this._clearIdle();
        try {
            this._cancellable?.cancel();
        } catch {
            // Ignore cancellation races.
        }
        this._cancellable = null;
        unwatchDesktopBackground(this._watchers, this);
        this._watchers = [];
        this._dialog = null;
        this._actors = null;
        this._fingerprint = '';
        this._glass.detach();
        this._onApplied = null;
        this._settings = null;
    }

    attach(dialog, actors) {
        if (this._destroyed)
            return;
        this._dialog = dialog;
        this._actors = actors;
        this._fingerprint = '';
        this._glass.attach(dialog?._macosLockScreen?.mainBox ?? null);
        this.scheduleApply();
    }

    detach() {
        this._applyGeneration += 1;
        this._pendingApply = false;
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
        if (this._idleId || this._destroyed)
            return;

        this._idleId = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this._idleId = 0;
            try {
                this.apply();
            } catch (e) {
                logError(e, 'macOS Lock Screen: adaptive theme update failed');
            }
            return GLib.SOURCE_REMOVE;
        });
    }

    apply() {
        if (this._destroyed)
            return;
        if (this._applying) {
            this._pendingApply = true;
            return;
        }

        const dialog = this._dialog;
        const actors = this._actors;
        if (!actorAlive(dialog) || !dialog?._macosLockScreen || !actors)
            return;

        this._applying = true;
        const generation = this._applyGeneration;
        this._applyNow(dialog, actors, generation).catch(e => {
            if (!this._destroyed && !isIoCancelled(e))
                logError(e, 'macOS Lock Screen: adaptive theme update failed');
        }).finally(() => {
            this._applying = false;
            if (this._pendingApply && !this._destroyed) {
                this._pendingApply = false;
                this.scheduleApply();
            }
        });
    }

    async _applyNow(dialog, actors, generation) {
        if (this._destroyed || generation !== this._applyGeneration)
            return;

        const adaptive = this._adaptiveEnabled();
        let boxWidth = 0;
        let boxHeight = 0;
        try {
            const mainBox = dialog._macosLockScreen?.mainBox;
            boxWidth = Math.round(mainBox?.width || dialog.width || 0);
            boxHeight = Math.round(mainBox?.height || dialog.height || 0);
        } catch {
            return;
        }
        const monitor = Main.layoutManager?.primaryMonitor;
        const screen = resolveLockScreenSize({
            boxWidth,
            boxHeight,
            monitorWidth: monitor?.width,
            monitorHeight: monitor?.height,
        });
        const screenWidth = screen.width;
        const screenHeight = screen.height;
        if (screenWidth < 320 || screenHeight < 240)
            return;
        const rects = {
            clock: actorRect(actors.clock),
            weather: actorRect(actors.weather),
            system: actorRect(actors.system),
            nowPlaying: actorRect(actors.nowPlaying),
            user: actorRect(actors.userBlock),
            hint: actorRect(actors.idleHint?.visible ? actors.idleHint : actors.escHint),
            panel: {x: Math.round(screenWidth * 0.72), y: 0, width: Math.round(screenWidth * 0.28), height: 36},
        };

        let sample = {grid: null, fit: 'cover', source: 'fallback'};
        if (adaptive) {
            try {
                sample = await loadWallpaperGrid(this._settings, this._cancellable);
            } catch (e) {
                if (!isIoCancelled(e))
                    logError(e, 'macOS Lock Screen: wallpaper sampling failed');
            }
        }

        if (this._destroyed || generation !== this._applyGeneration ||
            !actorAlive(dialog) || !dialog?._macosLockScreen)
            return;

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

        try {
            const frost = await loadFrostedWallpaper(
                this._settings,
                screenWidth,
                screenHeight,
                this._cancellable
            );
            if (this._destroyed || generation !== this._applyGeneration)
                return;
            this._glass.setFrost(frost?.frost ?? null, screenWidth, screenHeight);
        } catch (e) {
            if (!isIoCancelled(e))
                logError(e, 'macOS Lock Screen: frosted wallpaper update failed');
        }

        if (this._destroyed || generation !== this._applyGeneration)
            return;

        this._applyClock(actors.clock, themeFor(rects.clock, false));
        await this._applyWeather(actors.weather, themeFor(rects.weather, true), rects.weather);
        await this._applyCard(actors.system, themeFor(rects.system, true), GLASS_RADIUS, rects.system, 'system');
        await this._applyNowPlaying(actors.nowPlaying, themeFor(rects.nowPlaying, true), rects.nowPlaying);
        this._applyUser(actors, themeFor(rects.user ?? rects.hint, false));
        this._panelTheme = themeFor(rects.panel, false);
        this._panelInk = inkColorCss(this._panelTheme, 'primary');
        this._onApplied?.(this._panelTheme);
        const passwordTheme = themeFor(rects.hint ?? rects.user, true);
        await this._applyPassword(dialog, passwordTheme);
    }

    _adaptiveEnabled() {
        try {
            return this._settings.get_boolean(SETTINGS_KEYS.adaptiveWidgetTheme);
        } catch {
            return true;
        }
    }

    _applyClock(clock, theme) {
        if (!actorAlive(clock))
            return;
        try {
            setStyleClasses(clock, theme);
            clock.applyContrast?.(theme);
            clock.style = '';
        } catch {
            // Clock may already be disposed.
        }
    }

    async _cardImage(name, rect, theme, radius) {
        return this._glass.cardImageUri(name, rect, theme, radius, this._cancellable);
    }

    async _applyWeather(weather, theme, rect) {
        if (!actorAlive(weather) || this._destroyed)
            return;
        try {
            setStyleClasses(weather, theme);
            const imageUri = await this._cardImage('weather', rect, theme, GLASS_RADIUS);
            if (this._destroyed || !actorAlive(weather))
                return;
            weather.style = widgetSurfaceStyle(theme, {
                radius: GLASS_RADIUS,
                padding: '14px 16px',
                imageUri,
            });
            weather.applyContrast?.(theme);
        } catch {
            // Weather widget may already be disposed.
        }
    }

    async _applyCard(card, theme, radius, rect, name) {
        if (!actorAlive(card) || this._destroyed)
            return;
        try {
            setStyleClasses(card, theme);
            const imageUri = await this._cardImage(name, rect, theme, radius);
            if (this._destroyed || !actorAlive(card))
                return;
            card.style = widgetSurfaceStyle(theme, {
                radius,
                padding: '14px 16px',
                imageUri,
            });
            card.applyContrast?.(theme);
        } catch {
            // Card may already be disposed.
        }
    }

    async _applyNowPlaying(card, theme, rect) {
        if (!actorAlive(card) || this._destroyed)
            return;
        try {
            setStyleClasses(card, theme);
            const imageUri = await this._cardImage('now-playing', rect, theme, GLASS_RADIUS);
            if (this._destroyed || !actorAlive(card))
                return;
            card.style = widgetSurfaceStyle(theme, {
                radius: GLASS_RADIUS,
                padding: '14px',
                imageUri,
            });
            card.applyContrast?.(theme);
        } catch {
            // Now Playing may already be disposed.
        }
    }

    _applyUser(actors, theme) {
        if (actorAlive(actors.userBlock)) {
            try {
                setStyleClasses(actors.userBlock, theme);
                actors.userBlock.applyContrast?.(theme);
                actors.userBlock.style = '';
            } catch {
                // User block may already be disposed.
            }
        }

        for (const hint of [actors.idleHint, actors.escHint]) {
            if (!actorAlive(hint))
                continue;
            try {
                setStyleClasses(hint, theme);
                hint.style = `color: ${inkColorCss(theme, 'muted')}; text-shadow: ${textShadowCss(theme)};`;
            } catch {
                // Hint may already be disposed.
            }
        }
    }

    getPanelInk() {
        return this._panelInk ?? 'rgba(255, 255, 255, 0.96)';
    }

    getPanelTheme() {
        return this._panelTheme ?? fallbackContrastTheme({surface: false});
    }

    async _applyPassword(dialog, theme) {
        let prompt = null;
        let entryArea = null;
        try {
            prompt = dialog?._authPrompt;
            entryArea = prompt?._entryArea;
        } catch {
            return;
        }
        if (!actorAlive(entryArea) || this._destroyed)
            return;

        try {
            setStyleClasses(entryArea, theme);
            const pill = dialog?._macosLockScreen?.pillBox ?? null;
            const imageUri = await this._cardImage('password', pill, theme, 18);
            if (this._destroyed || !actorAlive(entryArea))
                return;
            entryArea.style = [
                widgetSurfaceStyle(theme, {
                    radius: 999,
                    imageUri,
                }),
                'padding: 4px 5px 4px 16px',
                'width: 220px',
                'min-height: 34px',
            ].join('; ');

            const entry = prompt._passwordEntry ?? prompt._entry;
            if (actorAlive(entry))
                entry.style = `color: ${inkColorCss(theme, 'primary')}; caret-color: ${inkColorCss(theme, 'primary')};`;
        } catch {
            // Password actors may already be disposed.
        }
    }

    _clearIdle() {
        if (!this._idleId)
            return;
        try {
            GLib.Source.remove(this._idleId);
        } catch {
            // Idle may already have run.
        }
        this._idleId = 0;
    }
}
