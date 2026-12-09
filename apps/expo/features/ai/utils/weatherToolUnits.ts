/**
 * The chat's weather lookup reaches the card from two places with different units: the cloud
 * assistant's tool reports °F and mph (it asks OpenWeather for imperial), while the on-device tool
 * reuses the weather screens' data, in °C and km/h, and marks it `units: 'metric'`. The card's
 * display helpers take °C and km/h, so this brings both to that base.
 */
export function toMetricWeather({
  temperature,
  windSpeed,
  units,
}: {
  temperature: number;
  windSpeed: number | null | undefined;
  units?: 'metric' | 'imperial';
}): { celsius: number; kph: number | null } {
  const kph = windSpeed === null || windSpeed === undefined ? null : windSpeed;
  if (units === 'metric') return { celsius: temperature, kph };
  return {
    celsius: ((temperature - 32) * 5) / 9,
    kph: kph === null ? null : kph * 1.609344,
  };
}
