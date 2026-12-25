/* macos-lockscreen@gunjan-ghangare
 * Pure helpers for wallpaper-aware lock screen contrast. Sampling math stays
 * free of GI imports so Node can unit-test luminance, region mapping, and
 * frost/ink decisions.
 */

export const SAMPLE_GRID_WIDTH = 80;
export const SAMPLE_GRID_HEIGHT = 48;

export const INK_LIGHT = 'light';
export const INK_DARK = 'dark';
export const FROST_DARK = 'dark-frost';
export const FROST_LIGHT = 'light-frost';
export const STRENGTH_SOFT = 'soft';
export const STRENGTH_MEDIUM = 'medium';
export const STRENGTH_STRONG = 'strong';

export const FALLBACK_REGION_STATS = Object.freeze({
    luminance: 0.28,
    variance: 0.08,
    contrast: 0.4,
    r: 32,
    g: 40,
    b: 48,
    samples: 0,
    fallback: true,
});

const BUSY_VARIANCE = 0.028;
const BUSY_CONTRAST = 0.42;
const BRIGHT_LUMA = 0.54;
const VERY_BRIGHT_LUMA = 0.74;
const DARK_LUMA = 0.34;

export function clamp01(value) {
    const number = Number(value);
    if (!Number.isFinite(number))
        return 0;
    return Math.max(0, Math.min(1, number));
}

