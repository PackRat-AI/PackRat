import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { inspectArchive } from './archive-integrity';

const run = promisify(execFile);
const bounds = [-105.5, 39.94, -105.19, 40.1];
const maxZoom = 14;
const buildDate = /^[0-9]{8}$/;
const verificationWarning = /\bInvalid:/i;

async function build({
  outputParent,
  snapshot,
  localSource,
}: {
  outputParent: string;
  snapshot: string;
  localSource?: string;
}) {
  const source = `https://build.protomaps.com/${snapshot}.pmtiles`;
  const output = await mkdtemp(join(resolve(outputParent), 'packrat-boulder-'));
  try {
    const archive = join(output, 'boulder.pmtiles');
    const { stdout: version } = await run('pmtiles', ['version']);
    await run('pmtiles', [
      'extract',
      localSource ? resolve(localSource) : source,
      archive,
      `--bbox=${bounds.join(',')}`,
      `--maxzoom=${maxZoom}`,
      '--download-threads=4',
    ]);
    const { stdout, stderr } = await run('pmtiles', ['verify', archive]);
    if (verificationWarning.test(stdout) || verificationWarning.test(stderr)) {
      throw new Error(`PMTiles verifier reported a warning: ${stdout || stderr}`);
    }

    const integrity = await inspectArchive(archive);
    const receipt = {
      schemaVersion: 1,
      region: 'boulder-front-range',
      requestedBounds: bounds,
      maxZoom,
      source,
      upstreamBuild: snapshot,
      input: localSource ? basename(localSource) : source,
      tool: version.trim(),
      attribution: '© OpenStreetMap contributors, Protomaps basemap, ESA WorldCover (CC BY 4.0)',
      licenseDetails: 'https://github.com/protomaps/basemaps/blob/main/LICENSE_DATA.md',
      archive: 'boulder.pmtiles',
      integrity,
    };
    await writeFile(join(output, 'receipt.json'), `${JSON.stringify(receipt, null, 2)}\n`);
    return output;
  } catch (error) {
    await rm(output, { recursive: true, force: true });
    throw error;
  }
}

if (import.meta.main) {
  try {
    const [parent, snapshot, localSource, extra] = Bun.argv.slice(2);
    if (!parent || !snapshot || !buildDate.test(snapshot) || extra !== undefined) {
      throw new Error(
        'Usage: bun scripts/offline-maps/build-boulder-pilot.ts OUTPUT_PARENT YYYYMMDD [LOCAL_PLANET_PMTILES]',
      );
    }
    console.log(await build({ outputParent: parent, snapshot, localSource }));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
