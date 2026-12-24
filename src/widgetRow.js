/* macos-lockscreen@gunjan-ghangare
 * Horizontal row that holds the Weather and Now Playing cards.
 */

import Clutter from 'gi://Clutter';
import GObject from 'gi://GObject';
import St from 'gi://St';

import {MacOSNowPlayingWidget} from './nowPlayingWidget.js';
import {MacOSWeatherWidget} from './weatherWidget.js';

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
        this._weather = new MacOSWeatherWidget(settings);
        this._nowPlaying = new MacOSNowPlayingWidget(settings);
        this.add_child(this._weather);
        this.add_child(this._nowPlaying);

        this._settings.connectObject('changed', () => this.syncSettings(), this);
        this.connectObject('destroy', () => this._onDestroy(), this);
        this.syncSettings();
    }

    syncSettings() {
        this._weather?.syncSettings();
        this._nowPlaying?.syncSettings();
        this.visible = Boolean(this._weather?.visible || this._nowPlaying?.visible);
        this.reactive = Boolean(this._nowPlaying?.visible);
    }

    _onDestroy() {
        this._settings = null;
        this._weather = null;
        this._nowPlaying = null;
    }
});
