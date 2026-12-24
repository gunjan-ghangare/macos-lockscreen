/* macos-lockscreen@gunjan-ghangare
 * Pure helpers for lock screen weather. No GI imports so Node can unit-test
 * geocoding, forecast parsing, cache freshness, and display state.
 */

export const DEFAULT_WEATHER_CITY = 'Nagpur';
export const DEFAULT_WEATHER_UNIT = 'celsius';
export const WEATHER_UNITS = ['celsius', 'fahrenheit'];
export const WEATHER_REFRESH_MS = 30 * 60 * 1000;
export const WEATHER_CACHE_VERSION = 2;

export function normalizeCity(city) {
    const value = String(city ?? '').trim().replace(/\s+/g, ' ');
    return value || DEFAULT_WEATHER_CITY;
}

export function normalizeWeatherUnit(unit) {
    return unit === 'fahrenheit' ? 'fahrenheit' : DEFAULT_WEATHER_UNIT;
}

export function unitSymbol(unit) {
    return normalizeWeatherUnit(unit) === 'fahrenheit' ? '°F' : '°C';
}

export function geocodeUrl(city) {
    const query = encodeURIComponent(normalizeCity(city));
    return `https://geocoding-api.open-meteo.com/v1/search?name=${query}&count=5&language=en&format=json`;
}

