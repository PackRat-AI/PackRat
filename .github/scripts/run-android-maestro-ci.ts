import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { nodeEnv } from '@packrat/env/node';

async function run(command: string[], opts: { allowFailure?: boolean } = {}) {
  const child = Bun.spawn(command, {
    stdout: 'inherit',
    stderr: 'inherit',
  });
  const exitCode = await child.exited;
  if (exitCode !== 0 && !opts.allowFailure) {
    throw new Error(`${command.join(' ')} exited with ${exitCode}`);
  }
  return exitCode;
}

async function output(command: string[]) {
  const child = Bun.spawn(command, {
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const [stdout, exitCode] = await Promise.all([new Response(child.stdout).text(), child.exited]);
  if (exitCode !== 0) return '';
  return stdout.trim();
}

async function waitForReadyDevice() {
  await run(['adb', 'wait-for-device']);

  for (let i = 0; i < 30; i++) {
    const state = await output(['adb', 'get-state']);
    const boot = (await output(['adb', 'shell', 'getprop', 'sys.boot_completed'])).replace(
      /\r/g,
      '',
    );

    if (state === 'device' && boot === '1') return;
    await Bun.sleep(1000);
  }

  console.error('Android device did not become ready. adb devices:');
  await run(['adb', 'devices', '-l'], { allowFailure: true });
  throw new Error('Android device did not become ready');
}

await mkdir('test-results', { recursive: true });
const appId = nodeEnv.APP_ID;
if (!appId) {
  throw new Error('APP_ID is required for Android Maestro CI');
}

await waitForReadyDevice();
// The CI emulator is slow enough that the launcher and the app trip "isn't responding"
// dialogs mid-suite, covering whatever the flow is waiting for. Hide crash/ANR dialogs
// for the whole run, and stop the Pixel Launcher outright since no flow needs it.
await run(['adb', 'shell', 'settings', 'put', 'global', 'hide_error_dialogs', '1'], {
  allowFailure: true,
});
await run(
  ['adb', 'shell', 'pm', 'disable-user', '--user', '0', 'com.google.android.apps.nexuslauncher'],
  { allowFailure: true },
);
await run(['adb', 'install', '-r', '-d', 'apps/expo/build/PackRat.apk']);
await waitForReadyDevice();
await run(['adb', 'shell', 'pm', 'path', appId]);
await run(['adb', 'shell', 'pm', 'clear', appId]);
await run(['adb', 'shell', 'monkey', '-p', appId, '-c', 'android.intent.category.LAUNCHER', '1']);
await waitForReadyDevice();
await run(['adb', 'shell', 'input', 'keyevent', 'KEYCODE_BACK'], { allowFailure: true });
await run(['adb', 'shell', 'input', 'keyevent', 'KEYCODE_BACK'], { allowFailure: true });
// Maestro writes evaluated commands, including the typed test password, into maestro.log and
// commands-*.json. The debug folder is uploaded as an artifact, so scrub it whether or not the
// suite passes. JSON files carry the escaped form, so both forms are replaced. A file that
// cannot be scrubbed is deleted, so the upload never carries an unredacted copy.
async function redactSecrets({ dir, secrets }: { dir: string; secrets: string[] }) {
  const values = [
    ...new Set(
      secrets
        .filter((value) => value.length > 0)
        .flatMap((value) => [value, JSON.stringify(value).slice(1, -1)]),
    ),
  ];
  if (values.length === 0) return;
  const entries = await readdir(dir, { recursive: true, withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (!entry.isFile() || entry.name.endsWith('.png')) continue;
    const path = join(entry.parentPath, entry.name);
    try {
      const content = await readFile(path, 'utf8');
      const redacted = values.reduce(
        (text, value) => text.split(value).join('[REDACTED]'),
        content,
      );
      if (redacted !== content) await writeFile(path, redacted);
    } catch (error) {
      console.error(`Could not redact ${path}; deleting it before upload.`, error);
      await rm(path, { force: true });
    }
  }
}

try {
  await run([
    'bun',
    'run',
    '.maestro/run-suite.ts',
    'android',
    '--format',
    'junit',
    '--output',
    'test-results/maestro-results.xml',
    '--debug-output',
    'test-results/maestro-debug',
    '--flatten-debug-output',
  ]);
} finally {
  await redactSecrets({ dir: 'test-results', secrets: [nodeEnv.TEST_PASSWORD ?? ''] });
}
