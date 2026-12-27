/* macos-lockscreen@gunjan-ghangare
 * Translucent System card. Reads lightweight load, memory, uptime, battery,
 * and network values on a low-frequency timer only while the lock screen is
 * visible.
 */

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';

import {enumerateChildNames, isIoCancelled, loadFileText} from './asyncIo.js';
import {inkColorCss, textShadowCss} from './adaptiveTheme.js';
import {SETTINGS_KEYS} from './constants.js';
import {
    SYSTEM_REFRESH_MS,
    anyInterfaceOnline,
    parseBatteryCapacity,
    parseLoadAverage,
    parseMeminfo,
    parseUptimeSeconds,
    systemDisplayState,
} from './systemSettings.js';

async function readText(path, cancellable) {
    return loadFileText(path, cancellable);
}

async function readBatteryPercent(cancellable) {
    for (const name of ['BAT0', 'BAT1', 'BAT2', 'BATT']) {
        const capacity = parseBatteryCapacity(
            await readText(`/sys/class/power_supply/${name}/capacity`, cancellable)
        );
        if (capacity !== null)
            return capacity;
    }
    return null;
}

async function readNetworkConnected(cancellable) {
    try {
        const monitor = Gio.NetworkMonitor.get_default();
        if (monitor)
            return Boolean(monitor.get_network_available());
    } catch {
        // Fall through to sysfs link state.
    }

    const states = [];
    try {
        const names = await enumerateChildNames('/sys/class/net', cancellable);
        for (const name of names) {
            if (name && name !== 'lo')
                states.push((await readText(`/sys/class/net/${name}/operstate`, cancellable)).trim());
        }
    } catch (e) {
        if (isIoCancelled(e))
            return false;
        return false;
    }
    return anyInterfaceOnline(states);
}

function makeStatRow(iconName) {
    const row = new St.BoxLayout({
        style_class: 'macos-lockscreen-system-stat',
        orientation: Clutter.Orientation.HORIZONTAL,
        y_align: Clutter.ActorAlign.CENTER,
    });
    const icon = new St.Icon({
        style_class: 'macos-lockscreen-system-stat-icon',
        icon_name: iconName,
        icon_size: 12,
        y_align: Clutter.ActorAlign.CENTER,
        style: 'color: rgba(255, 255, 255, 0.88);',
    });
    const label = new St.Label({
        style_class: 'macos-lockscreen-system-stat-value',
        text: '—',
        y_align: Clutter.ActorAlign.CENTER,
    });
    row.add_child(icon);
    row.add_child(label);
    return {row, icon, label};
}

