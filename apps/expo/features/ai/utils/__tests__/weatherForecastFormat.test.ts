import { describe, expect, it } from 'vitest';
import {
  type ForecastDay,
  forecastDayLabel,
  forecastPrecipitation,
  formatForecastDay,
  parseForecastDate,
} from '../weatherForecastFormat';

const day: ForecastDay = {
  date: '2026-12-12',
  condition: 'Light snow',
  highF: 35.6,
  lowF: 23,
  highC: 2,
  lowC: -5,
  chanceOfRain: 10,
  chanceOfSnow: 70,
  precipIn: 0.2,
  precipMm: 5,
  maxWindMph: 12.4,
  maxWindKph: 20,
};

describe('parseForecastDate', () => {
  it('reads the calendar day without a time-zone shift', () => {
    const parsed = parseForecastDate('2026-12-12');
    expect([parsed?.getFullYear(), parsed?.getMonth(), parsed?.getDate()]).toEqual([2026, 11, 12]);
  });

  it('rejects malformed and impossible dates', () => {
    expect(parseForecastDate('12/12/2026')).toBeNull();
    expect(parseForecastDate('2026-02-30')).toBeNull();
  });
});

describe('forecastDayLabel', () => {
  it('gives a short weekday and month-day', () => {
    expect(forecastDayLabel({ date: '2026-12-12', locale: 'en-US' })).toEqual({
      weekday: 'Sat',
      date: 'Dec 12',
    });
  });

  it('shows the raw date when it cannot be read', () => {
    expect(forecastDayLabel({ date: 'soon', locale: 'en-US' })).toEqual({
      weekday: '',
      date: 'soon',
    });
  });
});

describe('forecastPrecipitation', () => {
  it('shows snow when it is the likelier', () => {
    expect(forecastPrecipitation({ chanceOfRain: 10, chanceOfSnow: 70 })).toEqual({
      kind: 'snow',
      chance: 70,
    });
  });

  it('shows rain otherwise, including a tie and a dry day', () => {
    expect(forecastPrecipitation({ chanceOfRain: 40, chanceOfSnow: 40 })).toEqual({
      kind: 'rain',
      chance: 40,
    });
    expect(forecastPrecipitation({ chanceOfRain: 0, chanceOfSnow: 0 })).toEqual({
      kind: 'rain',
      chance: 0,
    });
  });

  it('rounds and clamps to a whole percent', () => {
    expect(forecastPrecipitation({ chanceOfRain: 104.6, chanceOfSnow: -3 })).toEqual({
      kind: 'rain',
      chance: 100,
    });
  });
});

describe('formatForecastDay', () => {
  it('passes the metric readings to the unit helpers', () => {
    const row = formatForecastDay({
      day,
      displayTemperature: (celsius) => `${celsius}C`,
      displayWindSpeed: (kph) => `${kph}kph`,
      locale: 'en-US',
    });
    expect(row).toEqual({
      weekday: 'Sat',
      date: 'Dec 12',
      high: '2C',
      low: '-5C',
      wind: '20kph',
      precipitation: { kind: 'snow', chance: 70 },
    });
  });
});
