import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ captureApiException: vi.fn() }));
vi.mock('@packrat/api/utils/sentry', () => ({ captureApiException: mocks.captureApiException }));
vi.mock('@packrat/api/utils/env-validation', () => ({
  getEnv: () => ({ OPENWEATHER_KEY: 'ow-test', WEATHER_API_KEY: 'wa-test' }),
}));

import {
  buildGeocodeQueries,
  buildStubForecast,
  summarizeForecast,
  WeatherService,
} from '../weatherService';

const currentWeather = {
  main: { temp: 47.6, humidity: 81 },
  weather: [{ main: 'Rain' }],
  wind: { speed: 9.4 },
};

const seattle = { name: 'Seattle', lat: 47.6, lon: -122.33, country: 'US', state: 'Washington' };

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

/** Answers geocode requests from `places` (keyed by the decoded q param) and weather requests. */
function stubOpenWeather(places: Record<string, unknown[]>) {
  const fetchMock = vi.fn(async (input: string | URL | Request) => {
    const url = new URL(String(input));
    if (url.pathname === '/geo/1.0/direct') {
      return jsonResponse(places[url.searchParams.get('q') ?? ''] ?? []);
    }
    return jsonResponse(currentWeather);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const requestedUrls = (fetchMock: ReturnType<typeof stubOpenWeather>) =>
  fetchMock.mock.calls.map(([input]) => new URL(String(input)));

describe('buildGeocodeQueries', () => {
  it('appends the country to a US state code, then falls back to the place alone', () => {
    expect(buildGeocodeQueries('Seattle, WA')).toEqual(['Seattle,WA,US', 'Seattle']);
    expect(buildGeocodeQueries('portland, me')).toEqual(['portland,ME,US', 'portland']);
  });

  it('keeps non-US regions and full names as given, with the place as fallback', () => {
    expect(buildGeocodeQueries('Paris, FR')).toEqual(['Paris,FR', 'Paris']);
    expect(buildGeocodeQueries('Seattle, Washington')).toEqual(['Seattle,Washington', 'Seattle']);
    expect(buildGeocodeQueries('Seattle, WA, US')).toEqual(['Seattle,WA,US', 'Seattle']);
  });

  it('returns one query for a bare place and none for blank input', () => {
    expect(buildGeocodeQueries('Yosemite Valley')).toEqual(['Yosemite Valley']);
    expect(buildGeocodeQueries(' , ')).toEqual([]);
  });
});

describe('WeatherService.getWeatherForLocation', () => {
  beforeEach(() => mocks.captureApiException.mockReset());
  afterEach(() => vi.unstubAllGlobals());

  it('resolves "City, ST" through geocoding and fetches weather by coordinates', async () => {
    const fetchMock = stubOpenWeather({ 'Seattle,WA,US': [seattle] });

    const result = await new WeatherService().getWeatherForLocation({ location: 'Seattle, WA' });

    expect(result).toEqual({
      location: 'Seattle, Washington',
      temperature: 48,
      conditions: 'Rain',
      humidity: 81,
      windSpeed: 9,
    });
    const [geocode, weather] = requestedUrls(fetchMock);
    expect(geocode?.searchParams.get('q')).toBe('Seattle,WA,US');
    expect(weather?.pathname).toBe('/data/2.5/weather');
    expect(weather?.searchParams.get('lat')).toBe('47.6');
    expect(weather?.searchParams.get('lon')).toBe('-122.33');
    expect(weather?.searchParams.get('appid')).toBe('ow-test');
  });

  it('falls back to the bare place name when the full query finds nothing', async () => {
    const fetchMock = stubOpenWeather({ Seattle: [seattle] });

    const result = await new WeatherService().getWeatherForLocation({
      location: 'Seattle, Washington',
    });

    expect(result.location).toBe('Seattle, Washington');
    expect(requestedUrls(fetchMock).map((url) => url.searchParams.get('q'))).toEqual([
      'Seattle,Washington',
      'Seattle',
      null,
    ]);
  });

  it('skips geocoding for coordinates', async () => {
    const fetchMock = stubOpenWeather({});

    const result = await new WeatherService().getWeatherForLocation({ location: '46.85, -121.76' });

    expect(result.location).toBe('46.85, -121.76');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [weather] = requestedUrls(fetchMock);
    expect(weather?.searchParams.get('lat')).toBe('46.85');
    expect(weather?.searchParams.get('lon')).toBe('-121.76');
  });

  it('uses given coordinates without geocoding and keeps the given name', async () => {
    const fetchMock = stubOpenWeather({});

    const result = await new WeatherService().getWeatherForLocation({
      location: 'Mount Rainier',
      coordinates: { lat: 46.8523, lon: -121.7603 },
    });

    expect(result.location).toBe('Mount Rainier');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [weather] = requestedUrls(fetchMock);
    expect(weather?.pathname).toBe('/data/2.5/weather');
    expect(weather?.searchParams.get('lat')).toBe('46.8523');
    expect(weather?.searchParams.get('lon')).toBe('-121.7603');
  });

  it('throws a not-found error when no geocoding query matches', async () => {
    stubOpenWeather({});

    await expect(
      new WeatherService().getWeatherForLocation({ location: 'Nowhere Trail' }),
    ).rejects.toThrow('No weather location found for "Nowhere Trail"');
    expect(mocks.captureApiException).not.toHaveBeenCalled();
  });

  it('reports and throws OpenWeather HTTP errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ message: 'Invalid API key' }, 401)),
    );

    await expect(
      new WeatherService().getWeatherForLocation({ location: 'Seattle' }),
    ).rejects.toThrow('Weather API error 401: Invalid API key (location: "Seattle")');
    expect(mocks.captureApiException).toHaveBeenCalledWith(
      expect.objectContaining({
        operation: 'weatherService.getWeatherForLocation',
        extra: expect.objectContaining({ httpStatus: 401, errorCode: 'OPENWEATHERMAP_HTTP_ERROR' }),
      }),
    );
  });
});

describe('summarizeForecast', () => {
  const forecast = buildStubForecast();

  it('maps each day to condition, highs/lows, precip and wind in both unit systems', () => {
    const { location, days } = summarizeForecast({ forecast });

    expect(location).toEqual({
      name: 'Denver',
      region: 'Colorado',
      country: 'United States',
      lat: 39.74,
      lon: -104.98,
      timezone: 'America/Denver',
    });
    expect(days).toHaveLength(10);
    expect(days[2]).toEqual({
      date: '2026-07-18',
      condition: 'Partly cloudy',
      highF: 80,
      lowF: 55,
      highC: 27,
      lowC: 13,
      chanceOfRain: 30,
      chanceOfSnow: 0,
      precipIn: 0.05,
      precipMm: 1.2,
      maxWindMph: 18,
      maxWindKph: 29,
    });
  });

  it('keeps only the days inside an inclusive date range', () => {
    const { days } = summarizeForecast({
      forecast,
      startDate: '2026-07-18',
      endDate: '2026-07-19',
    });
    expect(days.map((day) => day.date)).toEqual(['2026-07-18', '2026-07-19']);
  });
});

describe('WeatherService.getForecastForLocation', () => {
  beforeEach(() => mocks.captureApiException.mockReset());
  afterEach(() => vi.unstubAllGlobals());

  function stubWeatherApi(searchResults: unknown[]) {
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = new URL(String(input));
      if (url.pathname === '/v1/search.json') return jsonResponse(searchResults);
      // WeatherAPI's real forecast body carries no location id.
      const { id: _id, ...location } = buildStubForecast().location;
      return jsonResponse({ ...buildStubForecast(), location });
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  it('resolves a name through WeatherAPI search, then fetches that location id', async () => {
    const fetchMock = stubWeatherApi([{ id: 2670971, name: 'Seattle' }]);

    const result = await new WeatherService().getForecastForLocation({
      location: 'Seattle, WA',
      startDate: '2026-07-18',
      endDate: '2026-07-19',
    });

    expect(result.days.map((day) => day.date)).toEqual(['2026-07-18', '2026-07-19']);
    const [search, forecast] = requestedUrls(fetchMock);
    expect(search?.searchParams.get('q')).toBe('Seattle, WA');
    expect(forecast?.pathname).toBe('/v1/forecast.json');
    expect(forecast?.searchParams.get('q')).toBe('id:2670971');
    expect(forecast?.searchParams.get('days')).toBe('10');
    expect(forecast?.searchParams.get('key')).toBe('wa-test');
  });

  it('sends coordinates straight to the forecast without a search', async () => {
    const fetchMock = stubWeatherApi([]);

    await new WeatherService().getForecastForLocation({ location: '37.74, -119.59' });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(requestedUrls(fetchMock)[0]?.searchParams.get('q')).toBe('37.74,-119.59');
  });

  it('uses given coordinates instead of searching, and labels the result with the given name', async () => {
    const fetchMock = stubWeatherApi([{ id: 4027772, name: 'Yosemite' }]);

    const result = await new WeatherService().getForecastForLocation({
      location: 'Yosemite Valley',
      coordinates: { lat: 37.7459, lon: -119.5936 },
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(requestedUrls(fetchMock)[0]?.searchParams.get('q')).toBe('37.7459,-119.5936');
    expect(result.location.name).toBe('Yosemite Valley');
  });

  it('throws a not-found error when the search has no match', async () => {
    stubWeatherApi([]);

    await expect(
      new WeatherService().getForecastForLocation({ location: 'Nowhere' }),
    ).rejects.toThrow('No weather location found for "Nowhere"');
  });

  it('reports and throws WeatherAPI HTTP errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({}, 503)),
    );

    await expect(
      new WeatherService().getForecastForLocation({ location: 'Seattle' }),
    ).rejects.toThrow('WeatherAPI error 503 (location: "Seattle")');
    expect(mocks.captureApiException).toHaveBeenCalledWith(
      expect.objectContaining({
        operation: 'weatherService.getForecastForLocation',
        extra: expect.objectContaining({ httpStatus: 503, errorCode: 'WEATHERAPI_HTTP_ERROR' }),
      }),
    );
  });
});
