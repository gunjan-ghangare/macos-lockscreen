/* macos-lockscreen@gunjan-ghangare
 * Creates the Weather, System, and Now Playing widgets independently so a
 * single widget failure cannot break the rest of the lock screen restyle.
 */

import {MacOSNowPlayingWidget} from './nowPlayingWidget.js';
import {MacOSSystemWidget} from './systemWidget.js';
import {MacOSWeatherWidget} from './weatherWidget.js';

function createWidget(factory, label) {
    try {
        return factory();
    } catch (e) {
        logError(e, `macOS Lock Screen: failed to create the ${label} widget`);
        return null;
    }
}

export class MacOSLockWidgets {
    constructor(settings) {
        this._settings = settings;
        this.weather = createWidget(() => new MacOSWeatherWidget(settings), 'Weather');
        this.system = createWidget(() => new MacOSSystemWidget(settings), 'System');
        this.nowPlaying = createWidget(() => new MacOSNowPlayingWidget(settings), 'Now Playing');
    }

    get actors() {
        return [this.weather, this.system, this.nowPlaying].filter(Boolean);
    }

    get visible() {
        return this.actors.some(actor => actor.visible);
    }

    syncSettings() {
        for (const [actor, label] of [
            [this.weather, 'Weather'],
            [this.system, 'System'],
            [this.nowPlaying, 'Now Playing'],
        ]) {
            try {
                actor?.syncSettings();
            } catch (e) {
                logError(e, `macOS Lock Screen: ${label} widget update failed`);
            }
        }
    }

    setMediaPointerHandler(handler) {
        this.nowPlaying?.setMediaPointerHandler?.(handler);
    }

    setActive(active) {
        try {
            this.system?.setActive(active);
        } catch (e) {
            logError(e, 'macOS Lock Screen: System widget timer update failed');
        }
        try {
            this.nowPlaying?.setActive(active);
        } catch (e) {
            logError(e, 'macOS Lock Screen: Now Playing timer update failed');
        }
    }

    destroy() {
        for (const actor of this.actors) {
            try {
                actor.destroy();
            } catch {
                // Actor may already be destroyed.
            }
        }
        this.weather = null;
        this.system = null;
        this.nowPlaying = null;
        this._settings = null;
    }
}
