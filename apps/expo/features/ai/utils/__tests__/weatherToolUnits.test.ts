import { describe, expect, it } from 'vitest';
import { toMetricWeather } from '../weatherToolUnits';

describe('toMetricWeather', () => {
  it('passes metric (on-device) readings through unchanged', () => {
    expect(toMetricWeather({ temperature: 12, windSpeed: 20, units: 'metric' })).toEqual({
      celsius: 12,
      kph: 20,
    });
  });

  it('converts imperial (cloud) readings, the default when no unit is given', () => {
    const result = toMetricWeather({ temperature: 50, windSpeed: 10 });
    expect(result.celsius).toBe(10);
    expect(result.kph).toBeCloseTo(16.09344, 5);
  });

  it('treats an explicit imperial reading the same as an unmarked one', () => {
    expect(toMetricWeather({ temperature: 212, windSpeed: 0, units: 'imperial' })).toEqual({
      celsius: 100,
      kph: 0,
    });
  });

  it('keeps a missing wind speed missing', () => {
    expect(toMetricWeather({ temperature: 32, windSpeed: undefined })).toEqual({
      celsius: 0,
      kph: null,
    });
    expect(toMetricWeather({ temperature: 5, windSpeed: null, units: 'metric' })).toEqual({
      celsius: 5,
      kph: null,
    });
  });
});
