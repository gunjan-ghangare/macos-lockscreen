/* macos-lockscreen@gunjan-ghangare
 * Pure helpers for a one-shot frosted wallpaper. Downscale, multi-pass box
 * blur, and screen fitting stay free of GI imports so Node can unit-test them.
 */

export const BLUR_DOWNSCALE = 4;
export const BLUR_RADIUS = 5;
export const BLUR_PASSES = 4;

function clampByte(value) {
    return Math.max(0, Math.min(255, Math.round(value)));
}

export function readRgbaPixel(buffer, width, height, stride, x, y, format = 'rgba') {
    const px = Math.max(0, Math.min(width - 1, Math.round(x)));
    const py = Math.max(0, Math.min(height - 1, Math.round(y)));
    const index = py * (stride || width * 4) + px * 4;
    const c0 = buffer[index] ?? 0;
    const c1 = buffer[index + 1] ?? 0;
    const c2 = buffer[index + 2] ?? 0;
    const c3 = buffer[index + 3] ?? 255;
    if (format === 'bgra')
        return [c2, c1, c0, c3];
    if (format === 'argb')
        return [c1, c2, c3, c0];
    return [c0, c1, c2, c3];
}

export function downscaleRgba({
    buffer,
    width,
    height,
    stride = 0,
    format = 'rgba',
    factor = BLUR_DOWNSCALE,
    scrim = 0,
} = {}) {
    const srcW = Math.max(1, Number(width) || 1);
    const srcH = Math.max(1, Number(height) || 1);
    const scale = Math.max(1, Math.round(Number(factor) || BLUR_DOWNSCALE));
    const dstW = Math.max(1, Math.round(srcW / scale));
    const dstH = Math.max(1, Math.round(srcH / scale));
    const out = new Uint8Array(dstW * dstH * 4);
    const darken = Math.max(0, Math.min(1, Number(scrim) || 0));

    for (let y = 0; y < dstH; y++) {
        for (let x = 0; x < dstW; x++) {
            let r = 0;
            let g = 0;
            let b = 0;
            let a = 0;
            let count = 0;
            const x0 = Math.floor((x * srcW) / dstW);
            const y0 = Math.floor((y * srcH) / dstH);
            const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * srcW) / dstW));
            const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * srcH) / dstH));
            for (let sy = y0; sy < y1; sy++) {
                for (let sx = x0; sx < x1; sx++) {
                    const pixel = readRgbaPixel(buffer, srcW, srcH, stride, sx, sy, format);
                    r += pixel[0];
                    g += pixel[1];
                    b += pixel[2];
                    a += pixel[3];
                    count += 1;
                }
            }
            const i = (y * dstW + x) * 4;
            out[i] = clampByte((r / count) * (1 - darken));
            out[i + 1] = clampByte((g / count) * (1 - darken));
            out[i + 2] = clampByte((b / count) * (1 - darken));
            out[i + 3] = clampByte(a / count);
        }
    }

    return {buffer: out, width: dstW, height: dstH, stride: dstW * 4, format: 'rgba'};
}

function blurPass(src, dst, width, height, radius, horizontal) {
    const span = radius * 2 + 1;
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            let r = 0;
            let g = 0;
            let b = 0;
            let a = 0;
            for (let k = -radius; k <= radius; k++) {
                const sx = horizontal ? Math.max(0, Math.min(width - 1, x + k)) : x;
                const sy = horizontal ? y : Math.max(0, Math.min(height - 1, y + k));
                const i = (sy * width + sx) * 4;
                r += src[i];
                g += src[i + 1];
                b += src[i + 2];
                a += src[i + 3];
            }
            const o = (y * width + x) * 4;
            dst[o] = clampByte(r / span);
            dst[o + 1] = clampByte(g / span);
            dst[o + 2] = clampByte(b / span);
            dst[o + 3] = clampByte(a / span);
        }
    }
}