export function relativeLuminance(r, g, b) {
    const toLinear = channel => {
        const value = clamp01(Number(channel) / 255);
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

export function applyScrimToChannel(channel, scrim) {
    const amount = clamp01(scrim);
    return Math.round(Math.max(0, Math.min(255, Number(channel) || 0)) * (1 - amount));
}

export function parseCssColor(value) {
    const text = String(value ?? '').trim();
    const hex = text.match(/^#([0-9a-f]{6})$/i);
    if (hex) {
        return {
            r: Number.parseInt(hex[1].slice(0, 2), 16),
            g: Number.parseInt(hex[1].slice(2, 4), 16),
            b: Number.parseInt(hex[1].slice(4, 6), 16),
        };
    }

    const rgb = text.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
    if (!rgb)
        return null;

    return {
        r: Math.max(0, Math.min(255, Number(rgb[1]))),
        g: Math.max(0, Math.min(255, Number(rgb[2]))),
        b: Math.max(0, Math.min(255, Number(rgb[3]))),
    };
}

export function pathFromPictureUri(uri) {
    const value = String(uri ?? '').trim();
    if (!value)
        return '';

    if (value.startsWith('file://')) {
        let path = value.slice('file://'.length);
        if (path.startsWith('localhost/'))
            path = path.slice('localhost'.length);
        try {
            return decodeURIComponent(path);
        } catch {
            return path;
        }
    }

    return value;
}

export function extractBackgroundXmlFiles(xml) {
    const text = String(xml ?? '');
    const files = [];
    const pattern = /<file>([^<]+)<\/file>/gi;
    let match = pattern.exec(text);
    while (match) {
        const path = pathFromPictureUri(match[1].trim());
        if (path && !files.includes(path))
            files.push(path);
        match = pattern.exec(text);
    }
    return files;
}

export function backgroundFitFromPictureOptions(options) {
    const value = String(options ?? '').trim();
    if (value === 'scaled' || value === 'centered')
        return 'contain';
    if (value === 'stretched')
        return 'stretch';
    if (value === 'wallpaper')
        return 'tile';
    return 'cover';
}

export function chooseDesktopPictureUri({
    pictureUri = '',
    pictureUriDark = '',
    colorScheme = '',
} = {}) {
    const dark = String(colorScheme ?? '').includes('dark');
    if (dark && String(pictureUriDark ?? '').trim())
        return String(pictureUriDark).trim();
    return String(pictureUri ?? '').trim();
}

function clampRect(rect, width, height) {
    const x = Math.max(0, Math.min(width, Number(rect?.x) || 0));
    const y = Math.max(0, Math.min(height, Number(rect?.y) || 0));
    const right = Math.max(x, Math.min(width, x + Math.max(0, Number(rect?.width) || 0)));
    const bottom = Math.max(y, Math.min(height, y + Math.max(0, Number(rect?.height) || 0)));
    return {
        x,
        y,
        width: Math.max(0, right - x),
        height: Math.max(0, bottom - y),
    };
}

export function mapScreenRectToImage({
    screenWidth,
    screenHeight,
    imageWidth,
    imageHeight,
    rect,
    fit = 'cover',
} = {}) {
    const sw = Math.max(1, Number(screenWidth) || 1);
    const sh = Math.max(1, Number(screenHeight) || 1);
    const iw = Math.max(1, Number(imageWidth) || 1);
    const ih = Math.max(1, Number(imageHeight) || 1);
    const screenRect = clampRect(rect ?? {x: 0, y: 0, width: sw, height: sh}, sw, sh);
    const mode = String(fit ?? 'cover');

    if (mode === 'stretch') {
        return {
            x: (screenRect.x / sw) * iw,
            y: (screenRect.y / sh) * ih,
            width: (screenRect.width / sw) * iw,
            height: (screenRect.height / sh) * ih,
            letterbox: false,
        };
    }

    if (mode === 'tile') {
        return {
            x: screenRect.x % iw,
            y: screenRect.y % ih,
            width: Math.min(iw, screenRect.width),
            height: Math.min(ih, screenRect.height),
            letterbox: false,
            tile: true,
        };
    }

    const scale = mode === 'contain'
        ? Math.min(sw / iw, sh / ih)
        : Math.max(sw / iw, sh / ih);
    const dispW = iw * scale;
    const dispH = ih * scale;
    const offX = (sw - dispW) / 2;
    const offY = (sh - dispH) / 2;

    const left = (screenRect.x - offX) / scale;
    const top = (screenRect.y - offY) / scale;
    const right = (screenRect.x + screenRect.width - offX) / scale;
    const bottom = (screenRect.y + screenRect.height - offY) / scale;

    const x = Math.max(0, Math.min(iw, left));
    const y = Math.max(0, Math.min(ih, top));
    const mappedRight = Math.max(x, Math.min(iw, right));
    const mappedBottom = Math.max(y, Math.min(ih, bottom));
    const width = Math.max(0, mappedRight - x);
    const height = Math.max(0, mappedBottom - y);
    const letterbox = mode === 'contain' && (width <= 0 || height <= 0);

    return {x, y, width, height, letterbox};
}

export function readPixel(buffer, width, height, stride, x, y, format = 'rgba') {
    const px = Math.max(0, Math.min(width - 1, Math.round(x)));
    const py = Math.max(0, Math.min(height - 1, Math.round(y)));
    const rowStride = stride || width * 4;
    const index = py * rowStride + px * 4;
    const c0 = buffer[index] ?? 0;
    const c1 = buffer[index + 1] ?? 0;
    const c2 = buffer[index + 2] ?? 0;
    const c3 = buffer[index + 3] ?? 255;

    if (format === 'bgra')
        return {r: c2, g: c1, b: c0, a: c3};
    if (format === 'argb')
        return {r: c1, g: c2, b: c3, a: c0};
    return {r: c0, g: c1, b: c2, a: c3};
}

export function downsampleRgba({
    buffer,
    width,
    height,
    stride = 0,
    format = 'rgba',
    gridWidth = SAMPLE_GRID_WIDTH,
    gridHeight = SAMPLE_GRID_HEIGHT,
    scrim = 0,
} = {}) {
    const srcW = Math.max(1, Number(width) || 1);
    const srcH = Math.max(1, Number(height) || 1);
    const cols = Math.max(1, Number(gridWidth) || SAMPLE_GRID_WIDTH);
    const rows = Math.max(1, Number(gridHeight) || SAMPLE_GRID_HEIGHT);
    const pixels = new Array(cols * rows);

    for (let row = 0; row < rows; row++) {
        for (let col = 0; col < cols; col++) {
            let sumR = 0;
            let sumG = 0;
            let sumB = 0;
            let count = 0;
            for (let oy = 0; oy < 3; oy++) {
                for (let ox = 0; ox < 3; ox++) {
                    const srcX = ((col + (ox + 0.5) / 3) * srcW) / cols;
                    const srcY = ((row + (oy + 0.5) / 3) * srcH) / rows;
                    const sample = readPixel(buffer, srcW, srcH, stride, srcX, srcY, format);
                    sumR += sample.r;
                    sumG += sample.g;
                    sumB += sample.b;
                    count += 1;
                }
            }
            pixels[row * cols + col] = {
                r: applyScrimToChannel(sumR / count, scrim),
                g: applyScrimToChannel(sumG / count, scrim),
                b: applyScrimToChannel(sumB / count, scrim),
            };
        }
    }

    return {
        width: cols,
        height: rows,
        imageWidth: srcW,
        imageHeight: srcH,
        pixels,
    };
}

export function solidColorGrid(color, scrim = 0) {
    const parsed = typeof color === 'object' && color
        ? color
        : parseCssColor(color) ?? {r: 18, g: 22, b: 28};
    const pixel = {
        r: applyScrimToChannel(parsed.r, scrim),
        g: applyScrimToChannel(parsed.g, scrim),
        b: applyScrimToChannel(parsed.b, scrim),
    };
    const pixels = Array.from({length: SAMPLE_GRID_WIDTH * SAMPLE_GRID_HEIGHT}, () => ({...pixel}));
    return {
        width: SAMPLE_GRID_WIDTH,
        height: SAMPLE_GRID_HEIGHT,
        imageWidth: SAMPLE_GRID_WIDTH,
        imageHeight: SAMPLE_GRID_HEIGHT,
        pixels,
        solid: true,
    };
}

function gridPixel(grid, x, y) {
    const col = Math.max(0, Math.min(grid.width - 1, Math.round(x)));
    const row = Math.max(0, Math.min(grid.height - 1, Math.round(y)));
    return grid.pixels[row * grid.width + col] ?? {r: 0, g: 0, b: 0};
}

export function sampleRegion(grid, imageRect) {
    if (!grid?.pixels?.length)
        return {...FALLBACK_REGION_STATS};

    if (imageRect?.letterbox) {
        return {
            luminance: 0,
            variance: 0,
            contrast: 0,
            r: 0,
            g: 0,
            b: 0,
            samples: 1,
            fallback: false,
        };
    }

    const imgW = Math.max(1, grid.imageWidth || grid.width);
    const imgH = Math.max(1, grid.imageHeight || grid.height);
    const rect = imageRect ?? {x: 0, y: 0, width: imgW, height: imgH};
    const x0 = clamp01(rect.x / imgW) * (grid.width - 1);
    const y0 = clamp01(rect.y / imgH) * (grid.height - 1);
    const x1 = clamp01((rect.x + Math.max(1, rect.width)) / imgW) * (grid.width - 1);
    const y1 = clamp01((rect.y + Math.max(1, rect.height)) / imgH) * (grid.height - 1);
    const startX = Math.min(x0, x1);
    const endX = Math.max(x0, x1);
    const startY = Math.min(y0, y1);
    const endY = Math.max(y0, y1);

    let count = 0;
    let sumR = 0;
    let sumG = 0;
    let sumB = 0;
    let sumL = 0;
    let sumL2 = 0;
    let minL = 1;
    let maxL = 0;

    const stepsX = Math.max(2, Math.ceil(endX - startX) + 1);
    const stepsY = Math.max(2, Math.ceil(endY - startY) + 1);

    for (let iy = 0; iy < stepsY; iy++) {
        const y = startY + ((endY - startY) * iy) / Math.max(1, stepsY - 1);
        for (let ix = 0; ix < stepsX; ix++) {
            const x = startX + ((endX - startX) * ix) / Math.max(1, stepsX - 1);
            const pixel = gridPixel(grid, x, y);
            const luma = relativeLuminance(pixel.r, pixel.g, pixel.b);
            sumR += pixel.r;
            sumG += pixel.g;
            sumB += pixel.b;
            sumL += luma;
            sumL2 += luma * luma;
            minL = Math.min(minL, luma);
            maxL = Math.max(maxL, luma);
            count += 1;
        }
    }

    if (!count)
        return {...FALLBACK_REGION_STATS};

    const meanL = sumL / count;
    const variance = Math.max(0, sumL2 / count - meanL * meanL);
    return {
        luminance: meanL,
        variance,
        contrast: Math.max(0, maxL - minL),
        r: Math.round(sumR / count),
        g: Math.round(sumG / count),
        b: Math.round(sumB / count),
        samples: count,
        fallback: false,
    };
}

export function isBusyRegion(stats) {
    return (Number(stats?.variance) || 0) >= BUSY_VARIANCE ||
        (Number(stats?.contrast) || 0) >= BUSY_CONTRAST;
}

export function chooseContrastTheme(stats = FALLBACK_REGION_STATS, {surface = true} = {}) {
    const luminance = clamp01(stats?.luminance);
    const busy = isBusyRegion(stats);
    const fallback = Boolean(stats?.fallback);

    let ink = INK_LIGHT;
    let frost = FROST_DARK;
    let strength = STRENGTH_SOFT;

    if (fallback || busy) {
        ink = INK_LIGHT;
        frost = FROST_DARK;
        strength = STRENGTH_STRONG;
    } else if (luminance >= VERY_BRIGHT_LUMA) {
        ink = INK_DARK;
        frost = FROST_LIGHT;
        strength = STRENGTH_STRONG;
    } else if (luminance >= BRIGHT_LUMA) {
        ink = surface ? INK_LIGHT : INK_DARK;
        frost = surface ? FROST_DARK : FROST_LIGHT;
        strength = STRENGTH_MEDIUM;
    } else if (luminance <= DARK_LUMA) {
        ink = INK_LIGHT;
        frost = FROST_DARK;
        strength = STRENGTH_SOFT;
    } else {
        ink = INK_LIGHT;
        frost = FROST_DARK;
        strength = STRENGTH_MEDIUM;
    }

    return {
        ink,
        frost,
        strength,
        busy,
        luminance,
        surface: Boolean(surface),
        tint: {
            r: Math.round(Number(stats?.r) || 18),
            g: Math.round(Number(stats?.g) || 22),
            b: Math.round(Number(stats?.b) || 28),
        },
    };
}

export function fallbackContrastTheme({surface = true} = {}) {
    return chooseContrastTheme(FALLBACK_REGION_STATS, {surface});
}

export const GLASS_RADIUS = 26;

function frostAlpha(theme) {
    if (theme.frost === FROST_LIGHT) {
        if (theme.strength === STRENGTH_STRONG)
            return 0.58;
        if (theme.strength === STRENGTH_MEDIUM)
            return 0.48;
        return 0.38;
    }

    if (theme.strength === STRENGTH_STRONG)
        return 0.46;
    if (theme.strength === STRENGTH_MEDIUM)
        return 0.34;
    return 0.24;
}

function mixChannel(base, tint, amount) {
    return Math.round(base * (1 - amount) + tint * amount);
}

function glassStops(theme) {
    const alpha = frostAlpha(theme);
    if (theme.frost === FROST_LIGHT) {
        const r = mixChannel(255, theme.tint.r, 0.08);
        const g = mixChannel(255, theme.tint.g, 0.08);
        const b = mixChannel(255, theme.tint.b, 0.08);
        return {
            fill: `rgba(${r}, ${g}, ${b}, ${alpha})`,
            start: `rgba(255, 255, 255, ${Math.min(0.82, alpha + 0.18)})`,
            end: `rgba(${mixChannel(232, theme.tint.r, 0.10)}, ${mixChannel(236, theme.tint.g, 0.10)}, ${mixChannel(242, theme.tint.b, 0.10)}, ${Math.max(0.28, alpha - 0.08)})`,
        };
    }

    const r = mixChannel(255, theme.tint.r, 0.18);
    const g = mixChannel(255, theme.tint.g, 0.18);
    const b = mixChannel(255, theme.tint.b, 0.18);
    const deepR = mixChannel(16, theme.tint.r, 0.28);
    const deepG = mixChannel(20, theme.tint.g, 0.28);
    const deepB = mixChannel(28, theme.tint.b, 0.28);
    return {
        fill: `rgba(${deepR}, ${deepG}, ${deepB}, ${alpha})`,
        start: `rgba(${r}, ${g}, ${b}, ${Math.min(0.42, alpha + 0.08)})`,
        end: `rgba(${deepR}, ${deepG}, ${deepB}, ${Math.min(0.62, alpha + 0.10)})`,
    };
}

export function cardBackgroundCss(theme) {
    return glassStops(theme).fill;
}

export function glassGradientCss(theme) {
    const stops = glassStops(theme);
    return {
        start: stops.start,
        end: stops.end,
    };
}

export function cardBorderCss(theme) {
    return glassBorderSides(theme).top;
}

export function glassBorderSides(theme) {
    if (theme.frost === FROST_LIGHT) {
        return {
            top: 'rgba(255, 255, 255, 0.94)',
            left: 'rgba(255, 255, 255, 0.72)',
            right: 'rgba(255, 255, 255, 0.40)',
            bottom: 'rgba(24, 28, 36, 0.16)',
        };
    }

    const strong = theme.strength === STRENGTH_STRONG;
    return {
        top: strong ? 'rgba(255, 255, 255, 0.82)' : 'rgba(255, 255, 255, 0.68)',
        left: strong ? 'rgba(255, 255, 255, 0.52)' : 'rgba(255, 255, 255, 0.40)',
        right: 'rgba(255, 255, 255, 0.18)',
        bottom: 'rgba(255, 255, 255, 0.10)',
    };
}

export function glassShadowCss(theme) {
    if (theme.frost === FROST_LIGHT)
        return '0 8px 16px rgba(18, 22, 30, 0.16)';
    return '0 8px 16px rgba(0, 0, 0, 0.26)';
}

export function inkColorCss(theme, emphasis = 'primary') {
    if (theme.ink === INK_DARK) {
        if (emphasis === 'muted')
            return 'rgba(22, 26, 32, 0.72)';
        if (emphasis === 'secondary')
            return 'rgba(22, 26, 32, 0.84)';
        return 'rgba(16, 18, 24, 0.96)';
    }

    if (emphasis === 'muted')
        return 'rgba(255, 255, 255, 0.70)';
    if (emphasis === 'secondary')
        return 'rgba(255, 255, 255, 0.86)';
    return 'rgba(255, 255, 255, 0.96)';
}

export function scrimBackgroundCss(theme) {
    if (!theme.surface && theme.ink === INK_DARK && !theme.busy)
        return cardBackgroundCss({...theme, surface: true, frost: FROST_LIGHT});
    if (theme.busy || theme.strength !== STRENGTH_SOFT)
        return cardBackgroundCss(theme.surface ? theme : {...theme, surface: true});
    return 'transparent';
}

export function widgetSurfaceStyle(theme, {radius = GLASS_RADIUS, padding = ''} = {}) {
    const gradient = glassGradientCss(theme);
    const border = glassBorderSides(theme);
    const parts = [
        `background-color: ${cardBackgroundCss(theme)}`,
        'background-gradient-direction: vertical',
        `background-gradient-start: ${gradient.start}`,
        `background-gradient-end: ${gradient.end}`,
        `border-top: 1px solid ${border.top}`,
        `border-right: 1px solid ${border.right}`,
        `border-bottom: 1px solid ${border.bottom}`,
        `border-left: 1px solid ${border.left}`,
        `border-radius: ${radius}px`,
        `box-shadow: ${glassShadowCss(theme)}`,
    ];
    if (padding)
        parts.push(`padding: ${padding}`);
    return `${parts.join('; ')};`;
}

export function themeClassNames(theme) {
    return {
        ink: theme.ink === INK_DARK ? 'macos-lockscreen-ink-dark' : 'macos-lockscreen-ink-light',
        frost: theme.frost === FROST_LIGHT
            ? 'macos-lockscreen-frost-light'
            : 'macos-lockscreen-frost-dark',
        strength: `macos-lockscreen-frost-${theme.strength}`,
    };
}

export function regionFingerprint(rects = {}) {
    return Object.keys(rects).sort().map(key => {
        const rect = rects[key] ?? {};
        return `${key}:${Math.round(rect.x || 0)},${Math.round(rect.y || 0)},${Math.round(rect.width || 0)},${Math.round(rect.height || 0)}`;
    }).join('|');
}
