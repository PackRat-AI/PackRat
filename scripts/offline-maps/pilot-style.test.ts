import { expect, test } from 'bun:test';
import day from '../../tools/maplibre-pilot/shared/day.json';
import night from '../../tools/maplibre-pilot/shared/night.json';
import vector from '../../tools/maplibre-pilot/shared/vector.json';

test('both pilot themes use the same locally injected archive and overlay', () => {
  expect(day.sources).toEqual(night.sources);
  expect(day.center).toEqual(night.center);
  expect(day.layers.map((layer) => layer.id)).toEqual(night.layers.map((layer) => layer.id));
  for (const style of [day, night, vector]) {
    expect(style.version).toBe(8);
    expect(style.sources.basemap.url).toBe('ARCHIVE_URL_PLACEHOLDER');
    expect(JSON.stringify(style)).not.toMatch(/https?:\/\//);
  }
  expect(vector.sources.basemap.attribution).toContain('ESA WorldCover');
  expect(vector.sources.basemap.attribution).toContain('OpenStreetMap');
  expect(day.layers[0]?.paint).not.toEqual(night.layers[0]?.paint);
});