export function boxBlurRgba(buffer, width, height, radius = BLUR_RADIUS, passes = BLUR_PASSES) {
    const src = buffer instanceof Uint8Array ? buffer : Uint8Array.from(buffer ?? []);
    const w = Math.max(1, Number(width) || 1);
    const h = Math.max(1, Number(height) || 1);
    const r = Math.max(1, Math.round(Number(radius) || BLUR_RADIUS));
    const n = Math.max(1, Math.round(Number(passes) || BLUR_PASSES));
    let current = Uint8Array.from(src);
    let next = new Uint8Array(current.length);

    for (let pass = 0; pass < n; pass++) {
        blurPass(current, next, w, h, r, true);
        blurPass(next, current, w, h, r, false);
    }

    return current;
}

export function fitWallpaperToScreen({
    buffer,
    width,
    height,
    stride = 0,
    format = 'rgba',
    screenWidth,
    screenHeight,
    fit = 'cover',
    scrim = 0,
} = {}) {
    const srcW = Math.max(1, Number(width) || 1);
    const srcH = Math.max(1, Number(height) || 1);
    const dstW = Math.max(1, Math.round(Number(screenWidth) || srcW));
    const dstH = Math.max(1, Math.round(Number(screenHeight) || srcH));
    const mode = String(fit ?? 'cover');
    const out = new Uint8Array(dstW * dstH * 4);
    const darken = Math.max(0, Math.min(1, Number(scrim) || 0));

    let scaleX = dstW / srcW;
    let scaleY = dstH / srcH;
    if (mode === 'contain') {
        const scale = Math.min(scaleX, scaleY);
        scaleX = scale;
        scaleY = scale;
    } else if (mode !== 'stretch') {
        const scale = Math.max(scaleX, scaleY);
        scaleX = scale;
        scaleY = scale;
    }

    const dispW = srcW * scaleX;
    const dispH = srcH * scaleY;
    const offX = (dstW - dispW) / 2;
    const offY = (dstH - dispH) / 2;

    for (let y = 0; y < dstH; y++) {
        for (let x = 0; x < dstW; x++) {
            const i = (y * dstW + x) * 4;
            const sx = (x - offX) / scaleX;
            const sy = (y - offY) / scaleY;
            if (sx < 0 || sy < 0 || sx >= srcW || sy >= srcH) {
                out[i] = 0;
                out[i + 1] = 0;
                out[i + 2] = 0;
                out[i + 3] = 255;
                continue;
            }
            const pixel = readRgbaPixel(buffer, srcW, srcH, stride, sx, sy, format);
            out[i] = clampByte(pixel[0] * (1 - darken));
            out[i + 1] = clampByte(pixel[1] * (1 - darken));
            out[i + 2] = clampByte(pixel[2] * (1 - darken));
            out[i + 3] = pixel[3];
        }
    }

    return {buffer: out, width: dstW, height: dstH, stride: dstW * 4, format: 'rgba'};
}

export function buildFrostedWallpaper(source, {
    screenWidth,
    screenHeight,
    fit = 'cover',
    scrim = 0,
    factor = BLUR_DOWNSCALE,
} = {}) {
    const scale = Math.max(1, Math.round(Number(factor) || BLUR_DOWNSCALE));
    const fitted = fitWallpaperToScreen({
        ...source,
        screenWidth: Math.max(1, Math.round((Number(screenWidth) || source.width || 1) / scale)),
        screenHeight: Math.max(1, Math.round((Number(screenHeight) || source.height || 1) / scale)),
        fit,
        scrim,
    });
    const blurred = saturateRgba(boxBlurRgba(fitted.buffer, fitted.width, fitted.height), 1.2);
    return {
        buffer: blurred,
        width: fitted.width,
        height: fitted.height,
        stride: fitted.width * 4,
        format: 'rgba',
        screenWidth: Math.max(1, Math.round(Number(screenWidth) || fitted.width)),
        screenHeight: Math.max(1, Math.round(Number(screenHeight) || fitted.height)),
    };
}

function roundedAlpha(x, y, width, height, radius) {
    const r = Math.max(0, Math.min(radius, width / 2, height / 2));
    const cx = Math.min(Math.max(x + 0.5, r), width - r);
    const cy = Math.min(Math.max(y + 0.5, r), height - r);
    const dist = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
    if (dist <= r - 0.6)
        return 255;
    if (dist >= r + 0.6)
        return 0;
    return Math.round(255 * (r + 0.6 - dist));
}

