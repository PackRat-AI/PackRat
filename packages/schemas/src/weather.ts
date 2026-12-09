import { z } from 'zod';

export const LocationSchema = z.object({
  id: z.number(),
  name: z.string(),
  region: z.string(),
  country: z.string(),
  lat: z.number(),
  lon: z.number(),
});

// Extended location schema for API responses
export const WeatherAPILocationSchema = z.object({
  id: z.number(),
  name: z.string(),
  region: z.string(),
  country: z.string(),
  lat: z.number(),
  lon: z.number(),
  tz_id: z.string().optional(),
  localtime_epoch: z.number().optional(),
  localtime: z.string().optional(),
});

/**
 * Elysia's query parser splits a value containing a comma into an array
 * (e.g. `?q=Bishop, California` → `['Bishop', ' California']`). A plain
 * `z.string()` then rejects it with a 400 "Validation failed" before the
 * handler runs — which breaks the very common "City, Region" phrasing.
 *
 * `queryString` accepts either a string or a string[] and normalizes to a
 * single comma-joined string so the handler always sees a plain string and
 * WeatherAPI receives the full location text (it accepts `Bishop,California`).
 */
const queryString = z
  .union([z.string(), z.array(z.string())])
  .transform((value) => (Array.isArray(value) ? value.join(',') : value));

export const WeatherSearchQuerySchema = z.object({
  q: queryString.optional(),
});

export const WeatherByNameQuerySchema = z.object({
  // min length is enforced after normalization on the joined string.
  q: queryString.refine((value) => value.length >= 2, {
    message: 'q must be at least 2 characters',
  }),
});

export const WeatherCoordinateQuerySchema = z.object({
  lat: z.string(),
  lon: z.string(),
});

export const WeatherLocationIdSchema = z.object({
  id: z.string(),
});

export const WeatherConditionSchema = z.object({
  text: z.string(),
  icon: z.string(),
  code: z.number(),
});

// Air quality schema based on actual API response
export const AirQualitySchema = z.object({
  co: z.number(),
  no2: z.number(),
  o3: z.number(),
  so2: z.number(),
  pm2_5: z.number(),
  pm10: z.number(),
  'us-epa-index': z.number(),
  'gb-defra-index': z.number(),
});

export const WeatherCurrentSchema = z.object({
  last_updated: z.string(),
  temp_c: z.number(),
  temp_f: z.number(),
  condition: WeatherConditionSchema,
  wind_mph: z.number(),
  wind_kph: z.number(),
  wind_degree: z.number(),
  wind_dir: z.string(),
  pressure_mb: z.number(),
  pressure_in: z.number(),
  precip_mm: z.number(),
  precip_in: z.number(),
  humidity: z.number(),
  cloud: z.number(),
  feelslike_c: z.number(),
  feelslike_f: z.number(),
  vis_km: z.number(),
  vis_miles: z.number(),
  uv: z.number(),
  gust_mph: z.number().optional(),
  gust_kph: z.number().optional(),
  // Additional fields from actual API response
  is_day: z.number(),
  windchill_c: z.number().optional(),
  windchill_f: z.number().optional(),
  heatindex_c: z.number().optional(),
  heatindex_f: z.number().optional(),
  dewpoint_c: z.number().optional(),
  dewpoint_f: z.number().optional(),
  will_it_rain: z.number().optional(),
  chance_of_rain: z.number().optional(),
  will_it_snow: z.number().optional(),
  chance_of_snow: z.number().optional(),
  snow_cm: z.number().optional(),
  air_quality: AirQualitySchema.optional(),
  short_rad: z.number().optional(),
  diff_rad: z.number().optional(),
  dni: z.number().optional(),
  gti: z.number().optional(),
});

export const WeatherDaySchema = z.object({
  maxtemp_c: z.number(),
  maxtemp_f: z.number(),
  mintemp_c: z.number(),
  mintemp_f: z.number(),
  avgtemp_c: z.number(),
  avgtemp_f: z.number(),
  maxwind_mph: z.number(),
  maxwind_kph: z.number(),
  totalprecip_mm: z.number(),
  totalprecip_in: z.number(),
  totalsnow_cm: z.number(),
  avghumidity: z.number(),
  avgvis_km: z.number(),
  avgvis_miles: z.number(),
  uv: z.number(),
  condition: WeatherConditionSchema,
  daily_chance_of_rain: z.number().optional(),
  daily_chance_of_snow: z.number().optional(),
});

export const WeatherHourSchema = z.object({
  time_epoch: z.number(),
  time: z.string(),
  temp_c: z.number(),
  temp_f: z.number(),
  condition: WeatherConditionSchema,
  wind_mph: z.number(),
  wind_kph: z.number(),
  wind_degree: z.number(),
  wind_dir: z.string(),
  pressure_mb: z.number(),
  pressure_in: z.number(),
  precip_mm: z.number(),
  precip_in: z.number(),
  humidity: z.number(),
  cloud: z.number(),
  feelslike_c: z.number(),
  feelslike_f: z.number(),
  vis_km: z.number(),
  vis_miles: z.number(),
  uv: z.number(),
  gust_mph: z.number().optional(),
  gust_kph: z.number().optional(),
  chance_of_rain: z.number().optional(),
  chance_of_snow: z.number().optional(),
  // Additional fields from actual API response
  is_day: z.number(),
  windchill_c: z.number().optional(),
  windchill_f: z.number().optional(),
  heatindex_c: z.number().optional(),
  heatindex_f: z.number().optional(),
  dewpoint_c: z.number().optional(),
  dewpoint_f: z.number().optional(),
  will_it_rain: z.number().optional(),
  will_it_snow: z.number().optional(),
  snow_cm: z.number().optional(),
  air_quality: AirQualitySchema.optional(),
  short_rad: z.number().optional(),
  diff_rad: z.number().optional(),
  dni: z.number().optional(),
  gti: z.number().optional(),
});

