/* macos-lockscreen@gunjan-ghangare
 * Pure layout math for independently placed lock screen widgets. Presets and
 * pixel offsets stay on the primary monitor, inside safe margins, and clear of
 * the clock and the avatar/password pill.
 */

import {
    clockBlockHeight,
    clockBlockWidth,
    clockFontSizeForScreen,
} from './clockSettings.js';

export const WIDGET_GAP = 12;
export const WIDGET_SIDE_MARGIN = 16;
export const WIDGET_TOP_MARGIN = 40;
export const WIDGET_BOTTOM_MARGIN = 28;
export const WIDGET_OFFSET_MIN = -400;
export const WIDGET_OFFSET_MAX = 400;
export const UNLOCK_BAND_WIDTH = 300;

export const WIDGET_POSITIONS = [
    'top-left',
    'top-right',
    'below-clock',
    'center',
    'left-side',
    'right-side',
    'bottom-left',
    'bottom-right',
];

export const DEFAULT_WIDGET_POSITIONS = {
    weather: 'bottom-left',
    system: 'center',
    nowPlaying: 'center',
};

export function normalizeWidgetPosition(value, fallback = 'center') {
    const position = String(value ?? '').trim();
    if (WIDGET_POSITIONS.includes(position))
        return position;
    return WIDGET_POSITIONS.includes(fallback) ? fallback : 'center';
}

export function clampWidgetOffset(value) {
    const number = Number(value);
    if (!Number.isFinite(number))
        return 0;
    return Math.max(WIDGET_OFFSET_MIN, Math.min(WIDGET_OFFSET_MAX, Math.round(number)));
}

function clamp(value, min, max) {
    if (!Number.isFinite(max) || max < min)
        return min;
    return Math.min(max, Math.max(min, value));
}

function rectsOverlap(a, b) {
    return a.x < b.x + b.width &&
        a.x + a.width > b.x &&
        a.y < b.y + b.height &&
        a.y + a.height > b.y;
}

function unlockBand(screenWidth) {
    const width = Math.min(UNLOCK_BAND_WIDTH, Math.max(0, screenWidth));
    return {
        x: Math.floor((screenWidth - width) / 2),
        width,
    };
}

function overlapsUnlockBand(x, width, screenWidth) {
    const band = unlockBand(screenWidth);
    return x < band.x + band.width && x + width > band.x;
}

