/* macos-lockscreen@gunjan-ghangare
 * Shared constants for the GNOME Shell 51 macOS-style lock screen.
 */

export const CROSSFADE_MS = 150;
export const PROMPT_SLIDE_PX = 6;
export const SHAKE_STEP_MS = 46;
export const PILL_WIDTH = 220;
export const PILL_HEIGHT = 40;
export const ESC_HINT_HEIGHT = 16;
export const AUTH_GAP = 10;
export const BOTTOM_MARGIN = 48;
export const AVATAR_SIZE = 54;
export const BADGE_SIZE = 16;

export const CLOCK_WEIGHTS = {
    sonoma: 300,
    light: 200,
    regular: 400,
    medium: 500,
    semibold: 600,
};

export const SETTINGS_KEYS = {
    clockFontWeight: 'clock-font-weight',
    clockOpacity: 'clock-opacity',
    clockFormat: 'clock-format',
    clockSize: 'clock-size',
    showLoggedInBadge: 'show-logged-in-badge',
    showStatusItems: 'show-status-items',
    customWallpaperEnabled: 'custom-wallpaper-enabled',
    customWallpaperPath: 'custom-wallpaper-path',
    customWallpaperFit: 'custom-wallpaper-fit',
    customWallpaperScrim: 'custom-wallpaper-scrim',
    weatherWidgetEnabled: 'weather-widget-enabled',
    weatherCity: 'weather-city',
    weatherUnit: 'weather-unit',
    weatherCache: 'weather-cache',
    nowPlayingEnabled: 'now-playing-enabled',
    nowPlayingShowControls: 'now-playing-show-controls',
    hideNotificationsUntilToggle: 'hide-notifications-until-toggle',
    systemWidgetEnabled: 'system-widget-enabled',
    weatherPosition: 'weather-position',
    weatherOffsetX: 'weather-offset-x',
    weatherOffsetY: 'weather-offset-y',
    systemPosition: 'system-position',
    systemOffsetX: 'system-offset-x',
    systemOffsetY: 'system-offset-y',
    nowPlayingPosition: 'now-playing-position',
    nowPlayingOffsetX: 'now-playing-offset-x',
    nowPlayingOffsetY: 'now-playing-offset-y',
    adaptiveWidgetTheme: 'adaptive-widget-theme',
};

export const DESKTOP_INTERFACE_SCHEMA = 'org.gnome.desktop.interface';
export const DESKTOP_CLOCK_FORMAT_KEY = 'clock-format';

export const IDLE_HINT = 'Click or start typing to unlock';
export const PASSWORD_HINT = 'Enter Password';
export const ESC_HINT = 'Press Esc to cancel';

export const PANEL_LOCK_CLASS = 'macos-lockscreen-panel';
export const DIALOG_CLASS = 'macos-lockscreen-dialog';
