import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { open } from 'node:fs/promises';

const format = 'pmtiles-v3';
const headerBytes = 127;
const rootDirectoryLimit = 16_384n;
const sha256Pattern = /^[0-9a-f]{64}$/;

interface ArchiveIntegrity {
  format: typeof format;
  bytes: number;
  sha256: string;
}

export function parseIntegrity(value: unknown): ArchiveIntegrity {
  if (
    !value ||
    typeof value !== 'object' ||
    !('format' in value) ||
    value.format !== format ||
    !('bytes' in value) ||
    typeof value.bytes !== 'number' ||
    !Number.isSafeInteger(value.bytes) ||
    value.bytes < headerBytes ||
    !('sha256' in value) ||
    typeof value.sha256 !== 'string' ||
    !sha256Pattern.test(value.sha256)
  ) {
    throw new Error('Invalid PMTiles integrity record');
  }
  return { format, bytes: value.bytes, sha256: value.sha256 };
}

function validateHeader(header: Buffer, bytes: number) {
  if (header.toString('utf8', 0, 7) !== 'PMTiles' || header[7] !== 3) {
    throw new Error('Expected a PMTiles v3 header');
  }
  if (
    header.readBigUInt64LE(16) === 0n ||
    header.readBigUInt64LE(32) === 0n ||
    header.readBigUInt64LE(8) + header.readBigUInt64LE(16) > rootDirectoryLimit
  ) {
    throw new Error('Invalid PMTiles root directory or metadata');
  }
  // Four offset/length pairs follow the magic number and version.
  for (const field of [8, 24, 40, 56]) {
    const offset = header.readBigUInt64LE(field);
    const length = header.readBigUInt64LE(field + 8);
    if ((length > 0n && offset < BigInt(headerBytes)) || offset + length > BigInt(bytes)) {
      throw new Error('PMTiles section falls outside the archive');
    }
  }
}

export async function inspectArchive(
  path: string,
  expected?: ArchiveIntegrity,
): Promise<ArchiveIntegrity> {
  const file = await open(path, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const start = await file.stat();
    if (!start.isFile()) throw new Error('Expected a regular archive file');
    if (expected && start.size !== expected.bytes) {
      throw new Error('Archive byte length does not match integrity record');
    }

    if (start.size < headerBytes) throw new Error('Expected a PMTiles v3 header');
    const hash = createHash('sha256');
    const header = Buffer.alloc(headerBytes);
    let bytes = 0;
    for await (const chunk of file.createReadStream({ autoClose: false })) {
      if (bytes < headerBytes) {
        chunk.copy(header, bytes, 0, headerBytes - bytes);
        if (bytes + chunk.length >= headerBytes) validateHeader(header, start.size);
      }
      bytes += chunk.length;
      hash.update(chunk);
    }
    const end = await file.stat();
    if (bytes !== start.size || end.size !== start.size || end.mtimeMs !== start.mtimeMs) {
      throw new Error('Archive changed while reading');
    }
    const sha256 = hash.digest('hex');
    if (expected && sha256 !== expected.sha256) {
      throw new Error('Archive SHA-256 does not match integrity record');
    }
    return { format, bytes, sha256 };
  } finally {
    await file.close();
  }
}

if (import.meta.main) {
  try {
    const [archive, integrityRecord, extra] = Bun.argv.slice(2);
    if (!archive || extra !== undefined) {
      throw new Error(
        'Usage: bun scripts/offline-maps/archive-integrity.ts ARCHIVE [INTEGRITY_JSON]',
      );
    }
    const expected = integrityRecord
      ? parseIntegrity(await Bun.file(integrityRecord).json())
      : undefined;
    console.log(JSON.stringify(await inspectArchive(archive, expected), null, 2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