export function placeWidget({
    screenWidth,
    screenHeight,
    clockTop = 0,
    clockBottom = 0,
    clockWidth = 0,
    userTop,
    width,
    height,
    position = 'center',
    offsetX = 0,
    offsetY = 0,
    fallbackPosition = 'center',
    sideMargin = WIDGET_SIDE_MARGIN,
    topMargin = WIDGET_TOP_MARGIN,
    bottomMargin = WIDGET_BOTTOM_MARGIN,
    gap = WIDGET_GAP,
} = {}) {
    const widthPx = Math.max(0, Number(screenWidth) || 0);
    const heightPx = Math.max(0, Number(screenHeight) || 0);
    const safeUserTop = Number.isFinite(Number(userTop)) ? Number(userTop) : heightPx;
    const boxWidth = Math.min(Math.max(0, Number(width) || 0), Math.max(0, widthPx - sideMargin * 2));
    const boxHeight = Math.max(0, Number(height) || 0);
    const preset = normalizeWidgetPosition(position, fallbackPosition);
    const clockLeft = Math.floor((widthPx - Math.max(0, Number(clockWidth) || 0)) / 2);
    const clockRight = clockLeft + Math.max(0, Number(clockWidth) || 0);
    const freeTop = Math.max(topMargin, Number(clockBottom) + gap);
    const freeBottom = Math.max(freeTop, safeUserTop - gap);

    let x = sideMargin;
    let y = topMargin;

    switch (preset) {
    case 'top-right':
        x = widthPx - boxWidth - sideMargin;
        y = topMargin;
        break;
    case 'below-clock':
        x = Math.floor((widthPx - boxWidth) / 2);
        y = Number(clockBottom) + gap;
        break;
    case 'center':
        x = Math.floor((widthPx - boxWidth) / 2);
        y = Math.floor((freeTop + freeBottom - boxHeight) / 2);
        break;
    case 'left-side':
        x = sideMargin;
        y = Math.floor((freeTop + freeBottom - boxHeight) / 2);
        break;
    case 'right-side':
        x = widthPx - boxWidth - sideMargin;
        y = Math.floor((freeTop + freeBottom - boxHeight) / 2);
        break;
    case 'bottom-left':
        x = sideMargin;
        y = heightPx - boxHeight - bottomMargin;
        break;
    case 'bottom-right':
        x = widthPx - boxWidth - sideMargin;
        y = heightPx - boxHeight - bottomMargin;
        break;
    case 'top-left':
    default:
        x = sideMargin;
        y = topMargin;
        break;
    }

    x += clampWidgetOffset(offsetX);
    y += clampWidgetOffset(offsetY);

    const maxX = Math.max(sideMargin, widthPx - boxWidth - sideMargin);
    x = clamp(Math.round(x), sideMargin, maxX);

    const hitsUnlock = overlapsUnlockBand(x, boxWidth, widthPx);
    const maxY = hitsUnlock
        ? Math.max(topMargin, safeUserTop - boxHeight - gap)
        : Math.max(topMargin, heightPx - boxHeight - bottomMargin);
    y = clamp(Math.round(y), topMargin, maxY);

    const clockRect = {
        x: clockLeft,
        y: Number(clockTop) || 0,
        width: Math.max(0, Number(clockWidth) || 0),
        height: Math.max(0, Number(clockBottom) - Number(clockTop || 0)),
    };
    let box = {x, y, width: boxWidth, height: boxHeight};
    if (clockRect.width > 0 && clockRect.height > 0 && rectsOverlap(box, clockRect)) {
        const belowClock = Number(clockBottom) + gap;
        if (belowClock + boxHeight <= (hitsUnlock ? safeUserTop - gap : heightPx - bottomMargin))
            y = belowClock;
        else if (box.x + box.width / 2 < widthPx / 2)
            x = clamp(clockLeft - boxWidth - gap, sideMargin, maxX);
        else
            x = clamp(clockRight + gap, sideMargin, maxX);
        y = clamp(Math.round(y), topMargin, maxY);
        x = clamp(Math.round(x), sideMargin, maxX);
        box = {x, y, width: boxWidth, height: boxHeight};
    }

    if (hitsUnlock && y + boxHeight > safeUserTop)
        y = clamp(safeUserTop - boxHeight - gap, topMargin, maxY);

    return {
        x,
        y,
        width: boxWidth,
        height: boxHeight,
        position: preset,
        overlapsClock: clockRect.width > 0 && rectsOverlap({x, y, width: boxWidth, height: boxHeight}, clockRect),
        overlapsUser: hitsUnlock && y + boxHeight > safeUserTop,
        fitsScreen: x >= 0 && y >= 0 && x + boxWidth <= widthPx && y + boxHeight <= heightPx,
    };
}

export function placeLockWidgets({
    screenWidth,
    screenHeight,
    clockTop = 0,
    clockBottom = 0,
    clockWidth = 0,
    userTop,
    weather = null,
    system = null,
    nowPlaying = null,
    gap = WIDGET_GAP,
} = {}) {
    const placed = {};
    const shared = {
        screenWidth,
        screenHeight,
        clockTop,
        clockBottom,
        clockWidth,
        userTop,
        gap,
    };

    const systemVisible = Boolean(system?.visible);
    const nowPlayingVisible = Boolean(nowPlaying?.visible);
    const stackCenterPair = systemVisible && nowPlayingVisible &&
        normalizeWidgetPosition(system.position, DEFAULT_WIDGET_POSITIONS.system) ===
        normalizeWidgetPosition(nowPlaying.position, DEFAULT_WIDGET_POSITIONS.nowPlaying);

    if (weather?.visible) {
        placed.weather = placeWidget({
            ...shared,
            width: weather.width,
            height: weather.height,
            position: weather.position,
            offsetX: weather.offsetX,
            offsetY: weather.offsetY,
            fallbackPosition: DEFAULT_WIDGET_POSITIONS.weather,
        });
    }

    if (stackCenterPair) {
        const groupWidth = Math.max(Number(system.width) || 0, Number(nowPlaying.width) || 0);
        const groupHeight = (Number(system.height) || 0) + gap + (Number(nowPlaying.height) || 0);
        const group = placeWidget({
            ...shared,
            width: groupWidth,
            height: groupHeight,
            position: system.position,
            offsetX: 0,
            offsetY: 0,
            fallbackPosition: DEFAULT_WIDGET_POSITIONS.system,
        });

        placed.system = placeWidget({
            ...shared,
            width: system.width,
            height: system.height,
            position: system.position,
            offsetX: (system.offsetX ?? 0),
            offsetY: (system.offsetY ?? 0),
            fallbackPosition: DEFAULT_WIDGET_POSITIONS.system,
        });
        placed.system.x = group.x + Math.floor((groupWidth - placed.system.width) / 2) +
            clampWidgetOffset(system.offsetX);
        placed.system.y = group.y + clampWidgetOffset(system.offsetY);
        placed.system = clampPlaced(placed.system, shared);

        placed.nowPlaying = placeWidget({
            ...shared,
            width: nowPlaying.width,
            height: nowPlaying.height,
            position: nowPlaying.position,
            offsetX: nowPlaying.offsetX,
            offsetY: nowPlaying.offsetY,
            fallbackPosition: DEFAULT_WIDGET_POSITIONS.nowPlaying,
        });
        placed.nowPlaying.x = group.x + Math.floor((groupWidth - placed.nowPlaying.width) / 2) +
            clampWidgetOffset(nowPlaying.offsetX);
        placed.nowPlaying.y = group.y + (Number(system.height) || 0) + gap +
            clampWidgetOffset(nowPlaying.offsetY);
        placed.nowPlaying = clampPlaced(placed.nowPlaying, shared);
    } else {
        if (systemVisible) {
            placed.system = placeWidget({
                ...shared,
                width: system.width,
                height: system.height,
                position: system.position,
                offsetX: system.offsetX,
                offsetY: system.offsetY,
                fallbackPosition: DEFAULT_WIDGET_POSITIONS.system,
            });
        }
        if (nowPlayingVisible) {
            placed.nowPlaying = placeWidget({
                ...shared,
                width: nowPlaying.width,
                height: nowPlaying.height,
                position: nowPlaying.position,
                offsetX: nowPlaying.offsetX,
                offsetY: nowPlaying.offsetY,
                fallbackPosition: DEFAULT_WIDGET_POSITIONS.nowPlaying,
            });
        }
    }

    return placed;
}