export function forecastUrl(latitude, longitude, unit) {
    const lat = Number(latitude);
    const lon = Number(longitude);
    const temperatureUnit = normalizeWeatherUnit(unit);
    const windUnit = temperatureUnit === 'fahrenheit' ? 'mph' : 'kmh';
    return `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
        '&current=temperature_2m,relative_humidity_2m,apparent_temperature,dew_point_2m,' +
        'precipitation,weather_code,cloud_cover,wind_speed_10m,uv_index,is_day' +
        '&daily=temperature_2m_max,temperature_2m_min,sunrise,sunset,uv_index_max,precipitation_sum' +
        `&temperature_unit=${temperatureUnit}&wind_speed_unit=${windUnit}&timezone=auto&forecast_days=1`;
}

export function parseGeocodeResponse(payload, city = DEFAULT_WEATHER_CITY) {
    const results = Array.isArray(payload?.results) ? payload.results : [];
    if (results.length === 0)
        return null;

    const wanted = normalizeCity(city).toLowerCase();
    const exact = results.find(result => String(result?.name ?? '').toLowerCase() === wanted);
    const chosen = exact ?? results[0];
    const latitude = Number(chosen?.latitude);
    const longitude = Number(chosen?.longitude);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude))
        return null;

    return {
        name: String(chosen.name ?? normalizeCity(city)),
        country: String(chosen.country ?? ''),
        countryCode: String(chosen.country_code ?? ''),
        latitude,
        longitude,
    };
}

export function weatherCodeInfo(code, isDay = true) {
    const value = Number(code);
    const night = !isDay;

    if (value === 0) {
        return {
            condition: 'Clear',
            iconName: night ? 'weather-clear-night-symbolic' : 'weather-clear-symbolic',
        };
    }
    if (value === 1 || value === 2) {
        return {
            condition: value === 1 ? 'Mainly clear' : 'Partly cloudy',
            iconName: night ? 'weather-few-clouds-night-symbolic' : 'weather-few-clouds-symbolic',
        };
    }
    if (value === 3)
        return {condition: 'Overcast', iconName: 'weather-overcast-symbolic'};
    if (value === 45 || value === 48)
        return {condition: 'Fog', iconName: 'weather-fog-symbolic'};
    if (value >= 51 && value <= 57)
        return {condition: 'Drizzle', iconName: 'weather-showers-scattered-symbolic'};
    if (value >= 61 && value <= 67)
        return {condition: 'Rain', iconName: 'weather-showers-symbolic'};
    if (value >= 71 && value <= 77)
        return {condition: 'Snow', iconName: 'weather-snow-symbolic'};
    if (value >= 80 && value <= 82)
        return {condition: 'Showers', iconName: 'weather-showers-symbolic'};
    if (value === 85 || value === 86)
        return {condition: 'Snow showers', iconName: 'weather-snow-symbolic'};
    if (value >= 95 && value <= 99)
        return {condition: 'Thunderstorm', iconName: 'weather-storm-symbolic'};

    return {condition: 'Weather', iconName: 'weather-few-clouds-symbolic'};
}

function finiteOrNull(value) {
    if (value === null || value === undefined || value === '')
        return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
}

function firstDaily(payload, key) {
    const values = payload?.daily?.[key];
    return Array.isArray(values) ? values[0] : values;
}

export function parseForecastResponse(payload, unit = DEFAULT_WEATHER_UNIT) {
    const current = payload?.current;
    const temperature = Number(current?.temperature_2m);
    if (!Number.isFinite(temperature))
        return null;

    const isDay = current?.is_day !== 0 && current?.is_day !== false;
    const info = weatherCodeInfo(current?.weather_code, isDay);
    const uvCurrent = finiteOrNull(current?.uv_index);
    const uvMax = finiteOrNull(firstDaily(payload, 'uv_index_max'));

    return {
        temperature: Math.round(temperature),
        unit: normalizeWeatherUnit(unit),
        weatherCode: Number(current?.weather_code),
        condition: info.condition,
        iconName: info.iconName,
        isDay,
        humidity: finiteOrNull(current?.relative_humidity_2m),
        feelsLike: finiteOrNull(current?.apparent_temperature),
        dewPoint: finiteOrNull(current?.dew_point_2m),
        precipitation: finiteOrNull(current?.precipitation) ?? finiteOrNull(firstDaily(payload, 'precipitation_sum')),
        cloudCover: finiteOrNull(current?.cloud_cover),
        windSpeed: finiteOrNull(current?.wind_speed_10m),
        uvIndex: uvCurrent ?? uvMax,
        tempMin: finiteOrNull(firstDaily(payload, 'temperature_2m_min')),
        tempMax: finiteOrNull(firstDaily(payload, 'temperature_2m_max')),
        sunrise: String(firstDaily(payload, 'sunrise') ?? ''),
        sunset: String(firstDaily(payload, 'sunset') ?? ''),
        windUnit: normalizeWeatherUnit(unit) === 'fahrenheit' ? 'mph' : 'km/h',
    };
}

export function formatTemperature(temperature, unit = DEFAULT_WEATHER_UNIT) {
    if (temperature === null || temperature === undefined || temperature === '')
        return `--${unitSymbol(unit)}`;
    if (!Number.isFinite(Number(temperature)))
        return `--${unitSymbol(unit)}`;
    return `${Math.round(Number(temperature))}${unitSymbol(unit)}`;
}

export function formatDegree(temperature) {
    if (temperature === null || temperature === undefined || temperature === '')
        return '—°';
    if (!Number.isFinite(Number(temperature)))
        return '—°';
    return `${Math.round(Number(temperature))}°`;
}

export function formatSunTime(value) {
    const match = String(value ?? '').match(/T(\d{2}):(\d{2})/);
    return match ? `${match[1]}:${match[2]}` : '--:--';
}

export function temperatureRangeFraction(current, min, max) {
    const now = Number(current);
    const low = Number(min);
    const high = Number(max);
    if (![now, low, high].every(Number.isFinite) || high <= low)
        return 0.5;
    return Math.max(0, Math.min(1, (now - low) / (high - low)));
}

function optionalRound(value) {
    return Number.isFinite(Number(value)) ? Math.round(Number(value)) : null;
}

export function parseWeatherCache(raw) {
    if (!raw)
        return null;

    try {
        const data = typeof raw === 'string' ? JSON.parse(raw) : raw;
        const temperature = Number(data?.temperature);
        if (!Number.isFinite(temperature))
            return null;

        return {
            version: Number(data.version) || 1,
            city: normalizeCity(data.city),
            resolvedName: String(data.resolvedName || data.city || DEFAULT_WEATHER_CITY),
            unit: normalizeWeatherUnit(data.unit),
            temperature: Math.round(temperature),
            condition: String(data.condition || 'Weather'),
            iconName: String(data.iconName || 'weather-few-clouds-symbolic'),
            weatherCode: Number(data.weatherCode),
            fetchedAt: Number(data.fetchedAt) || 0,
            latitude: Number(data.latitude),
            longitude: Number(data.longitude),
            humidity: finiteOrNull(data.humidity),
            feelsLike: finiteOrNull(data.feelsLike),
            dewPoint: finiteOrNull(data.dewPoint),
            precipitation: finiteOrNull(data.precipitation),
            cloudCover: finiteOrNull(data.cloudCover),
            windSpeed: finiteOrNull(data.windSpeed),
            uvIndex: finiteOrNull(data.uvIndex),
            tempMin: finiteOrNull(data.tempMin),
            tempMax: finiteOrNull(data.tempMax),
            sunrise: String(data.sunrise || ''),
            sunset: String(data.sunset || ''),
            windUnit: data.windUnit === 'mph' ? 'mph' : 'km/h',
            isDay: data.isDay !== false,
        };
    } catch {
        return null;
    }
}

export function serializeWeatherCache(reading) {
    return JSON.stringify({
        version: WEATHER_CACHE_VERSION,
        city: normalizeCity(reading.city),
        resolvedName: String(reading.resolvedName || reading.city || DEFAULT_WEATHER_CITY),
        unit: normalizeWeatherUnit(reading.unit),
        temperature: Math.round(Number(reading.temperature)),
        condition: String(reading.condition || 'Weather'),
        iconName: String(reading.iconName || 'weather-few-clouds-symbolic'),
        weatherCode: Number(reading.weatherCode),
        fetchedAt: Number(reading.fetchedAt) || Date.now(),
        latitude: Number(reading.latitude),
        longitude: Number(reading.longitude),
        humidity: finiteOrNull(reading.humidity),
        feelsLike: finiteOrNull(reading.feelsLike),
        dewPoint: finiteOrNull(reading.dewPoint),
        precipitation: finiteOrNull(reading.precipitation),
        cloudCover: finiteOrNull(reading.cloudCover),
        windSpeed: finiteOrNull(reading.windSpeed),
        uvIndex: finiteOrNull(reading.uvIndex),
        tempMin: finiteOrNull(reading.tempMin),
        tempMax: finiteOrNull(reading.tempMax),
        sunrise: String(reading.sunrise || ''),
        sunset: String(reading.sunset || ''),
        windUnit: reading.windUnit === 'mph' ? 'mph' : 'km/h',
        isDay: reading.isDay !== false,
    });
}

export function isWeatherCacheFresh(cache, {
    city = DEFAULT_WEATHER_CITY,
    unit = DEFAULT_WEATHER_UNIT,
    now = Date.now(),
    maxAgeMs = WEATHER_REFRESH_MS,
} = {}) {
    if (!cache)
        return false;
    if (normalizeCity(cache.city) !== normalizeCity(city))
        return false;
    if (normalizeWeatherUnit(cache.unit) !== normalizeWeatherUnit(unit))
        return false;
    if ((Number(cache.version) || 1) < WEATHER_CACHE_VERSION)
        return false;
    return Number.isFinite(cache.fetchedAt) && (now - cache.fetchedAt) < maxAgeMs;
}

function detailValue(value, suffix = '') {
    if (!Number.isFinite(Number(value)))
        return '—';
    return `${Math.round(Number(value))}${suffix}`;
}

export function weatherDisplayState({
    enabled = true,
    cache = null,
    city = DEFAULT_WEATHER_CITY,
    unit = DEFAULT_WEATHER_UNIT,
} = {}) {
    if (!enabled) {
        return {
            visible: false,
            mode: 'hidden',
        };
    }

    const parsed = cache && cache.temperature !== undefined ? cache : parseWeatherCache(cache);
    if (parsed && Number.isFinite(parsed.temperature)) {
        const windUnit = parsed.windUnit === 'mph' ? 'mph' : 'km/h';
        const precip = Number(parsed.precipitation);
        const sixthLabel = Number.isFinite(precip) && precip > 0 ? 'Precip' : 'Dew point';
        const sixthValue = Number.isFinite(precip) && precip > 0
            ? `${precip.toFixed(1)} mm`
            : formatDegree(parsed.dewPoint);

        return {
            visible: true,
            mode: 'ready',
            city: parsed.resolvedName || normalizeCity(city),
            temperatureText: formatDegree(parsed.temperature),
            condition: parsed.condition,
            iconName: parsed.iconName,
            tempMinText: formatDegree(parsed.tempMin),
            tempMaxText: formatDegree(parsed.tempMax),
            rangeFraction: temperatureRangeFraction(parsed.temperature, parsed.tempMin, parsed.tempMax),
            feelsLikeText: formatDegree(parsed.feelsLike),
            humidityText: detailValue(parsed.humidity, '%'),
            windText: Number.isFinite(Number(parsed.windSpeed))
                ? `${Math.round(Number(parsed.windSpeed))} ${windUnit}`
                : '—',
            uvText: Number.isFinite(Number(parsed.uvIndex))
                ? String(Math.round(Number(parsed.uvIndex)))
                : '—',
            cloudText: detailValue(parsed.cloudCover, '%'),
            sixthLabel,
            sixthValue,
            sunriseText: formatSunTime(parsed.sunrise),
            sunsetText: formatSunTime(parsed.sunset),
        };
    }

    return {
        visible: true,
        mode: 'unavailable',
        city: normalizeCity(city),
        temperatureText: '—°',
        condition: 'Unavailable',
        iconName: 'weather-few-clouds-symbolic',
        tempMinText: '—°',
        tempMaxText: '—°',
        rangeFraction: 0.5,
        feelsLikeText: '—°',
        humidityText: '—',
        windText: '—',
        uvText: '—',
        cloudText: '—',
        sixthLabel: 'Dew point',
        sixthValue: '—°',
        sunriseText: '--:--',
        sunsetText: '--:--',
    };
}

