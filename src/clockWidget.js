/* macos-lockscreen@gunjan-ghangare
 * Upper-center date and large semi-transparent clock with a round-dotted colon.
 */

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import GnomeDesktop from 'gi://GnomeDesktop';
import Shell from 'gi://Shell';
import St from 'gi://St';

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

function formatDate(date) {
    const format = translateTimeFormat('%A, %-d %B');
    const dt = GLib.DateTime.new_local(
        date.getFullYear(),
        date.getMonth() + 1,
        date.getDate(),
        date.getHours(),
        date.getMinutes(),
        date.getSeconds()
    );
    return dt?.format(format) ?? '';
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

        this._wallClock = new GnomeDesktop.WallClock({time_only: true});
        this._wallClock.connectObject('notify::clock', () => this._updateClock(), this);
        this._desktopSettings.connectObject(
            `changed::${DESKTOP_CLOCK_FORMAT_KEY}`,
            () => this._updateClock(),
            this
        );
        this._settings.connectObject('changed', () => this.applySettings(), this);

        this.applySettings();
        this.connect('destroy', () => this._onDestroy());
    }

    applySettings() {
        const weightKey = this._settings.get_string(SETTINGS_KEYS.clockFontWeight);
        const weight = CLOCK_WEIGHTS[weightKey] ?? CLOCK_WEIGHTS.sonoma;
        const opacity = Math.round(this._settings.get_double(SETTINGS_KEYS.clockOpacity) * 255);
        const timeStyle = `font-weight: ${weight};`;

        this._hoursLabel.style = timeStyle;
        this._minutesLabel.style = timeStyle;
        this._timeRow.opacity = opacity;
        this._updateClock();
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
        const now = GLib.DateTime.new_now_local();
        this._dateLabel.text = formatDate(new Date());

        const format = this._use24HourClock() ? '%H' : '%-l';
        const hours = now.format(format)?.trim() ?? '';
        const minutes = now.format('%M') ?? '';

        this._hoursLabel.text = hours;
        this._minutesLabel.text = minutes;
    }

    _onDestroy() {
        this._wallClock?.run_dispose();
        this._wallClock = null;
        this._desktopSettings = null;
        this._settings = null;
    }
});