export const WeatherForecastDaySchema = z.object({
  date: z.string(),
  date_epoch: z.number(),
  day: WeatherDaySchema,
  astro: z
    .object({
      sunrise: z.string(),
      sunset: z.string(),
      moonrise: z.string(),
      moonset: z.string(),
      moon_phase: z.string(),
      moon_illumination: z.number(),
    })
    .optional(),
  hour: z.array(WeatherHourSchema),
});

export const WeatherAlertItemSchema = z.object({
  headline: z.string(),
  msgtype: z.string(),
  severity: z.string(),
  urgency: z.string(),
  areas: z.string(),
  category: z.string(),
  certainty: z.string(),
  event: z.string(),
  note: z.string().optional(),
  effective: z.string(),
  expires: z.string(),
  desc: z.string(),
  instruction: z.string().optional(),
});

export const WeatherAlertSchema = z
  .object({
    alert: z.array(WeatherAlertItemSchema).optional(),
  })
  .optional();

/** Only the alert block of a WeatherAPI forecast — all a coordinate alert check reads. */
export const WeatherAPIAlertsOnlyResponseSchema = z.object({
  alerts: WeatherAlertSchema,
});

export const WeatherForecastSchema = z.object({
  location: WeatherAPILocationSchema,
  current: WeatherCurrentSchema,
  forecast: z.object({
    forecastday: z.array(WeatherForecastDaySchema),
  }),
});

// Raw WeatherAPI.com response schemas for internal use
export const WeatherAPISearchResponseSchema = z.array(
  z.object({
    id: z.number(),
    name: z.string(),
    region: z.string(),
    country: z.string(),
    lat: z.number(),
    lon: z.number(),
    url: z.string().optional(),
  }),
);

export const WeatherAPICurrentResponseSchema = z.object({
  location: WeatherAPILocationSchema,
  current: WeatherCurrentSchema,
});

/**
 * Credit for forecast days that came from a provider whose terms require it
 * (Apple Weather). Present only when such days are in the response; clients
 * show the mark and the legal link wherever those days appear.
 */
export const WeatherAttributionSchema = z.object({
  serviceName: z.string(),
  legalPageUrl: z.string().url(),
  logoLightUrl: z.string().url(),
  logoDarkUrl: z.string().url(),
});

export const WeatherAPIForecastResponseSchema = z.object({
  location: WeatherAPILocationSchema,
  current: WeatherCurrentSchema,
  forecast: z.object({
    forecastday: z.array(WeatherForecastDaySchema),
  }),
  alerts: WeatherAlertSchema.optional(),
  attribution: WeatherAttributionSchema.optional(),
});

export const LocationSearchResponseSchema = z.array(LocationSchema);

// Export types for use in the application
export type Location = z.infer<typeof LocationSchema>;
export type WeatherAPILocation = z.infer<typeof WeatherAPILocationSchema>;
export type WeatherCondition = z.infer<typeof WeatherConditionSchema>;
export type AirQuality = z.infer<typeof AirQualitySchema>;
export type WeatherCurrent = z.infer<typeof WeatherCurrentSchema>;
export type WeatherDay = z.infer<typeof WeatherDaySchema>;
export type WeatherHour = z.infer<typeof WeatherHourSchema>;
export type WeatherForecastDay = z.infer<typeof WeatherForecastDaySchema>;
export type WeatherAlert = z.infer<typeof WeatherAlertSchema>;
export type WeatherAlertItem = z.infer<typeof WeatherAlertItemSchema>;
export type WeatherForecast = z.infer<typeof WeatherForecastSchema>;
export type WeatherAPISearchResponse = z.infer<typeof WeatherAPISearchResponseSchema>;
export type WeatherAPICurrentResponse = z.infer<typeof WeatherAPICurrentResponseSchema>;
export type WeatherAPIForecastResponse = z.infer<typeof WeatherAPIForecastResponseSchema>;
export type WeatherAttribution = z.infer<typeof WeatherAttributionSchema>;
export type LocationSearchResponse = z.infer<typeof LocationSearchResponseSchema>;

// ─── OpenWeather (api.openweathermap.org) response ────────────────────────────
// Used by @packrat/api WeatherService to validate the upstream payload.
export const OpenWeatherResponseSchema = z.object({
  main: z.object({ temp: z.number(), humidity: z.number() }),
  weather: z.array(z.object({ main: z.string() })),
  wind: z.object({ speed: z.number() }),
});

/** OpenWeather direct-geocoding results, used to resolve a place name to coordinates. */
export const GeocodeResultSchema = z.array(
  z.object({
    name: z.string(),
    lat: z.number(),
    lon: z.number(),
    country: z.string().optional(),
    state: z.string().optional(),
  }),
);

/** WeatherAPI search hits; only the id is read. */
export const WeatherApiSearchResultSchema = z.array(z.object({ id: z.number() }));
