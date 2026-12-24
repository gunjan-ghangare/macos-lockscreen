import assert from 'node:assert/strict';
import test from 'node:test';

import {
    DEFAULT_WEATHER_CITY,
    forecastUrl,
    formatTemperature,
    geocodeUrl,
    isWeatherCacheFresh,
    normalizeCity,
    normalizeWeatherUnit,
    parseForecastResponse,
    parseGeocodeResponse,
    parseWeatherCache,
    serializeWeatherCache,
    weatherCodeInfo,
    weatherDisplayState,
} from '../src/weatherSettings.js';

test('defaults city and unit and builds Open-Meteo urls', () => {
    assert.equal(normalizeCity(''), DEFAULT_WEATHER_CITY);
    assert.equal(normalizeCity('  New   Delhi '), 'New Delhi');
    assert.equal(normalizeWeatherUnit('fahrenheit'), 'fahrenheit');
    assert.equal(normalizeWeatherUnit('kelvin'), 'celsius');
    assert.match(geocodeUrl('Nagpur'), /name=Nagpur/);
    assert.match(forecastUrl(21.14, 79.08, 'fahrenheit'), /temperature_unit=fahrenheit/);
});

test('parses geocoding and forecast payloads', () => {
    const place = parseGeocodeResponse({
        results: [
            {name: 'Nagpur', country: 'India', country_code: 'IN', latitude: 21.14, longitude: 79.08},
        ],
    }, 'Nagpur');
    assert.equal(place.name, 'Nagpur');
    assert.equal(place.latitude, 21.14);

    const forecast = parseForecastResponse({
        current: {temperature_2m: 28.6, weather_code: 1, is_day: 1},
    }, 'celsius');
    assert.equal(forecast.temperature, 29);
    assert.equal(forecast.condition, 'Mainly clear');
    assert.equal(forecast.iconName, 'weather-few-clouds-symbolic');
    assert.equal(parseForecastResponse({current: {}}, 'celsius'), null);
});

test('maps weather codes and formats temperatures', () => {
    assert.equal(weatherCodeInfo(0, true).iconName, 'weather-clear-symbolic');
    assert.equal(weatherCodeInfo(0, false).iconName, 'weather-clear-night-symbolic');
    assert.equal(weatherCodeInfo(95, true).condition, 'Thunderstorm');
    assert.equal(formatTemperature(28.2, 'celsius'), '28°C');
    assert.equal(formatTemperature(null, 'fahrenheit'), '--°F');
});

test('caches readings and reports unavailable state before the first fetch', () => {
    const raw = serializeWeatherCache({
        city: 'Nagpur',
        resolvedName: 'Nagpur',
        unit: 'celsius',
        temperature: 31,
        condition: 'Clear',
        iconName: 'weather-clear-symbolic',
        weatherCode: 0,
        fetchedAt: 1_000,
        latitude: 21.14,
        longitude: 79.08,
    });
    const cache = parseWeatherCache(raw);
    assert.equal(cache.temperature, 31);
    assert.equal(isWeatherCacheFresh(cache, {city: 'Nagpur', unit: 'celsius', now: 1_000 + 60_000}), true);
    assert.equal(isWeatherCacheFresh(cache, {city: 'Pune', unit: 'celsius', now: 1_000 + 60_000}), false);
    assert.equal(isWeatherCacheFresh(cache, {city: 'Nagpur', unit: 'celsius', now: 1_000 + 31 * 60_000}), false);

    const ready = weatherDisplayState({enabled: true, cache, city: 'Nagpur', unit: 'celsius'});
    assert.equal(ready.mode, 'ready');
    assert.equal(ready.temperatureText, '31°C');

    const missing = weatherDisplayState({enabled: true, cache: null, city: 'Nagpur', unit: 'celsius'});
    assert.equal(missing.mode, 'unavailable');
    assert.equal(missing.visible, true);

    const hidden = weatherDisplayState({enabled: false, cache, city: 'Nagpur'});
    assert.equal(hidden.visible, false);
});
