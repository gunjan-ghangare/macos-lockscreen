/* macos-lockscreen@gunjan-ghangare
 * GTK4 / Adwaita preferences for the macOS-style lock screen.
 */

import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences, gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

const WEIGHT_VALUES = ['sonoma', 'light', 'regular', 'medium', 'semibold'];
const FORMAT_VALUES = ['system', '12h', '24h'];

function comboRow(title, subtitle, labels, values, settings, key) {
    const model = new Gtk.StringList();
    for (const label of labels)
        model.append(label);

    const row = new Adw.ComboRow({
        title,
        subtitle,
        model,
    });

    const current = settings.get_string(key);
    const index = Math.max(0, values.indexOf(current));
    row.selected = index;

    row.connect('notify::selected', () => {
        const value = values[row.selected] ?? values[0];
        if (settings.get_string(key) !== value)
            settings.set_string(key, value);
    });

    settings.connect(`changed::${key}`, () => {
        const next = Math.max(0, values.indexOf(settings.get_string(key)));
        if (row.selected !== next)
            row.selected = next;
    });

    return row;
}

export default class MacOSLockScreenPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        window._settings = settings;
        window.set_default_size(560, 520);

        const page = new Adw.PreferencesPage({
            title: _('Lock Screen'),
            icon_name: 'preferences-desktop-wallpaper-symbolic',
        });
        window.add(page);

        const clockGroup = new Adw.PreferencesGroup({
            title: _('Clock'),
            description: _('The large lock screen clock stays locale-aware and follows the system time format unless overridden.'),
        });
        page.add(clockGroup);

        clockGroup.add(comboRow(
            _('Clock font weight'),
            _('Sonoma uses a light display weight. Tahoe-style options range from lighter to heavier.'),
            [
                _('Sonoma (default)'),
                _('Tahoe Light'),
                _('Regular'),
                _('Medium'),
                _('Semibold'),
            ],
            WEIGHT_VALUES,
            settings,
            'clock-font-weight'
        ));

        const opacityRow = new Adw.SpinRow({
            title: _('Clock opacity'),
            subtitle: _('How strongly the large clock shows over the wallpaper.'),
            adjustment: new Gtk.Adjustment({
                lower: 0.35,
                upper: 1.0,
                step_increment: 0.05,
                page_increment: 0.1,
                value: settings.get_double('clock-opacity'),
            }),
            digits: 2,
        });
        settings.bind('clock-opacity', opacityRow, 'value', Gio.SettingsBindFlags.DEFAULT);
        clockGroup.add(opacityRow);

        clockGroup.add(comboRow(
            _('Clock format'),
            _('Use the system 12-hour or 24-hour setting, or force one format on the lock screen.'),
            [
                _('System default'),
                _('12-hour'),
                _('24-hour'),
            ],
            FORMAT_VALUES,
            settings,
            'clock-format'
        ));

        const appearanceGroup = new Adw.PreferencesGroup({
            title: _('Appearance'),
            description: _('These options only affect the lock screen. The desktop top bar is left unchanged.'),
        });
        page.add(appearanceGroup);

        const badgeRow = new Adw.SwitchRow({
            title: _('Show logged-in badge'),
            subtitle: _('Display the small orange checkmark on the user avatar.'),
        });
        settings.bind('show-logged-in-badge', badgeRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        appearanceGroup.add(badgeRow);

        const statusRow = new Adw.SwitchRow({
            title: _('Show top-right status items'),
            subtitle: _('Keep the keyboard input source, battery, and network items on the lock screen.'),
        });
        settings.bind('show-status-items', statusRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        appearanceGroup.add(statusRow);
    }
}
