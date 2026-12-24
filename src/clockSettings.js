/* macos-lockscreen@gunjan-ghangare
 * Pure helpers for lock screen clock size. Kept free of GI imports so Node
 * can unit-test the default step-up and screen fitting.
 */

export const PREVIOUS_CLOCK_SIZE = 108;
export const DEFAULT_CLOCK_SIZE = 128;
export const CLOCK_SIZE_MIN = 72;
export const CLOCK_SIZE_MAX = 160;
export const CLOCK_SCREEN_RATIO = 0.145;

export function normalizeClockSize(value) {
    const number = Number(value);
    if (!Number.isFinite(number))
        return DEFAULT_CLOCK_SIZE;
    return Math.max(CLOCK_SIZE_MIN, Math.min(CLOCK_SIZE_MAX, Math.round(number)));
}

export function clockFontSizeForScreen(preferredSize, screenHeight) {
    const preferred = normalizeClockSize(preferredSize);
    const height = Math.max(0, Number(screenHeight) || 0);
    const fittedMax = Math.round(Math.max(CLOCK_SIZE_MIN, height * CLOCK_SCREEN_RATIO));
    return Math.max(CLOCK_SIZE_MIN, Math.min(preferred, fittedMax, CLOCK_SIZE_MAX));
}

export function clockDateSizeForScreen(screenHeight, fontSize = DEFAULT_CLOCK_SIZE) {
    const height = Math.max(0, Number(screenHeight) || 0);
    const fromScreen = Math.round(Math.max(14, Math.min(20, height * 0.022)));
    const fromClock = Math.round(Math.max(14, Math.min(20, Number(fontSize) * 0.15)));
    return Math.max(fromScreen, fromClock);
}

export function clockBlockHeight(fontSize) {
    return Math.round(Number(fontSize) || DEFAULT_CLOCK_SIZE) + 32;
}

export function clockBlockWidth(fontSize, screenWidth) {
    const size = Math.round(Number(fontSize) || DEFAULT_CLOCK_SIZE);
    const widthPx = Math.max(0, Number(screenWidth) || 0);
    return Math.round(Math.min(widthPx * 0.42, Math.max(280, size * 3.6)));
}
