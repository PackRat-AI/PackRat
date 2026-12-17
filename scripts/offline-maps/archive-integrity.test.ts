import { afterEach, beforeEach, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { inspectArchive, parseIntegrity } from './archive-integrity';

let directory: string;
let archivePath: string;

beforeEach(async () => {
  directory = await mkdtemp(join(import.meta.dir, '.archive-test-'));
  archivePath = join(directory, 'region.pmtiles');
});

afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

function headerFixture() {
  const file = Buffer.alloc(130);
  file.write('PMTiles');
  file[7] = 3;
  file.writeBigUInt64LE(127n, 8);
  file.writeBigUInt64LE(1n, 16);
  file.writeBigUInt64LE(128n, 24);
  file.writeBigUInt64LE(1n, 32);
  file.writeBigUInt64LE(129n, 56);
  file.writeBigUInt64LE(1n, 64);
  return file;
}

test('inspects and verifies an archive using its exact bytes', async () => {
  const file = headerFixture();
  await writeFile(archivePath, file);
  const expected = {
    format: 'pmtiles-v3',
    bytes: file.length,
    sha256: createHash('sha256').update(file).digest('hex'),
  } as const;
  expect(await inspectArchive(archivePath)).toEqual(expected);
  expect(await inspectArchive(archivePath, parseIntegrity(expected))).toEqual(expected);
});

test('rejects same-size corruption and incomplete copies', async () => {
  const file = headerFixture();
  await writeFile(archivePath, file);
  const expected = await inspectArchive(archivePath);
  file[129] = 1;
  await writeFile(archivePath, file);
  await expect(inspectArchive(archivePath, expected)).rejects.toThrow('SHA-256');
  await writeFile(archivePath, file.subarray(0, 129));
  await expect(inspectArchive(archivePath, expected)).rejects.toThrow('byte length');
  await expect(inspectArchive(archivePath)).rejects.toThrow('section falls outside');
});

test('rejects non-PMTiles and incomplete headers', async () => {
  const file = headerFixture();
  file[7] = 2;
  await writeFile(archivePath, file);
  await expect(inspectArchive(archivePath)).rejects.toThrow('PMTiles v3 header');
  await writeFile(archivePath, file.subarray(0, 100));
  await expect(inspectArchive(archivePath)).rejects.toThrow('PMTiles v3 header');
});

test('accepts large safe byte counts and rejects invalid integrity metadata', () => {
  const record = { format: 'pmtiles-v3', bytes: 2 ** 42, sha256: 'a'.repeat(64) } as const;
  expect(parseIntegrity(record)).toEqual(record);
  for (const invalid of [
    null,
    { ...record, format: 'pmtiles-v2' },
    { ...record, bytes: 2 ** 53 },
    { ...record, bytes: 128.5 },
    { ...record, sha256: 'g'.repeat(64) },
  ]) {
    expect(() => parseIntegrity(invalid)).toThrow('Invalid PMTiles integrity record');
  }
});

test('rejects a missing root directory or metadata and misplaced root directory', async () => {
  for (const field of [16, 32, 8]) {
    const file = headerFixture();
    file.writeBigUInt64LE(field === 8 ? 16_384n : 0n, field);
    await writeFile(archivePath, file);
    await expect(inspectArchive(archivePath)).rejects.toThrow('root directory or metadata');
  }
});

test('verifies the generated Boulder raster fixture', async () => {
  const fixture = join(import.meta.dir, 'fixtures');
  const record = parseIntegrity(await Bun.file(join(fixture, 'synthetic-integrity.json')).json());
  expect(await inspectArchive(join(fixture, 'synthetic.pmtiles'), record)).toEqual(record);
});
