/* macos-lockscreen@gunjan-ghangare
 * Horizontal row that holds the Weather and Now Playing cards.
 * A single widget failure is logged and skipped so the rest of the lock
 * screen restyle can continue.
 */

import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import St from 'gi://St';

import {MacOSNowPlayingWidget} from './nowPlayingWidget.js';
import {MacOSWeatherWidget} from './weatherWidget.js';

function createWidget(factory, label) {
    try {
        return factory();
    } catch (e) {
        logError(e, `macOS Lock Screen: failed to create the ${label} widget`);
        return null;
    }
}

export const MacOSWidgetRow = GObject.registerClass(
class MacOSWidgetRow extends St.BoxLayout {
    _init(settings) {
        super._init({
            style_class: 'macos-lockscreen-widget-row',
            orientation: Clutter.Orientation.HORIZONTAL,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
            reactive: true,
            track_hover: false,
        });

        this._settings = settings;
        this._weather = createWidget(() => new MacOSWeatherWidget(settings), 'Weather');
        this._nowPlaying = createWidget(() => new MacOSNowPlayingWidget(settings), 'Now Playing');
        if (this._weather)
            this.add_child(this._weather);
        if (this._nowPlaying)
            this.add_child(this._nowPlaying);

        this._settings.connectObject('changed', () => this.syncSettings(), this);
        this.connectObject('destroy', () => this._onDestroy(), this);
        this.syncSettings();
    }

    syncSettings() {
        try {
            this._weather?.syncSettings();
        } catch (e) {
            logError(e, 'macOS Lock Screen: Weather widget update failed');
        }

        try {
            this._nowPlaying?.syncSettings();
        } catch (e) {
            logError(e, 'macOS Lock Screen: Now Playing widget update failed');
        }

        this.visible = Boolean(this._weather?.visible || this._nowPlaying?.visible);
        this.reactive = Boolean(this._nowPlaying?.visible);
    }

    _onDestroy() {
        this._settings = null;
        this._weather = null;
        this._nowPlaying = null;
    }
});
