import { extendForecastWithWeatherKit } from '@packrat/api/services/weatherKit';
import { getEnv } from '@packrat/api/utils/env-validation';
import { captureApiException } from '@packrat/api/utils/sentry';
import {
  GeocodeResultSchema,
  OpenWeatherResponseSchema,
  type WeatherAPIForecastResponse,
  WeatherAPIForecastResponseSchema,
  type WeatherAPISearchResponse,
  WeatherApiSearchResultSchema,
} from '@packrat/schemas/weather';
import { z } from 'zod';

const COORDINATE_QUERY_REGEX = /^-?\d+(\.\d+)?,-?\d+(\.\d+)?$/;

const stubCondition = {
  text: 'Partly cloudy',
  icon: '//cdn.weatherapi.com/weather/64x64/day/116.png',
  code: 1003,
};

const buildStubCurrent = (tempF = 72): WeatherAPIForecastResponse['current'] => ({
  last_updated: '2026-07-16 12:00',
  temp_c: Math.round(((tempF - 32) * 5) / 9),
  temp_f: tempF,
  condition: stubCondition,
  wind_mph: 7,
  wind_kph: 11,
  wind_degree: 240,
  wind_dir: 'WSW',
  pressure_mb: 1016,
  pressure_in: 30.0,
  precip_mm: 0,
  precip_in: 0,
  humidity: 32,
  cloud: 25,
  feelslike_c: Math.round(((tempF - 32) * 5) / 9),
  feelslike_f: tempF,
  vis_km: 16,
  vis_miles: 10,
  uv: 5,
  is_day: 1,
  gust_mph: 14,
  gust_kph: 22,
});

const buildStubForecastDay = (
  dayOffset: number,
): WeatherAPIForecastResponse['forecast']['forecastday'][number] => {
  const date = new Date(Date.UTC(2026, 6, 16 + dayOffset));
  const highF = 78 + (dayOffset % 3);
  const lowF = 55 + (dayOffset % 2);
  return {
    date: date.toISOString().slice(0, 10),
    date_epoch: Math.floor(date.getTime() / 1000),
    day: {
      maxtemp_c: Math.round(((highF - 32) * 5) / 9),
      maxtemp_f: highF,
      mintemp_c: Math.round(((lowF - 32) * 5) / 9),
      mintemp_f: lowF,
      avgtemp_c: Math.round((((highF + lowF) / 2 - 32) * 5) / 9),
      avgtemp_f: (highF + lowF) / 2,
      maxwind_mph: 18,
      maxwind_kph: 29,
      totalprecip_mm: dayOffset === 2 ? 1.2 : 0,
      totalprecip_in: dayOffset === 2 ? 0.05 : 0,
      totalsnow_cm: 0,
      avghumidity: 35,
      avgvis_km: 16,
      avgvis_miles: 10,
      uv: 5,
      condition: stubCondition,
      daily_chance_of_rain: dayOffset === 2 ? 30 : 5,
      daily_chance_of_snow: 0,
    },
    astro: {
      sunrise: '05:48 AM',
      sunset: '08:27 PM',
      moonrise: '10:15 PM',
      moonset: '07:12 AM',
      moon_phase: 'Waxing Crescent',
      moon_illumination: 18,
    },
    hour: [],
  };
};

type StubWeatherLocation = WeatherAPISearchResponse[number];

export const defaultStubLocation: StubWeatherLocation = {
  id: 5419384,
  name: 'Denver',
  region: 'Colorado',
  country: 'United States',
  lat: 39.74,
  lon: -104.98,
  url: 'denver-colorado-united-states-of-america',
};

const stubLocations: [StubWeatherLocation, ...StubWeatherLocation[]] = [
  defaultStubLocation,
  {
    id: 5400000,
    name: 'Yosemite Valley',
    region: 'California',
    country: 'United States',
    lat: 37.75,
    lon: -119.59,
    url: 'yosemite-valley-california-united-states-of-america',
  },
] satisfies [StubWeatherLocation, ...StubWeatherLocation[]];

