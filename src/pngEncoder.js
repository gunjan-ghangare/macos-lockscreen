/* macos-lockscreen@gunjan-ghangare
 * Tiny RGBA PNG writer used for frosted wallpaper and Liquid Glass card crops.
 * Kept free of GI imports so Node can unit-test the encoder.
 */

function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
        crc ^= bytes[i];
        for (let bit = 0; bit < 8; bit++)
            crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    return (crc ^ 0xffffffff) >>> 0;
}

function u32(value) {
    return [
        (value >>> 24) & 0xff,
        (value >>> 16) & 0xff,
        (value >>> 8) & 0xff,
        value & 0xff,
    ];
}

function chunk(type, data) {
    const typeBytes = [...type].map(ch => ch.charCodeAt(0));
    const body = Uint8Array.from([...typeBytes, ...data]);
    return Uint8Array.from([
        ...u32(data.length),
        ...body,
        ...u32(crc32(body)),
    ]);
}

function adler32(bytes) {
    let a = 1;
    let b = 0;
    for (let i = 0; i < bytes.length; i++) {
        a = (a + bytes[i]) % 65521;
        b = (b + a) % 65521;
    }
    return ((b << 16) | a) >>> 0;
}

function zlibStore(raw) {
    const blocks = [];
    for (let offset = 0; offset < raw.length; offset += 65535) {
        const slice = raw.subarray(offset, Math.min(raw.length, offset + 65535));
        const last = offset + 65535 >= raw.length ? 1 : 0;
        const len = slice.length;
        blocks.push(last, len & 0xff, (len >>> 8) & 0xff, (~len) & 0xff, ((~len) >>> 8) & 0xff, ...slice);
    }
    return Uint8Array.from([0x78, 0x01, ...blocks, ...u32(adler32(raw))]);
}

export function encodePngRgba(width, height, rgba) {
    const w = Math.max(1, Math.round(width) || 1);
    const h = Math.max(1, Math.round(height) || 1);
    const raw = new Uint8Array((w * 4 + 1) * h);
    for (let y = 0; y < h; y++) {
        const row = y * (w * 4 + 1);
        raw[row] = 0;
        raw.set(rgba.subarray(y * w * 4, (y + 1) * w * 4), row + 1);
    }

    const signature = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]);
    const ihdr = chunk('IHDR', Uint8Array.from([
        ...u32(w),
        ...u32(h),
        8,
        6,
        0,
        0,
        0,
    ]));
    const idat = chunk('IDAT', zlibStore(raw));
    const iend = chunk('IEND', new Uint8Array());
    const out = new Uint8Array(signature.length + ihdr.length + idat.length + iend.length);
    out.set(signature, 0);
    out.set(ihdr, signature.length);
    out.set(idat, signature.length + ihdr.length);
    out.set(iend, signature.length + ihdr.length + idat.length);
    return out;
}