function clampPlaced(placed, shared) {
    return placeWidget({
        ...shared,
        width: placed.width,
        height: placed.height,
        position: placed.position,
        offsetX: 0,
        offsetY: 0,
        fallbackPosition: placed.position,
        // Re-clamp an already chosen origin by treating it as a top-left preset
        // plus the delta from the default top-left corner.
    }).fitsScreen
        ? reclampOrigin(placed, shared)
        : reclampOrigin(placed, shared);
}

function reclampOrigin(placed, shared) {
    const widthPx = Math.max(0, Number(shared.screenWidth) || 0);
    const heightPx = Math.max(0, Number(shared.screenHeight) || 0);
    const safeUserTop = Number.isFinite(Number(shared.userTop)) ? Number(shared.userTop) : heightPx;
    const sideMargin = WIDGET_SIDE_MARGIN;
    const topMargin = WIDGET_TOP_MARGIN;
    const bottomMargin = WIDGET_BOTTOM_MARGIN;
    const gap = shared.gap ?? WIDGET_GAP;
    const maxX = Math.max(sideMargin, widthPx - placed.width - sideMargin);
    const x = clamp(Math.round(placed.x), sideMargin, maxX);
    const hitsUnlock = overlapsUnlockBand(x, placed.width, widthPx);
    const maxY = hitsUnlock
        ? Math.max(topMargin, safeUserTop - placed.height - gap)
        : Math.max(topMargin, heightPx - placed.height - bottomMargin);
    const y = clamp(Math.round(placed.y), topMargin, maxY);
    return {
        ...placed,
        x,
        y,
        overlapsUser: hitsUnlock && y + placed.height > safeUserTop,
        fitsScreen: x >= 0 && y >= 0 && x + placed.width <= widthPx && y + placed.height <= heightPx,
    };
}

export function resolveLockScreenSize({
    boxWidth = 0,
    boxHeight = 0,
    monitorWidth = 0,
    monitorHeight = 0,
} = {}) {
    const monitorW = Math.round(Number(monitorWidth) || 0);
    const monitorH = Math.round(Number(monitorHeight) || 0);
    if (monitorW >= 320 && monitorH >= 240)
        return {width: monitorW, height: monitorH};

    return {
        width: Math.max(1, Math.round(Number(boxWidth) || 1)),
        height: Math.max(1, Math.round(Number(boxHeight) || 1)),
    };
}

export function estimateLaptopLayout(screenWidth, screenHeight, clockSize = 128) {
    const topOffset = Math.max(24, Math.round(screenHeight * 0.05));
    const fontSize = clockFontSizeForScreen(clockSize, screenHeight);
    const clockHeight = clockBlockHeight(fontSize);
    const clockBottom = topOffset + clockHeight;
    const userHeight = 92;
    const userTop = screenHeight - 48 - 16 - 10 - 40 - 10 - userHeight;
    return {
        screenWidth,
        screenHeight,
        clockTop: topOffset,
        clockBottom,
        clockWidth: clockBlockWidth(fontSize, screenWidth),
        userTop,
        weatherWidth: 228,
        weatherHeight: 268,
        systemWidth: 248,
        systemHeight: 132,
        nowPlayingWidth: 320,
        nowPlayingHeight: 148,
    };
}
