import assert from 'node:assert/strict';
import test from 'node:test';

import {
    anyInterfaceOnline,
    formatBatteryPercent,
    formatLoadAverage,
    formatRamUsed,
    formatUptime,
    networkStatusLabel,
    parseBatteryCapacity,
    parseLoadAverage,
    parseMeminfo,
    parseUptimeSeconds,
    systemDisplayState,
} from '../src/systemSettings.js';

test('parses load, memory, uptime, and battery readings', () => {
    assert.equal(parseLoadAverage('2.37 1.80 1.22 1/234 999'), 2.37);
    assert.equal(formatLoadAverage(2.37), '2.37');
    assert.equal(parseLoadAverage(''), null);

    const memory = parseMeminfo('MemTotal:       32768000 kB\nMemAvailable:    9552000 kB\n');
    assert.equal(formatRamUsed(memory.usedGb), `${memory.usedGb.toFixed(2)} GB`);
    assert.equal(formatRamUsed(22.15), '22.15 GB');

    assert.equal(parseUptimeSeconds('7322.12 100.0'), 7322.12);
    assert.equal(formatUptime(20 * 60), '20m');
    assert.equal(formatUptime(2 * 3600), '2h');
    assert.equal(formatUptime(3 * 86400), '3d');

    assert.equal(parseBatteryCapacity('78\n'), 78);
    assert.equal(formatBatteryPercent(78), '78%');
    assert.equal(networkStatusLabel(true), 'Connected');
    assert.equal(networkStatusLabel(false), 'Offline');
    assert.equal(anyInterfaceOnline(['down', 'up']), true);
    assert.equal(anyInterfaceOnline(['down']), false);
});

test('builds the System card display state', () => {
    const state = systemDisplayState({
        load: 2.37,
        batteryPercent: 78,
        usedGb: 22.15,
        uptimeSeconds: 90,
        networkConnected: true,
    });
    assert.equal(state.loadText, '2.37');
    assert.equal(state.batteryText, '78%');
    assert.equal(state.ramText, '22.15 GB');
    assert.equal(state.uptimeText, '1m');
    assert.equal(state.networkText, 'Connected');
});
