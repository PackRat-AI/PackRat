import { basename, dirname, join } from 'node:path';
import { inspectArchive, parseIntegrity } from './archive-integrity';

interface Catalog {
  schemaVersion: 1;
  regions: unknown[];
}

function isCatalog(value: unknown): value is Catalog {
  return (
    typeof value === 'object' &&
    value !== null &&
    'schemaVersion' in value &&
    value.schemaVersion === 1 &&
    'generatedAt' in value &&
    typeof value.generatedAt === 'string' &&
    Number.isFinite(Date.parse(value.generatedAt)) &&
    'regions' in value &&
    Array.isArray(value.regions) &&
    value.regions.length > 0
  );
}

function readEntry(value: unknown) {
  if (
    !value ||
    typeof value !== 'object' ||
    !('id' in value) ||
    typeof value.id !== 'string' ||
    !value.id.trim() ||
    !('name' in value) ||
    typeof value.name !== 'string' ||
    !value.name.trim() ||
    !('bounds' in value) ||
    !Array.isArray(value.bounds) ||
    value.bounds.length !== 4 ||
    !value.bounds.every(
      (coordinate) => typeof coordinate === 'number' && Number.isFinite(coordinate),
    ) ||
    !('archive' in value) ||
    typeof value.archive !== 'object' ||
    !value.archive ||
    !('url' in value.archive) ||
    typeof value.archive.url !== 'string' ||
    !('bytes' in value.archive) ||
    !('sha256' in value.archive) ||
    !('attribution' in value.archive) ||
    typeof value.archive.attribution !== 'string' ||
    !value.archive.attribution.trim()
  ) {
    throw new Error('Invalid portable map region');
  }
  const [west, south, east, north] = value.bounds;
  if (
    !(west >= -180 && west < east && east <= 180 && south >= -90 && south < north && north <= 90)
  ) {
    throw new Error(`Invalid geographic bounds for ${value.id}`);
  }
  const integrity = parseIntegrity({
    format: 'pmtiles-v3',
    bytes: value.archive.bytes,
    sha256: value.archive.sha256,
  });
  const url = new URL(value.archive.url);
  const filename = `${integrity.sha256}.pmtiles`;
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    basename(url.pathname) !== filename
  ) {
    throw new Error(`Invalid immutable archive URL for ${value.id}`);
  }
  return { id: value.id, url, integrity, filename };
}

async function verifyRelease(path: string, publishOrigin?: URL) {
  const catalog = await Bun.file(path).json();
  if (!isCatalog(catalog)) throw new Error('Expected a nonempty portable map catalog v1');
  const ids = new Set<string>();
  let bytes = 0;
  for (const region of catalog.regions) {
    const entry = readEntry(region);
    if (ids.has(entry.id)) throw new Error(`Duplicate region ID ${entry.id}`);
    ids.add(entry.id);
    const localPath = join(dirname(path), 'archives', entry.filename);
    await inspectArchive(localPath, entry.integrity);
    const header = Buffer.from(await Bun.file(localPath).slice(0, 127).arrayBuffer());
    if (header[99] !== 1) throw new Error(`Expected a vector PMTiles archive for ${entry.id}`);
    bytes += entry.integrity.bytes;
    if (publishOrigin) {
      const expected = new URL(`archives/${entry.filename}`, publishOrigin);
      if (entry.url.href !== expected.href)
        throw new Error(`Unexpected publish URL for ${entry.id}`);
      const response = await fetch(expected, {
        redirect: 'error',
        headers: { Range: 'bytes=0-126', 'Accept-Encoding': 'identity' },
        signal: AbortSignal.timeout(15000),
      });
      try {
        if (
          response.status !== 206 ||
          response.headers.get('content-length') !== '127' ||
          response.headers.get('content-range') !== `bytes 0-126/${entry.integrity.bytes}`
        ) {
          throw new Error(`Server did not return the expected archive range for ${entry.id}`);
        }
        if (!header.equals(Buffer.from(await response.arrayBuffer()))) {
          throw new Error(
            `Served archive header differs from the verified archive for ${entry.id}`,
          );
        }
      } finally {
        if (!response.bodyUsed) await response.body?.cancel();
      }
    }
  }
  return { regions: ids.size, bytes, rangeDeliveryChecked: Boolean(publishOrigin) };
}

if (import.meta.main) {
  try {
    const [catalogPath, origin, extra] = Bun.argv.slice(2);
    if (!catalogPath || extra !== undefined) {
      throw new Error(
        'Usage: bun scripts/offline-maps/verify-catalog-release.ts CATALOG [PUBLISH_ORIGIN]',
      );
    }
    const publishOrigin = origin
      ? new URL(origin.endsWith('/') ? origin : `${origin}/`)
      : undefined;
    console.log(JSON.stringify(await verifyRelease(catalogPath, publishOrigin), null, 2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
