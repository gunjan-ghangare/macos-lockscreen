/* macos-lockscreen@gunjan-ghangare
 * Borderless lock screen weather panel. Shows the last cached reading
 * immediately and refreshes Open-Meteo in the background about every 30 minutes.
 */

import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import St from 'gi://St';

import {inkColorCss, textShadowCss} from './adaptiveTheme.js';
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

const RANGE_WIDTH = 118;

function makeLabel(styleClass, text = '') {
    return new St.Label({
        style_class: styleClass,
        text,
        y_align: Clutter.ActorAlign.CENTER,
    });
}

function makeIcon(iconName, size, styleClass) {
    return new St.Icon({
        style_class: styleClass,
        icon_name: iconName,
        icon_size: size,
        y_align: Clutter.ActorAlign.CENTER,
        style: 'color: rgba(255, 255, 255, 0.92);',
    });
}

function makeDetail(iconName, caption) {
    const row = new St.BoxLayout({
        style_class: 'macos-lockscreen-weather-detail',
        orientation: Clutter.Orientation.HORIZONTAL,
        y_align: Clutter.ActorAlign.CENTER,
    });
    const icon = makeIcon(iconName, 12, 'macos-lockscreen-weather-detail-icon');
    const text = new St.BoxLayout({
        orientation: Clutter.Orientation.VERTICAL,
        y_align: Clutter.ActorAlign.CENTER,
    });
    const captionLabel = makeLabel('macos-lockscreen-weather-detail-caption', caption);
    const valueLabel = makeLabel('macos-lockscreen-weather-detail-value', '—');
    text.add_child(captionLabel);
    text.add_child(valueLabel);
    row.add_child(icon);
    row.add_child(text);
    return {row, icon, captionLabel, valueLabel};
}

