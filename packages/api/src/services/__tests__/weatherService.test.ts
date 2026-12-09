import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ captureApiException: vi.fn() }));
vi.mock('@packrat/api/utils/sentry', () => ({ captureApiException: mocks.captureApiException }));
vi.mock('@packrat/api/utils/env-validation', () => ({
  getEnv: () => ({ OPENWEATHER_KEY: 'ow-test' }),
}));

import { buildGeocodeQueries, WeatherService } from '../weatherService';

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

    const result = await new WeatherService().getWeatherForLocation('Seattle, WA');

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

    const result = await new WeatherService().getWeatherForLocation('Seattle, Washington');

    expect(result.location).toBe('Seattle, Washington');
    expect(requestedUrls(fetchMock).map((url) => url.searchParams.get('q'))).toEqual([
      'Seattle,Washington',
      'Seattle',
      null,
    ]);
  });

  it('skips geocoding for coordinates', async () => {
    const fetchMock = stubOpenWeather({});

    const result = await new WeatherService().getWeatherForLocation('46.85, -121.76');

    expect(result.location).toBe('46.85, -121.76');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [weather] = requestedUrls(fetchMock);
    expect(weather?.searchParams.get('lat')).toBe('46.85');
    expect(weather?.searchParams.get('lon')).toBe('-121.76');
  });

  it('throws a not-found error when no geocoding query matches', async () => {
    stubOpenWeather({});

    await expect(new WeatherService().getWeatherForLocation('Nowhere Trail')).rejects.toThrow(
      'No weather location found for "Nowhere Trail"',
    );
    expect(mocks.captureApiException).not.toHaveBeenCalled();
  });

  it('reports and throws OpenWeather HTTP errors', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse({ message: 'Invalid API key' }, 401)),
    );

    await expect(new WeatherService().getWeatherForLocation('Seattle')).rejects.toThrow(
      'Weather API error 401: Invalid API key (location: "Seattle")',
    );
    expect(mocks.captureApiException).toHaveBeenCalledWith(
      expect.objectContaining({
        operation: 'weatherService.getWeatherForLocation',
        extra: expect.objectContaining({ httpStatus: 401, errorCode: 'OPENWEATHERMAP_HTTP_ERROR' }),
      }),
    );
  });
});