export function bakeFrostedCard({
    frost,
    screenWidth,
    screenHeight,
    rect,
    radius = 26,
    tint = {r: 12, g: 18, b: 16, a: 0.22},
} = {}) {
    const cardW = Math.max(1, Math.round(rect?.width || 1));
    const cardH = Math.max(1, Math.round(rect?.height || 1));
    const out = new Uint8Array(cardW * cardH * 4);
    const frostW = Math.max(1, frost?.width || 1);
    const frostH = Math.max(1, frost?.height || 1);
    const screenW = Math.max(1, Number(screenWidth) || frostW);
    const screenH = Math.max(1, Number(screenHeight) || frostH);
    const originX = Number(rect?.x) || 0;
    const originY = Number(rect?.y) || 0;
    const tintA = Math.max(0, Math.min(1, Number(tint.a) || 0));

    for (let y = 0; y < cardH; y++) {
        for (let x = 0; x < cardW; x++) {
            const sx = ((originX + x + 0.5) / screenW) * frostW;
            const sy = ((originY + y + 0.5) / screenH) * frostH;
            const pixel = readRgbaPixel(
                frost.buffer,
                frostW,
                frostH,
                frost.stride || frostW * 4,
                sx,
                sy,
                frost.format || 'rgba'
            );
            const i = (y * cardW + x) * 4;
            out[i] = clampByte(pixel[0] * (1 - tintA) + (tint.r ?? 18) * tintA);
            out[i + 1] = clampByte(pixel[1] * (1 - tintA) + (tint.g ?? 22) * tintA);
            out[i + 2] = clampByte(pixel[2] * (1 - tintA) + (tint.b ?? 28) * tintA);
            out[i + 3] = roundedAlpha(x, y, cardW, cardH, radius);
        }
    }

    return {buffer: out, width: cardW, height: cardH, stride: cardW * 4, format: 'rgba'};
}

export function brightenRgba(buffer, amount = 1.16) {
    const src = buffer instanceof Uint8Array ? buffer : Uint8Array.from(buffer ?? []);
    const out = new Uint8Array(src.length);
    const gain = Math.max(0, Number(amount) || 1);
    for (let i = 0; i < src.length; i += 4) {
        out[i] = clampByte(src[i] * gain);
        out[i + 1] = clampByte(src[i + 1] * gain);
        out[i + 2] = clampByte(src[i + 2] * gain);
        out[i + 3] = src[i + 3];
    }
    return out;
}

export function saturateRgba(buffer, amount = 1.2) {
    const src = buffer instanceof Uint8Array ? buffer : Uint8Array.from(buffer ?? []);
    const out = new Uint8Array(src.length);
    const sat = Math.max(0, Number(amount) || 1);
    for (let i = 0; i < src.length; i += 4) {
        const r = src[i];
        const g = src[i + 1];
        const b = src[i + 2];
        const gray = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        out[i] = clampByte(gray + (r - gray) * sat);
        out[i + 1] = clampByte(gray + (g - gray) * sat);
        out[i + 2] = clampByte(gray + (b - gray) * sat);
        out[i + 3] = src[i + 3];
    }
    return out;
}

export function pixelVariance(buffer, stride, width, height) {
    if (!buffer?.length || width <= 0 || height <= 0)
        return 0;
    const rowStride = stride || width * 4;
    let min = 255 * 3;
    let max = 0;
    const stepX = Math.max(1, Math.floor(width / 24));
    const stepY = Math.max(1, Math.floor(height / 16));
    for (let y = 0; y < height; y += stepY) {
        for (let x = 0; x < width; x += stepX) {
            const index = y * rowStride + x * 4;
            const value = (buffer[index] ?? 0) + (buffer[index + 1] ?? 0) + (buffer[index + 2] ?? 0);
            min = Math.min(min, value);
            max = Math.max(max, value);
        }
    }
    return Math.max(0, max - min);
}

export function frostBlurChangesSharpPixels(before, after) {
    if (!before?.length || !after?.length || before.length !== after.length)
        return false;
    let delta = 0;
    for (let i = 0; i < before.length; i += 4)
        delta += Math.abs(before[i] - after[i]);
    return delta > 0;
}
