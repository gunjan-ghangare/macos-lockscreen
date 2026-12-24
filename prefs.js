/* macos-lockscreen@gunjan-ghangare
 * GTK4 / Adwaita preferences for the macOS-style lock screen.
 */

import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences, gettext as _} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {SETTINGS_KEYS} from './src/constants.js';
import {
    isSupportedWallpaperPath,
    wallpaperBasename,
} from './src/wallpaperSettings.js';

const WEIGHT_VALUES = ['sonoma', 'light', 'regular', 'medium', 'semibold'];
const FORMAT_VALUES = ['system', '12h', '24h'];
const FIT_VALUES = ['cover', 'contain'];
const WEATHER_UNIT_VALUES = ['celsius', 'fahrenheit'];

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

function wallpaperSubtitle(settings) {
    const path = settings.get_string(SETTINGS_KEYS.customWallpaperPath);
    const name = wallpaperBasename(path);
    if (!name)
        return _('No image selected');
    if (!isSupportedWallpaperPath(path))
        return _('Selected file is not a supported image');
    try {
        const file = Gio.File.new_for_path(path);
        if (!file.query_exists(null))
            return _('Selected image is missing');
    } catch {
        return name;
    }
    return name;
}

function imageFilters() {
    const images = new Gtk.FileFilter();
    images.set_name(_('Images'));
    for (const mime of [
        'image/png',
        'image/jpeg',
        'image/webp',
        'image/bmp',
        'image/gif',
    ])
        images.add_mime_type(mime);

    const all = new Gtk.FileFilter();
    all.set_name(_('All files'));
    all.add_pattern('*');

    const store = new Gio.ListStore({item_type: Gtk.FileFilter});
    store.append(images);
    store.append(all);
    return store;
}

