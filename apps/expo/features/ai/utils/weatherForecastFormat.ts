import { clamp } from '@packrat/utils';
/** One day of the cloud assistant's `getWeatherForecast` result. */
export interface ForecastDay {
  /** YYYY-MM-DD in the place's own time zone. */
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
}

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * The calendar day a YYYY-MM-DD string names, built from its parts so it never shifts a day the
 * way `new Date('2026-12-13')` (read as UTC midnight) does west of Greenwich. Null if malformed.
 */
export function parseForecastDate(date: string): Date | null {
  const match = ISO_DATE.exec(date);
  if (!match) return null;
  const [, year, month, day] = match;
  const parsed = new Date(Number(year), Number(month) - 1, Number(day));
  return parsed.getDate() === Number(day) ? parsed : null;
}

/** "Sat" and "Dec 13" for a forecast row, in the given locale. Falls back to the raw date. */
export function forecastDayLabel({ date, locale }: { date: string; locale?: string }): {
  weekday: string;
  date: string;
} {
  const parsed = parseForecastDate(date);
  if (!parsed) return { weekday: '', date };
  return {
    weekday: parsed.toLocaleDateString(locale, { weekday: 'short' }),
    date: parsed.toLocaleDateString(locale, { month: 'short', day: 'numeric' }),
  };
}

/**
 * Which chance a row shows: snow when snow is the likelier of the two, otherwise rain. Rounded to
 * a whole percent and clamped to 0–100.
 */
export function forecastPrecipitation(day: Pick<ForecastDay, 'chanceOfRain' | 'chanceOfSnow'>): {
  kind: 'rain' | 'snow';
  chance: number;
} {
  const rain = clamp(Math.round(day.chanceOfRain), 0, 100);
  const snow = clamp(Math.round(day.chanceOfSnow), 0, 100);
  return snow > rain ? { kind: 'snow', chance: snow } : { kind: 'rain', chance: rain };
}

/** A forecast row's readings, formatted with the hiker's own temperature and wind units. */
export function formatForecastDay({
  day,
  displayTemperature,
  displayWindSpeed,
  locale,
}: {
  day: ForecastDay;
  /** Takes °C. */
  displayTemperature: (celsius: number) => string;
  /** Takes km/h. */
  displayWindSpeed: (kph: number) => string;
  locale?: string;
}) {
  return {
    ...forecastDayLabel({ date: day.date, locale }),
    high: displayTemperature(day.highC),
    low: displayTemperature(day.lowC),
    wind: displayWindSpeed(day.maxWindKph),
    precipitation: forecastPrecipitation(day),
  };
}