export const getStubLocation = (id?: number) =>
  stubLocations.find((location) => location.id === id) ?? defaultStubLocation;

export const buildStubForecast = (id?: number): WeatherAPIForecastResponse => {
  const location = getStubLocation(id);
  return {
    location: {
      id: location.id,
      name: location.name,
      region: location.region,
      country: location.country,
      lat: location.lat,
      lon: location.lon,
      tz_id: location.name === 'Denver' ? 'America/Denver' : 'America/Los_Angeles',
      localtime_epoch: 1784246400,
      localtime: '2026-07-16 12:00',
    },
    current: buildStubCurrent(location.name === 'Denver' ? 72 : 68),
    forecast: {
      forecastday: Array.from({ length: 10 }, (_, index) => buildStubForecastDay(index)),
    },
    alerts: { alert: [] },
  };
};

export const searchStubLocations = (query: string) => {
  const normalizedQuery = query.trim().toLowerCase();
  if (!normalizedQuery) return [];
  if (COORDINATE_QUERY_REGEX.test(normalizedQuery)) return [defaultStubLocation];
  return stubLocations.filter((location) =>
    `${location.name} ${location.region} ${location.country}`
      .toLowerCase()
      .includes(normalizedQuery),
  );
};

type WeatherData = {
  location: string;
  temperature: number;
  conditions: string;
  humidity: number;
  windSpeed: number;
};

const OPENWEATHER_BASE_URL = 'https://api.openweathermap.org';

const FREE_TEXT_COORDINATES_REGEX = /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/;

const US_STATE_CODES: ReadonlySet<string> = new Set(
  Object.freeze([
    'AL',
    'AK',
    'AZ',
    'AR',
    'CA',
    'CO',
    'CT',
    'DE',
    'DC',
    'FL',
    'GA',
    'HI',
    'ID',
    'IL',
    'IN',
    'IA',
    'KS',
    'KY',
    'LA',
    'ME',
    'MD',
    'MA',
    'MI',
    'MN',
    'MS',
    'MO',
    'MT',
    'NE',
    'NV',
    'NH',
    'NJ',
    'NM',
    'NY',
    'NC',
    'ND',
    'OH',
    'OK',
    'OR',
    'PA',
    'RI',
    'SC',
    'SD',
    'TN',
    'TX',
    'UT',
    'VT',
    'VA',
    'WA',
    'WV',
    'WI',
    'WY',
    'PR',
  ] as const),
);

type Coordinates = { lat: number; lon: number };
type ResolvedLocation = Coordinates & { name: string };

const WEATHER_API_BASE_URL = 'https://api.weatherapi.com/v1';
const FORECAST_DAYS = 10;

const isE2EWeatherStubKey = (key?: string) => key?.startsWith('weather-e2e-stub-') === true;

const WeatherApiForecastBodySchema = z
  .object({ location: z.record(z.string(), z.unknown()) })
  .passthrough();

/** One day of a chat forecast. Both unit systems, so the model never converts. */
export type ForecastDaySummary = {
  date: string;
  condition: string;
  highF: number;
  lowF: number;
  highC: number;
  lowC: number;
  chanceOfRain: number;
  chanceOfSnow: number;
  precipIn: number;
  precipMm: number;
  maxWindMph: number;
  maxWindKph: number;
};

export type ForecastSummary = {
  location: {
    name: string;
    region: string;
    country: string;
    lat: number;
    lon: number;
    timezone: string | null;
  };
  days: ForecastDaySummary[];
};

const roundTo = ({ value, digits }: { value: number; digits: number }) => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