export const MacOSSystemWidget = GObject.registerClass(
class MacOSSystemWidget extends St.BoxLayout {
    _init(settings) {
        super._init({
            style_class: 'macos-lockscreen-system',
            orientation: Clutter.Orientation.VERTICAL,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
            reactive: false,
            track_hover: false,
            clip_to_allocation: true,
        });

        this._settings = settings;
        this._theme = null;
        this._timeoutId = 0;
        this._destroyed = false;
        this._active = false;
        this._refreshing = false;
        this._pendingRefresh = false;
        this._upowerProxy = null;
        this._cancellable = new Gio.Cancellable();

        this._header = new St.Label({
            style_class: 'macos-lockscreen-system-header',
            text: '•  System',
        });
        this.add_child(this._header);

        const body = new St.BoxLayout({
            style_class: 'macos-lockscreen-system-body',
            orientation: Clutter.Orientation.HORIZONTAL,
        });
        this.add_child(body);

        const loadCol = new St.BoxLayout({
            style_class: 'macos-lockscreen-system-load',
            orientation: Clutter.Orientation.VERTICAL,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._loadLabel = new St.Label({
            style_class: 'macos-lockscreen-system-load-value',
            text: '—',
        });
        this._loadCaption = new St.Label({
            style_class: 'macos-lockscreen-system-load-caption',
            text: 'Load',
        });
        loadCol.add_child(this._loadLabel);
        loadCol.add_child(this._loadCaption);
        body.add_child(loadCol);

        const stats = new St.BoxLayout({
            style_class: 'macos-lockscreen-system-stats',
            orientation: Clutter.Orientation.VERTICAL,
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._battery = makeStatRow('battery-good-symbolic');
        this._ram = makeStatRow('drive-harddisk-symbolic');
        this._uptime = makeStatRow('preferences-system-time-symbolic');
        this._network = makeStatRow('network-transmit-receive-symbolic');
        stats.add_child(this._battery.row);
        stats.add_child(this._ram.row);
        stats.add_child(this._uptime.row);
        stats.add_child(this._network.row);
        body.add_child(stats);

        this._settings.connectObject('changed', () => this.syncSettings(), this);
        this.connectObject('destroy', () => this._onDestroy(), this);
        this._connectUpower();
        this.syncSettings();
    }

    applyContrast(theme) {
        this._theme = theme ?? null;
        const primary = theme ? inkColorCss(theme, 'primary') : '#ffffff';
        const muted = theme ? inkColorCss(theme, 'muted') : 'rgba(255, 255, 255, 0.72)';
        const secondary = theme ? inkColorCss(theme, 'secondary') : 'rgba(255, 255, 255, 0.92)';
        const icon = theme ? inkColorCss(theme, 'secondary') : 'rgba(255, 255, 255, 0.88)';
        const shadow = textShadowCss(theme);
        this._header.style = `color: ${muted}; text-shadow: ${shadow};`;
        this._loadLabel.style = `color: ${primary}; text-shadow: ${shadow};`;
        this._loadCaption.style = `color: ${muted}; text-shadow: ${shadow};`;
        for (const stat of [this._battery, this._ram, this._uptime, this._network]) {
            stat.label.style = `color: ${secondary}; text-shadow: ${shadow};`;
            stat.icon.style = `color: ${icon};`;
        }
    }

    setActive(active) {
        this._active = Boolean(active);
        if (this._active && this.visible)
            this._startTimer();
        else
            this._clearTimer();
        if (this._active)
            this._refreshStats();
    }

    syncSettings() {
        if (this._destroyed || !this._settings)
            return;

        const enabled = this._settings.get_boolean(SETTINGS_KEYS.systemWidgetEnabled);
        this.visible = enabled;
        if (!enabled) {
            this._clearTimer();
            return;
        }

        this._refreshStats();
        if (this._active)
            this._startTimer();
    }

    _connectUpower() {
        try {
            Gio.DBusProxy.new_for_bus(
                Gio.BusType.SYSTEM,
                Gio.DBusProxyFlags.NONE,
                null,
                'org.freedesktop.UPower',
                '/org/freedesktop/UPower/devices/DisplayDevice',
                'org.freedesktop.UPower.Device',
                this._cancellable,
                (_source, result) => {
                    if (this._destroyed)
                        return;
                    try {
                        this._upowerProxy = Gio.DBusProxy.new_for_bus_finish(result);
                    } catch (e) {
                        if (!isIoCancelled(e))
                            this._upowerProxy = null;
                    }
                }
            );
        } catch {
            this._upowerProxy = null;
        }
    }

    _readUpowerBatteryPercent() {
        try {
            const value = this._upowerProxy?.get_cached_property('Percentage');
            const unpacked = value?.deep_unpack?.() ?? value;
            if (Number.isFinite(Number(unpacked)))
                return Number(unpacked);
        } catch {
            // Fall back to sysfs.
        }

        return null;
    }

    async _refreshStats() {
        if (this._destroyed)
            return;
        if (this._refreshing) {
            this._pendingRefresh = true;
            return;
        }

        this._refreshing = true;
        try {
            const [memText, loadText, uptimeText, sysfsBattery, networkConnected] = await Promise.all([
                readText('/proc/meminfo', this._cancellable),
                readText('/proc/loadavg', this._cancellable),
                readText('/proc/uptime', this._cancellable),
                readBatteryPercent(this._cancellable),
                readNetworkConnected(this._cancellable),
            ]);
            if (this._destroyed)
                return;

            const memory = parseMeminfo(memText);
            const state = systemDisplayState({
                load: parseLoadAverage(loadText),
                batteryPercent: this._readUpowerBatteryPercent() ?? sysfsBattery,
                usedGb: memory?.usedGb,
                uptimeSeconds: parseUptimeSeconds(uptimeText),
                networkConnected,
            });

            this._loadLabel.text = state.loadText;
            this._battery.label.text = state.batteryText;
            this._ram.label.text = state.ramText;
            this._uptime.label.text = state.uptimeText;
            this._network.label.text = state.networkText;
            this._network.icon.icon_name = state.networkConnected
                ? 'network-transmit-receive-symbolic'
                : 'network-offline-symbolic';
        } catch (e) {
            if (!this._destroyed && !isIoCancelled(e))
                logError(e, 'macOS Lock Screen: system widget refresh failed');
        } finally {
            this._refreshing = false;
            if (this._pendingRefresh && !this._destroyed) {
                this._pendingRefresh = false;
                this._refreshStats();
            }
        }
    }

    _startTimer() {
        if (this._timeoutId || this._destroyed)
            return;

        this._timeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, SYSTEM_REFRESH_MS, () => {
            if (this._destroyed || !this._active || !this.visible) {
                this._timeoutId = 0;
                return GLib.SOURCE_REMOVE;
            }
            this._refreshStats();
            return GLib.SOURCE_CONTINUE;
        });
    }

    _clearTimer() {
        if (this._timeoutId) {
            GLib.Source.remove(this._timeoutId);
            this._timeoutId = 0;
        }
    }

    _onDestroy() {
        this._destroyed = true;
        this._active = false;
        this._pendingRefresh = false;
        this._clearTimer();
        try {
            this._cancellable?.cancel();
        } catch {
            // Ignore cancellation races.
        }
        this._cancellable = null;
        this._upowerProxy = null;
        this._settings = null;
    }
});
