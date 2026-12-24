/* macos-lockscreen@gunjan-ghangare
 * Pure parsers for lock screen system stats. No GI imports so Node can
 * unit-test load, memory, uptime, battery, and network formatting.
 */

export const SYSTEM_REFRESH_MS = 8000;

export function parseLoadAverage(raw) {
    const first = String(raw ?? '').trim().split(/\s+/)[0];
    if (!first)
        return null;
    const value = Number(first);
    return Number.isFinite(value) ? value : null;
}

export function formatLoadAverage(value) {
    if (!Number.isFinite(Number(value)))
        return '—';
    return Number(value).toFixed(2);
}

export function parseMeminfo(raw) {
    const text = String(raw ?? '');
    const total = matchKb(text, 'MemTotal');
    const available = matchKb(text, 'MemAvailable');
    if (!Number.isFinite(total) || total <= 0)
        return null;

    const avail = Number.isFinite(available) ? available : matchKb(text, 'MemFree');
    const usedKb = Math.max(0, total - (Number.isFinite(avail) ? avail : 0));
    return {
        totalKb: total,
        availableKb: Number.isFinite(avail) ? avail : 0,
        usedKb,
        usedGb: usedKb / (1024 * 1024),
    };
}

function matchKb(text, key) {
    const match = text.match(new RegExp(`^${key}:\\s+(\\d+)`, 'm'));
    return match ? Number(match[1]) : NaN;
}

export function formatRamUsed(usedGb) {
    if (!Number.isFinite(Number(usedGb)))
        return '—';
    return `${Number(usedGb).toFixed(2)} GB`;
}

export function parseUptimeSeconds(raw) {
    const first = String(raw ?? '').trim().split(/\s+/)[0];
    if (!first)
        return null;
    const value = Number(first);
    return Number.isFinite(value) && value >= 0 ? value : null;
}

export function formatUptime(seconds) {
    if (!Number.isFinite(Number(seconds)) || Number(seconds) < 0)
        return '—';

    const total = Math.floor(Number(seconds));
    const days = Math.floor(total / 86400);
    const hours = Math.floor((total % 86400) / 3600);
    const minutes = Math.floor((total % 3600) / 60);

    if (days > 0)
        return `${days}d`;
    if (hours > 0)
        return `${hours}h`;
    return `${Math.max(0, minutes)}m`;
}

export function formatBatteryPercent(percent) {
    if (!Number.isFinite(Number(percent)))
        return '—';
    return `${Math.round(Number(percent))}%`;
}

export function parseBatteryCapacity(raw) {
    const value = Number(String(raw ?? '').trim());
    if (!Number.isFinite(value))
        return null;
    return Math.max(0, Math.min(100, value));
}

export function networkStatusLabel(connected) {
    return connected ? 'Connected' : 'Offline';
}

export function anyInterfaceOnline(states = []) {
    return (Array.isArray(states) ? states : []).some(state => {
        const value = String(state ?? '').trim().toLowerCase();
        return value === 'up' || value === 'unknown';
    });
}

export function systemDisplayState(snapshot = {}) {
    return {
        loadText: formatLoadAverage(snapshot.load),
        batteryText: formatBatteryPercent(snapshot.batteryPercent),
        ramText: formatRamUsed(snapshot.usedGb),
        uptimeText: formatUptime(snapshot.uptimeSeconds),
        networkText: networkStatusLabel(Boolean(snapshot.networkConnected)),
        networkConnected: Boolean(snapshot.networkConnected),
    };
}
