/* macos-lockscreen@gunjan-ghangare
 * Upper-center date and large semi-transparent clock with a round-dotted colon.
 * Uses a minute-aligned timer instead of GnomeDesktop.WallClock so unlock /
 * destroy cannot touch a disposed clock object.
 */

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Shell from 'gi://Shell';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {
    clockDateSizeForScreen,
    clockFontSizeForScreen,
    DEFAULT_CLOCK_SIZE,
} from './clockSettings.js';
import {
    CLOCK_WEIGHTS,
    DESKTOP_CLOCK_FORMAT_KEY,
    DESKTOP_INTERFACE_SCHEMA,
    SETTINGS_KEYS,
} from './constants.js';

function translateTimeFormat(format) {
    try {
        return Shell.util_translate_time_string(format);
    } catch {
        return format;
    }
}

function formatDate(dateTime) {
    const format = translateTimeFormat('%A, %-d %B');
    return dateTime?.format(format) ?? '';
}

export const MacOSLockClock = GObject.registerClass(
class MacOSLockClock extends St.BoxLayout {
    _init(settings) {
        super._init({
            style_class: 'macos-lockscreen-clock-block',
            orientation: Clutter.Orientation.VERTICAL,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.START,
            reactive: false,
        });

        this._settings = settings;
        this._desktopSettings = new Gio.Settings({schema_id: DESKTOP_INTERFACE_SCHEMA});
        this._timeoutId = 0;
        this._destroyed = false;
        this._fontSize = DEFAULT_CLOCK_SIZE;
        this._dateSize = 18;
        this._screenHeight = Math.round(Main.layoutManager?.primaryMonitor?.height || 0) || 1080;
        this._fontWeight = CLOCK_WEIGHTS.sonoma;
        this._ink = 'light';
        this._timeColor = 'rgba(255, 255, 255, 0.96)';
        this._dateColor = 'rgba(255, 255, 255, 0.92)';
        this._colonColor = 'rgba(255, 255, 255, 0.92)';

        this._dateLabel = new St.Label({
            style_class: 'macos-lockscreen-date',
            x_align: Clutter.ActorAlign.CENTER,
        });
        this.add_child(this._dateLabel);

        this._timeRow = new St.BoxLayout({
            style_class: 'macos-lockscreen-time-row',
            orientation: Clutter.Orientation.HORIZONTAL,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this.add_child(this._timeRow);

        this._hoursLabel = new St.Label({
            style_class: 'macos-lockscreen-time',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._minutesLabel = new St.Label({
            style_class: 'macos-lockscreen-time',
            y_align: Clutter.ActorAlign.CENTER,
        });

        this._colon = new St.BoxLayout({
            style_class: 'macos-lockscreen-colon',
            orientation: Clutter.Orientation.VERTICAL,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._colonDotTop = new St.Widget({style_class: 'macos-lockscreen-colon-dot'});
        this._colonDotBottom = new St.Widget({style_class: 'macos-lockscreen-colon-dot'});
        this._colon.add_child(this._colonDotTop);
        this._colon.add_child(this._colonDotBottom);

        this._timeRow.add_child(this._hoursLabel);
        this._timeRow.add_child(this._colon);
        this._timeRow.add_child(this._minutesLabel);

        this._desktopSettings.connectObject(
            `changed::${DESKTOP_CLOCK_FORMAT_KEY}`,
            () => this._updateClock(),
            this
        );
        this._settings.connectObject('changed', () => this.applySettings(), this);

        this.applySettings();
        this._scheduleNextTick();
        this.connectObject('destroy', () => this._onDestroy(), this);
    }

    applySettings() {
        if (this._destroyed || !this._settings)
            return;

        const weightKey = this._settings.get_string(SETTINGS_KEYS.clockFontWeight);
        this._fontWeight = CLOCK_WEIGHTS[weightKey] ?? CLOCK_WEIGHTS.sonoma;
        const opacity = Math.round(this._settings.get_double(SETTINGS_KEYS.clockOpacity) * 255);

        this._applyScale();
        this._timeRow.opacity = opacity;
        this._updateClock();
    }

    applyScale(screenHeight) {
        this._screenHeight = screenHeight;
        this._applyScale();
    }

    applyContrast(theme) {
        const darkInk = theme?.ink === 'dark';
        this._ink = darkInk ? 'dark' : 'light';
        this._timeColor = darkInk ? 'rgba(16, 18, 24, 0.96)' : 'rgba(255, 255, 255, 0.96)';
        this._dateColor = darkInk ? 'rgba(22, 26, 32, 0.88)' : 'rgba(255, 255, 255, 0.92)';
        this._colonColor = this._timeColor;
        this._applyLabelStyles();
    }

    _applyScale() {
        const preferred = this._settings?.get_int?.(SETTINGS_KEYS.clockSize);
        const fontSize = clockFontSizeForScreen(preferred, this._screenHeight);
        const dateSize = clockDateSizeForScreen(this._screenHeight, fontSize);
        if (fontSize === this._fontSize && dateSize === this._dateSize) {
            this._applyLabelStyles();
            return;
        }

        this._fontSize = fontSize;
        this._dateSize = dateSize;
        this._applyLabelStyles();
    }

    _applyLabelStyles() {
        const shadow = this._ink === 'dark'
            ? '0 1px 2px rgba(255, 255, 255, 0.35)'
            : '0 1px 2px rgba(0, 0, 0, 0.55)';
        const timeStyle = `font-weight: ${this._fontWeight}; font-size: ${this._fontSize}px; color: ${this._timeColor}; text-shadow: ${shadow};`;
        this._hoursLabel.style = timeStyle;
        this._minutesLabel.style = timeStyle;
        this._dateLabel.style = `font-size: ${this._dateSize}px; color: ${this._dateColor}; text-shadow: ${shadow};`;

        const dot = Math.max(7, Math.round(this._fontSize * 0.1));
        this._colonDotTop.set_size(dot, dot);
        this._colonDotBottom.set_size(dot, dot);
        this._colonDotTop.style = `background-color: ${this._colonColor};`;
        this._colonDotBottom.style = `background-color: ${this._colonColor};`;
        const colonPad = Math.max(12, Math.round(this._fontSize * 0.16));
        this._colon.style = `padding: ${colonPad}px 2px 0px 2px;`;
        this._colon.set_spacing?.(Math.max(12, Math.round(this._fontSize * 0.14)));
    }

    _use24HourClock() {
        const override = this._settings.get_string(SETTINGS_KEYS.clockFormat);
        if (override === '24h')
            return true;
        if (override === '12h')
            return false;
        return this._desktopSettings.get_string(DESKTOP_CLOCK_FORMAT_KEY) === '24h';
    }

    _updateClock() {
        if (this._destroyed || !this._settings)
            return;

        const now = GLib.DateTime.new_now_local();
        this._dateLabel.text = formatDate(now);

        const format = this._use24HourClock() ? '%H' : '%-l';
        this._hoursLabel.text = now.format(format)?.trim() ?? '';
        this._minutesLabel.text = now.format('%M') ?? '';
    }

    _scheduleNextTick() {
        this._clearTimer();
        if (this._destroyed)
            return;

        const now = GLib.DateTime.new_now_local();
        const delayMs = Math.max(250, (60 - now.get_second()) * 1000 - Math.floor(now.get_microsecond() / 1000));

        this._timeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, delayMs, () => {
            this._timeoutId = 0;
            this._updateClock();
            this._scheduleNextTick();
            return GLib.SOURCE_REMOVE;
        });
    }

    _clearTimer() {
        if (this._timeoutId) {
            GLib.source_remove(this._timeoutId);
            this._timeoutId = 0;
        }
    }

    _onDestroy() {
        this._destroyed = true;
        this._clearTimer();
        this._desktopSettings = null;
        this._settings = null;
    }
});