export default class MacOSLockScreenPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        window._settings = settings;
        window.set_default_size(620, 820);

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

        const wallpaperGroup = new Adw.PreferencesGroup({
            title: _('Lock Screen Wallpaper'),
            description: _('Choose a local image for the lock screen. If the file is missing, the normal lock screen background is used.'),
        });
        page.add(wallpaperGroup);

        const enableRow = new Adw.SwitchRow({
            title: _('Use custom wallpaper'),
            subtitle: _('Show the selected image on every lock screen monitor.'),
        });
        settings.bind(
            SETTINGS_KEYS.customWallpaperEnabled,
            enableRow,
            'active',
            Gio.SettingsBindFlags.DEFAULT
        );
        wallpaperGroup.add(enableRow);

        const imageRow = new Adw.ActionRow({
            title: _('Image'),
            subtitle: wallpaperSubtitle(settings),
        });
        const chooseButton = new Gtk.Button({
            label: _('Choose…'),
            valign: Gtk.Align.CENTER,
        });
        const clearButton = new Gtk.Button({
            label: _('Clear'),
            valign: Gtk.Align.CENTER,
        });
        imageRow.add_suffix(chooseButton);
        imageRow.add_suffix(clearButton);
        imageRow.activatable_widget = chooseButton;
        wallpaperGroup.add(imageRow);

        const syncImageRow = () => {
            imageRow.subtitle = wallpaperSubtitle(settings);
            const hasPath = Boolean(settings.get_string(SETTINGS_KEYS.customWallpaperPath));
            clearButton.sensitive = hasPath;
        };
        settings.connect(`changed::${SETTINGS_KEYS.customWallpaperPath}`, syncImageRow);
        syncImageRow();

        chooseButton.connect('clicked', () => {
            const dialog = new Gtk.FileDialog({
                title: _('Choose lock screen wallpaper'),
                filters: imageFilters(),
                modal: true,
            });
            dialog.open(window, null, (source, result) => {
                try {
                    const file = source.open_finish(result);
                    const path = file?.get_path();
                    if (!path)
                        return;
                    settings.set_string(SETTINGS_KEYS.customWallpaperPath, path);
                    settings.set_boolean(SETTINGS_KEYS.customWallpaperEnabled, true);
                } catch (e) {
                    if (!e.matches?.(Gtk.DialogError, Gtk.DialogError.DISMISSED))
                        console.warn(`macOS Lock Screen: wallpaper picker failed: ${e.message}`);
                }
            });
        });

        clearButton.connect('clicked', () => {
            settings.set_string(SETTINGS_KEYS.customWallpaperPath, '');
            settings.set_boolean(SETTINGS_KEYS.customWallpaperEnabled, false);
        });

        wallpaperGroup.add(comboRow(
            _('Fit'),
            _('Cover fills each monitor. Contain shows the whole image.'),
            [
                _('Cover'),
                _('Contain'),
            ],
            FIT_VALUES,
            settings,
            SETTINGS_KEYS.customWallpaperFit
        ));

        const scrimRow = new Adw.SpinRow({
            title: _('Darkening'),
            subtitle: _('Subtle scrim so the clock, name, and password field stay readable.'),
            adjustment: new Gtk.Adjustment({
                lower: 0.0,
                upper: 0.7,
                step_increment: 0.02,
                page_increment: 0.1,
                value: settings.get_double(SETTINGS_KEYS.customWallpaperScrim),
            }),
            digits: 2,
        });
        settings.bind(
            SETTINGS_KEYS.customWallpaperScrim,
            scrimRow,
            'value',
            Gio.SettingsBindFlags.DEFAULT
        );
        wallpaperGroup.add(scrimRow);

        const widgetsGroup = new Adw.PreferencesGroup({
            title: _('Lock Screen Widgets'),
            description: _('Weather uses Open-Meteo and stays available from the last reading when offline. Now Playing follows the active MPRIS media player.'),
        });
        page.add(widgetsGroup);

        const weatherRow = new Adw.SwitchRow({
            title: _('Weather widget'),
            subtitle: _('Show temperature, condition, and city on the lock screen.'),
        });
        settings.bind(
            SETTINGS_KEYS.weatherWidgetEnabled,
            weatherRow,
            'active',
            Gio.SettingsBindFlags.DEFAULT
        );
        widgetsGroup.add(weatherRow);

        const cityRow = new Adw.EntryRow({
            title: _('City'),
            text: settings.get_string(SETTINGS_KEYS.weatherCity),
        });
        const syncCity = () => {
            const city = cityRow.get_text().trim() || 'Nagpur';
            if (settings.get_string(SETTINGS_KEYS.weatherCity) !== city)
                settings.set_string(SETTINGS_KEYS.weatherCity, city);
        };
        cityRow.connect('changed', syncCity);
        cityRow.connect('apply', syncCity);
        settings.connect(`changed::${SETTINGS_KEYS.weatherCity}`, () => {
            const next = settings.get_string(SETTINGS_KEYS.weatherCity);
            if (cityRow.get_text() !== next)
                cityRow.set_text(next);
        });
        widgetsGroup.add(cityRow);

        widgetsGroup.add(comboRow(
            _('Temperature unit'),
            _('Celsius or Fahrenheit.'),
            [
                _('Celsius (°C)'),
                _('Fahrenheit (°F)'),
            ],
            WEATHER_UNIT_VALUES,
            settings,
            SETTINGS_KEYS.weatherUnit
        ));

        const nowPlayingRow = new Adw.SwitchRow({
            title: _('Now Playing widget'),
            subtitle: _('Show album art, title, and artist from Spotify, browsers, VLC, and other players.'),
        });
        settings.bind(
            SETTINGS_KEYS.nowPlayingEnabled,
            nowPlayingRow,
            'active',
            Gio.SettingsBindFlags.DEFAULT
        );
        widgetsGroup.add(nowPlayingRow);

        const controlsRow = new Adw.SwitchRow({
            title: _('Show playback buttons'),
            subtitle: _('Previous, Play/Pause, and Next on the lock screen.'),
        });
        settings.bind(
            SETTINGS_KEYS.nowPlayingShowControls,
            controlsRow,
            'active',
            Gio.SettingsBindFlags.DEFAULT
        );
        widgetsGroup.add(controlsRow);

        const hideNotificationsRow = new Adw.SwitchRow({
            title: _('Hide notifications until Ctrl+N'),
            subtitle: _('Keep the lock screen clear. Press Ctrl+N to show or hide notifications.'),
        });
        settings.bind(
            SETTINGS_KEYS.hideNotificationsUntilToggle,
            hideNotificationsRow,
            'active',
            Gio.SettingsBindFlags.DEFAULT
        );
        widgetsGroup.add(hideNotificationsRow);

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