export const MacOSWeatherWidget = GObject.registerClass(
class MacOSWeatherWidget extends St.BoxLayout {
    _init(settings) {
        super._init({
            style_class: 'macos-lockscreen-weather',
            orientation: Clutter.Orientation.VERTICAL,
            x_align: Clutter.ActorAlign.START,
            y_align: Clutter.ActorAlign.START,
            reactive: false,
            track_hover: false,
            clip_to_allocation: true,
        });

        this._settings = settings;
        this._theme = null;
        this._session = createHttpSession();
        this._cancellable = new Gio.Cancellable();
        this._timeoutId = 0;
        this._destroyed = false;
        this._fetching = false;
        this._placeCache = null;

        const locationRow = new St.BoxLayout({
            style_class: 'macos-lockscreen-weather-location',
            orientation: Clutter.Orientation.HORIZONTAL,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._pinIcon = makeIcon('mark-location-symbolic', 12, 'macos-lockscreen-weather-pin');
        this._cityLabel = makeLabel('macos-lockscreen-weather-city', 'Nagpur');
        locationRow.add_child(this._pinIcon);
        locationRow.add_child(this._cityLabel);
        this.add_child(locationRow);

        const mainRow = new St.BoxLayout({
            style_class: 'macos-lockscreen-weather-main',
            orientation: Clutter.Orientation.HORIZONTAL,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._tempLabel = makeLabel('macos-lockscreen-weather-temp', '—°');
        this._icon = makeIcon('weather-few-clouds-symbolic', 36, 'macos-lockscreen-weather-icon');
        this._icon.x_expand = true;
        this._icon.x_align = Clutter.ActorAlign.END;
        mainRow.add_child(this._tempLabel);
        mainRow.add_child(this._icon);
        this.add_child(mainRow);

        this._conditionLabel = makeLabel('macos-lockscreen-weather-condition', 'Weather');
        this.add_child(this._conditionLabel);

        const rangeRow = new St.BoxLayout({
            style_class: 'macos-lockscreen-weather-range',
            orientation: Clutter.Orientation.HORIZONTAL,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._minLabel = makeLabel('macos-lockscreen-weather-range-label', '—°');
        this._rangeTrack = new St.BoxLayout({
            style_class: 'macos-lockscreen-weather-range-track',
            orientation: Clutter.Orientation.HORIZONTAL,
            width: RANGE_WIDTH,
            height: 4,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._rangeFill = new St.Widget({
            style_class: 'macos-lockscreen-weather-range-fill',
            width: Math.round(RANGE_WIDTH * 0.5),
            height: 4,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._rangeTrack.add_child(this._rangeFill);
        this._maxLabel = makeLabel('macos-lockscreen-weather-range-label', '—°');
        rangeRow.add_child(this._minLabel);
        rangeRow.add_child(this._rangeTrack);
        rangeRow.add_child(this._maxLabel);
        this.add_child(rangeRow);

        const grid = new St.BoxLayout({
            style_class: 'macos-lockscreen-weather-grid',
            orientation: Clutter.Orientation.VERTICAL,
        });
        this._feels = makeDetail('weather-few-clouds-symbolic', 'Feels like');
        this._humidity = makeDetail('weather-showers-symbolic', 'Humidity');
        this._wind = makeDetail('weather-windy-symbolic', 'Wind');
        this._uv = makeDetail('weather-clear-symbolic', 'UV index');
        this._cloud = makeDetail('weather-overcast-symbolic', 'Cloud cover');
        this._sixth = makeDetail('weather-few-clouds-symbolic', 'Dew point');
        for (const pair of [
            [this._feels, this._humidity],
            [this._wind, this._uv],
            [this._cloud, this._sixth],
        ]) {
            const row = new St.BoxLayout({
                orientation: Clutter.Orientation.HORIZONTAL,
                style_class: 'macos-lockscreen-weather-grid-row',
            });
            pair[0].row.x_expand = true;
            pair[1].row.x_expand = true;
            row.add_child(pair[0].row);
            row.add_child(pair[1].row);
            grid.add_child(row);
        }
        this.add_child(grid);

        const sunRow = new St.BoxLayout({
            style_class: 'macos-lockscreen-weather-sun',
            orientation: Clutter.Orientation.HORIZONTAL,
        });
        this._sunrise = makeDetail('weather-clear-symbolic', 'Sunrise');
        this._sunset = makeDetail('weather-clear-night-symbolic', 'Sunset');
        this._sunrise.row.x_expand = true;
        this._sunset.row.x_expand = true;
        sunRow.add_child(this._sunrise.row);
        sunRow.add_child(this._sunset.row);
        this.add_child(sunRow);

        this._settings.connectObject('changed', () => this.syncSettings(), this);
        this.connectObject('destroy', () => this._onDestroy(), this);

        this.syncSettings();
        this._scheduleRefresh();
    }

    applyContrast(theme) {
        this._theme = theme ?? null;
        const iconColor = theme ? inkColorCss(theme, 'secondary') : 'rgba(255, 255, 255, 0.92)';
        const primary = theme ? inkColorCss(theme, 'primary') : '#ffffff';
        const muted = theme ? inkColorCss(theme, 'muted') : 'rgba(255, 255, 255, 0.78)';
        const shadow = textShadowCss(theme);
        for (const icon of [
            this._pinIcon,
            this._icon,
            this._feels.icon,
            this._humidity.icon,
            this._wind.icon,
            this._uv.icon,
            this._cloud.icon,
            this._sixth.icon,
            this._sunrise.icon,
            this._sunset.icon,
        ]) {
            if (icon)
                icon.style = `color: ${iconColor};`;
        }
        this._tempLabel.style = `color: ${primary}; text-shadow: ${shadow};`;
        this._cityLabel.style = `color: ${muted}; text-shadow: ${shadow};`;
        this._conditionLabel.style = `color: ${muted}; text-shadow: ${shadow};`;
        this._minLabel.style = `color: ${muted}; text-shadow: ${shadow};`;
        this._maxLabel.style = `color: ${muted}; text-shadow: ${shadow};`;
        for (const detail of [this._feels, this._humidity, this._wind, this._uv, this._cloud, this._sixth, this._sunrise, this._sunset]) {
            detail.captionLabel.style = `color: ${muted}; text-shadow: ${shadow};`;
            detail.valueLabel.style = `color: ${primary}; text-shadow: ${shadow};`;
        }
        const track = theme?.ink === 'dark' ? 'rgba(20, 24, 32, 0.22)' : 'rgba(255, 255, 255, 0.22)';
        const fill = theme?.ink === 'dark' ? 'rgba(20, 24, 32, 0.82)' : 'rgba(255, 255, 255, 0.88)';
        this._rangeTrack.style = `background-color: ${track};`;
        this._rangeFill.style = `background-color: ${fill};`;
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
        this._minLabel.text = state.tempMinText;
        this._maxLabel.text = state.tempMaxText;
        this._rangeFill.set_width(Math.max(4, Math.round(RANGE_WIDTH * state.rangeFraction)));
        this._feels.valueLabel.text = state.feelsLikeText;
        this._humidity.valueLabel.text = state.humidityText;
        this._wind.valueLabel.text = state.windText;
        this._uv.valueLabel.text = state.uvText;
        this._cloud.valueLabel.text = state.cloudText;
        this._sixth.captionLabel.text = state.sixthLabel;
        this._sixth.valueLabel.text = state.sixthValue;
        this._sunrise.valueLabel.text = state.sunriseText;
        this._sunset.valueLabel.text = state.sunsetText;

        if (state.mode === 'unavailable')
            this.add_style_class_name('macos-lockscreen-weather-unavailable');
        else
            this.remove_style_class_name('macos-lockscreen-weather-unavailable');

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
                fetchedAt: Date.now(),
                latitude: place.latitude,
                longitude: place.longitude,
                ...parsed,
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
