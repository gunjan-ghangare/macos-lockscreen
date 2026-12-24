/* macos-lockscreen@gunjan-ghangare
 * Compact translucent weather card. Shows the last cached reading immediately
 * and refreshes Open-Meteo in the background about every 30 minutes.
 */

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';

import {SETTINGS_KEYS} from './constants.js';
import {createHttpSession, fetchJson} from './httpClient.js';
import {
    WEATHER_REFRESH_MS,
    forecastUrl,
    geocodeUrl,
    isWeatherCacheFresh,
    normalizeCity,
    normalizeWeatherUnit,
    parseForecastResponse,
    parseGeocodeResponse,
    parseWeatherCache,
    serializeWeatherCache,
    weatherDisplayState,
} from './weatherSettings.js';

export const MacOSWeatherWidget = GObject.registerClass(
class MacOSWeatherWidget extends St.BoxLayout {
    _init(settings) {
        super._init({
            style_class: 'macos-lockscreen-widget macos-lockscreen-weather',
            orientation: Clutter.Orientation.HORIZONTAL,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
            reactive: false,
            track_hover: false,
        });

        this._settings = settings;
        this._session = createHttpSession();
        this._cancellable = new Gio.Cancellable();
        this._timeoutId = 0;
        this._destroyed = false;
        this._fetching = false;
        this._placeCache = null;

        this._icon = new St.Icon({
            style_class: 'macos-lockscreen-weather-icon',
            icon_name: 'weather-few-clouds-symbolic',
            icon_size: 28,
            y_align: Clutter.ActorAlign.CENTER,
            style: 'color: rgba(255, 255, 255, 0.92);',
        });
        this.add_child(this._icon);

        this._text = new St.BoxLayout({
            style_class: 'macos-lockscreen-weather-text',
            orientation: Clutter.Orientation.VERTICAL,
            y_align: Clutter.ActorAlign.CENTER,
            x_expand: true,
        });
        this.add_child(this._text);

        this._tempLabel = new St.Label({
            style_class: 'macos-lockscreen-weather-temp',
            text: '--°C',
        });
        this._conditionLabel = new St.Label({
            style_class: 'macos-lockscreen-weather-condition',
            text: 'Weather',
        });
        this._cityLabel = new St.Label({
            style_class: 'macos-lockscreen-weather-city',
            text: 'Nagpur',
        });
        this._text.add_child(this._tempLabel);
        this._text.add_child(this._conditionLabel);
        this._text.add_child(this._cityLabel);

        this._settings.connectObject('changed', () => this.syncSettings(), this);
        this.connectObject('destroy', () => this._onDestroy(), this);

        this.syncSettings();
        this._scheduleRefresh();
    }

    syncSettings() {
        if (this._destroyed || !this._settings)
            return;

        const enabled = this._settings.get_boolean(SETTINGS_KEYS.weatherWidgetEnabled);
        const city = normalizeCity(this._settings.get_string(SETTINGS_KEYS.weatherCity));
        const unit = normalizeWeatherUnit(this._settings.get_string(SETTINGS_KEYS.weatherUnit));
        const cache = parseWeatherCache(this._settings.get_string(SETTINGS_KEYS.weatherCache));
        const state = weatherDisplayState({enabled, cache, city, unit});

        this.visible = state.visible;
        if (!state.visible)
            return;

        this._icon.icon_name = state.iconName;
        this._tempLabel.text = state.temperatureText;
        this._conditionLabel.text = state.condition;
        this._cityLabel.text = state.city;
        if (state.mode === 'unavailable')
            this.add_style_class_name('macos-lockscreen-widget-unavailable');
        else
            this.remove_style_class_name('macos-lockscreen-widget-unavailable');

        if (!isWeatherCacheFresh(cache, {city, unit}))
            this._refreshWeather();
    }

    _scheduleRefresh() {
        this._clearTimer();
        if (this._destroyed)
            return;

        this._timeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, WEATHER_REFRESH_MS, () => {
            this._refreshWeather();
            return GLib.SOURCE_CONTINUE;
        });
    }

    async _refreshWeather() {
        if (this._destroyed || this._fetching || !this._settings)
            return;
        if (!this._settings.get_boolean(SETTINGS_KEYS.weatherWidgetEnabled))
            return;

        const city = normalizeCity(this._settings.get_string(SETTINGS_KEYS.weatherCity));
        const unit = normalizeWeatherUnit(this._settings.get_string(SETTINGS_KEYS.weatherUnit));
        this._fetching = true;

        try {
            let place = this._placeCache;
            if (!place || place.query !== city) {
                const geocode = await fetchJson(this._session, geocodeUrl(city), this._cancellable);
                place = parseGeocodeResponse(geocode, city);
                if (!place)
                    throw new Error(`No geocoding result for ${city}`);
                place.query = city;
                this._placeCache = place;
            }

            const forecast = await fetchJson(
                this._session,
                forecastUrl(place.latitude, place.longitude, unit),
                this._cancellable
            );
            const parsed = parseForecastResponse(forecast, unit);
            if (!parsed)
                throw new Error('Forecast payload was missing a temperature');

            if (this._destroyed || !this._settings)
                return;

            this._settings.set_string(SETTINGS_KEYS.weatherCache, serializeWeatherCache({
                city,
                resolvedName: place.name,
                unit,
                temperature: parsed.temperature,
                condition: parsed.condition,
                iconName: parsed.iconName,
                weatherCode: parsed.weatherCode,
                fetchedAt: Date.now(),
                latitude: place.latitude,
                longitude: place.longitude,
            }));
        } catch (e) {
            if (!this._destroyed && e?.message !== 'cancelled')
                logError(e, 'macOS Lock Screen: weather refresh failed');
        } finally {
            this._fetching = false;
        }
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
        try {
            this._cancellable?.cancel();
        } catch {
            // Ignore cancellation races.
        }
        try {
            this._session?.abort();
        } catch {
            // Session may already be gone.
        }
        this._session = null;
        this._settings = null;
        this._placeCache = null;
    }
});
