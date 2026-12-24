/* macos-lockscreen@gunjan-ghangare
 * Pure layout math for the lock screen widget row. Keeps Weather and Now
 * Playing cards between the clock and the user block on laptop resolutions.
 */

export const WIDGET_ROW_GAP = 12;
export const WIDGET_SIDE_MARGIN = 16;

export function placeWidgetRow({
    screenWidth,
    screenHeight,
    clockBottom,
    userTop,
    rowWidth,
    rowHeight,
    gap = WIDGET_ROW_GAP,
    sideMargin = WIDGET_SIDE_MARGIN,
} = {}) {
    const widthLimit = Math.max(0, Number(screenWidth) - sideMargin * 2);
    const width = Math.min(Math.max(0, Number(rowWidth) || 0), widthLimit);
    const height = Math.max(0, Number(rowHeight) || 0);
    const x = Math.floor((Number(screenWidth) - width) / 2);

    const minY = Math.max(0, Number(clockBottom) + gap);
    const maxY = Number(userTop) - height - gap;
    let y = minY;
    if (Number.isFinite(maxY) && y > maxY)
        y = Math.max(Number(clockBottom) + 4, maxY);

    const bottom = y + height;
    return {
        x,
        y: Math.round(y),
        width,
        height,
        overlapsClock: y < Number(clockBottom),
        overlapsUser: bottom > Number(userTop),
        fitsScreen: y >= 0 && bottom <= Number(screenHeight),
    };
}

export function estimateLaptopLayout(screenWidth, screenHeight) {
    const topOffset = Math.max(24, Math.round(screenHeight * 0.05));
    const clockHeight = Math.round(Math.max(64, Math.min(108, screenHeight * 0.12))) + 28;
    const clockBottom = topOffset + clockHeight;
    const userHeight = 92;
    const userTop = screenHeight - 48 - 16 - 10 - 40 - 10 - userHeight;
    return {
        screenWidth,
        screenHeight,
        clockBottom,
        userTop,
        rowWidth: Math.min(480, screenWidth - 32),
        rowHeight: 92,
    };
}