/** Trims a WeatherAPI forecast to the days in [startDate, endDate] (inclusive, YYYY-MM-DD). */
export function summarizeForecast({
  forecast,
  startDate,
  endDate,
}: {
  forecast: WeatherAPIForecastResponse;
  startDate?: string;
  endDate?: string;
}): ForecastSummary {
  const days = forecast.forecast.forecastday
    .filter((day) => (!startDate || day.date >= startDate) && (!endDate || day.date <= endDate))
    .map(({ date, day }) => ({
      date,
      condition: day.condition.text,
      highF: Math.round(day.maxtemp_f),
      lowF: Math.round(day.mintemp_f),
      highC: Math.round(day.maxtemp_c),
      lowC: Math.round(day.mintemp_c),
      chanceOfRain: day.daily_chance_of_rain ?? 0,
      chanceOfSnow: day.daily_chance_of_snow ?? 0,
      precipIn: roundTo({ value: day.totalprecip_in, digits: 2 }),
      precipMm: roundTo({ value: day.totalprecip_mm, digits: 1 }),
      maxWindMph: Math.round(day.maxwind_mph),
      maxWindKph: Math.round(day.maxwind_kph),
    }));
  const { name, region, country, lat, lon, tz_id } = forecast.location;
  return { location: { name, region, country, lat, lon, timezone: tz_id ?? null }, days };
}

/**
 * Geocoding queries to try, most specific first. OpenWeather only understands a US state
 * when the country follows it ("Seattle,WA,US"), so "Seattle, WA" alone finds nothing; the
 * bare place name is the fallback for anything else it cannot parse ("Seattle, Washington").
 */
export function buildGeocodeQueries(location: string): string[] {
  const parts = location
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  const [place, region, country] = parts;
  if (!place) return [];

  const queries: string[] = [];
  const regionCode = region?.toUpperCase();
  if (regionCode && !country && US_STATE_CODES.has(regionCode)) {
    queries.push(`${place},${regionCode},US`);
  } else {
    queries.push(parts.join(','));
  }
  if (parts.length > 1) queries.push(place);
  return [...new Set(queries)];
}

export class WeatherService {
  private env: ReturnType<typeof getEnv>;

  constructor() {
    this.env = getEnv();
  }

  async getWeatherForLocation({
    location,
    coordinates,
  }: {
    location: string;
    /** When given, used instead of resolving `location`, which then only labels the result. */
    coordinates?: Coordinates;
  }): Promise<WeatherData> {
    const resolved = coordinates
      ? { name: location, ...coordinates }
      : await this.resolveLocation(location);
    const data = OpenWeatherResponseSchema.parse(
      await this.fetchOpenWeather({
        path: `/data/2.5/weather?lat=${resolved.lat}&lon=${resolved.lon}&units=imperial`,
        location,
      }),
    );

    return {
      location: resolved.name,
      temperature: Math.round(data.main.temp),
      conditions: data.weather[0]?.main ?? '',
      humidity: data.main.humidity,
      windSpeed: Math.round(data.wind.speed),
    };
  }

