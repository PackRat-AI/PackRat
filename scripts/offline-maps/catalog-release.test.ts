import { expect, test } from 'bun:test';
import { copyFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inspectArchive } from './archive-integrity';

const archive = join(import.meta.dir, 'fixtures', 'synthetic.pmtiles');
const verifier = join(import.meta.dir, 'verify-catalog-release.ts');

test('a correctly hashed raster archive is rejected by the vector catalog gate', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'packrat-release-'));
  try {
    const integrity = await inspectArchive(archive);
    const filename = `${integrity.sha256}.pmtiles`;
    const archives = join(directory, 'archives');
    await mkdir(archives);
    await copyFile(archive, join(archives, filename));
    const catalog = join(directory, 'catalog.json');
    await Bun.write(
      catalog,
      JSON.stringify({
        schemaVersion: 1,
        generatedAt: '2026-11-29T00:00:00Z',
        regions: [
          {
            id: 'boulder',
            name: 'Boulder',
            bounds: [-106, 39, -105, 40],
            archive: {
              url: `https://maps.example.invalid/archives/${filename}`,
              bytes: integrity.bytes,
              sha256: integrity.sha256,
              attribution: 'Synthetic fixture',
            },
          },
        ],
      }),
    );
    const result = Bun.spawnSync([process.execPath, verifier, catalog]);
    expect(result.exitCode).toBe(1);
    expect(result.stderr.toString()).toContain('Expected a vector PMTiles archive for boulder');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