  /**
   * Daily forecast (up to 10 days) from the same WeatherAPI + WeatherKit path the app's
   * weather screens use. Coordinates go straight to WeatherAPI; names resolve through its
   * location search first.
   */
  async getForecastForLocation({
    location,
    coordinates: givenCoordinates,
    startDate,
    endDate,
    userId,
  }: {
    location: string;
    /** When given, used instead of resolving `location`, which then only labels the result. */
    coordinates?: Coordinates;
    startDate?: string;
    endDate?: string;
    userId?: string;
  }): Promise<ForecastSummary> {
    const { WEATHER_API_KEY } = this.env;
    if (isE2EWeatherStubKey(WEATHER_API_KEY)) {
      const [match] = searchStubLocations(location);
      return summarizeForecast({ forecast: buildStubForecast(match?.id), startDate, endDate });
    }

    const typedCoordinates = FREE_TEXT_COORDINATES_REGEX.exec(location);
    const coordinates = givenCoordinates
      ? { lat: String(givenCoordinates.lat), lon: String(givenCoordinates.lon) }
      : typedCoordinates
        ? { lat: typedCoordinates[1], lon: typedCoordinates[2] }
        : null;
    let query: string;
    // WeatherAPI's forecast body has no location id; the shared schema requires one.
    let locationId = 0;
    if (coordinates) {
      query = `${coordinates.lat},${coordinates.lon}`;
    } else {
      const [match] = WeatherApiSearchResultSchema.parse(
        await this.fetchWeatherApi({
          path: `/search.json?q=${encodeURIComponent(location)}`,
          location,
        }),
      );
      if (!match) throw new Error(`No weather location found for "${location}"`);
      query = `id:${match.id}`;
      locationId = match.id;
    }

    const raw = WeatherApiForecastBodySchema.parse(
      await this.fetchWeatherApi({
        path: `/forecast.json?q=${encodeURIComponent(query)}&days=${FORECAST_DAYS}&aqi=no&alerts=no`,
        location,
      }),
    );
    const forecast = WeatherAPIForecastResponseSchema.parse({
      ...raw,
      location: { ...raw.location, id: locationId },
    });
    const extended = await extendForecastWithWeatherKit({ env: this.env, forecast, userId });
    const summary = summarizeForecast({ forecast: extended, startDate, endDate });
    // WeatherAPI names the nearest town to a point; the caller's name is the one the user asked about.
    return givenCoordinates
      ? { ...summary, location: { ...summary.location, name: location } }
      : summary;
  }

  private async fetchWeatherApi({
    path,
    location,
  }: {
    path: string;
    location: string;
  }): Promise<unknown> {
    const response = await fetch(`${WEATHER_API_BASE_URL}${path}&key=${this.env.WEATHER_API_KEY}`);
    if (!response.ok) {
      const error = new Error(`WeatherAPI error ${response.status} (location: "${location}")`);
      captureApiException({
        error,
        operation: 'weatherService.getForecastForLocation',
        tags: { weather_api: 'weatherapi' },
        extra: { location, httpStatus: response.status, errorCode: 'WEATHERAPI_HTTP_ERROR' },
      });
      throw error;
    }
    return response.json();
  }

  private async resolveLocation(location: string): Promise<ResolvedLocation> {
    const coordinates = FREE_TEXT_COORDINATES_REGEX.exec(location);
    if (coordinates) {
      return { name: location.trim(), lat: Number(coordinates[1]), lon: Number(coordinates[2]) };
    }

    for (const query of buildGeocodeQueries(location)) {
      const [match] = GeocodeResultSchema.parse(
        await this.fetchOpenWeather({
          path: `/geo/1.0/direct?q=${encodeURIComponent(query)}&limit=1`,
          location,
        }),
      );
      if (match) {
        const region = match.state ?? match.country;
        return {
          name: region ? `${match.name}, ${region}` : match.name,
          lat: match.lat,
          lon: match.lon,
        };
      }
    }

    throw new Error(`No weather location found for "${location}"`);
  }

  private async fetchOpenWeather({
    path,
    location,
  }: {
    path: string;
    location: string;
  }): Promise<unknown> {
    const response = await fetch(
      `${OPENWEATHER_BASE_URL}${path}&appid=${this.env.OPENWEATHER_KEY}`,
    );

    if (!response.ok) {
      let apiMessage = response.statusText;
      try {
        const body = (await response.json()) as { message?: string };
        if (body.message) apiMessage = body.message;
      } catch {
        // response body not parseable — fall back to statusText
      }
      const error = new Error(
        `Weather API error ${response.status}: ${apiMessage} (location: "${location}")`,
      );
      captureApiException({
        error: error,
        operation: 'weatherService.getWeatherForLocation',
        tags: { weather_api: 'openweathermap' },
        extra: {
          location,
          apiMessage,
          httpStatus: response.status,
          errorCode: 'OPENWEATHERMAP_HTTP_ERROR',
        },
      });
      throw error;
    }

    return response.json();
  }
}
