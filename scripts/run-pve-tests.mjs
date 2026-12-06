import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outputDirectory = await mkdtemp(path.join(tmpdir(), 'battle-dice-pve-'));

// This script is the single entry point: test files are bundled separately so each runs in its own process.
const allSuites = [
  { entry: 'test/pve-regression.test.ts', output: path.join(outputDirectory, 'pve-regression.test.mjs') },
  { entry: 'test/battle-hooks.test.ts', output: path.join(outputDirectory, 'battle-hooks.test.mjs') },
  { entry: 'test/battle-lifecycle.test.ts', output: path.join(outputDirectory, 'battle-lifecycle.test.mjs') },
  { entry: 'test/feature-preservation.test.ts', output: path.join(outputDirectory, 'feature-preservation.test.mjs') },
  { entry: 'test/arch-refactor.test.ts', output: path.join(outputDirectory, 'arch-refactor.test.mjs') },
  { entry: 'test/session-stores.test.ts', output: path.join(outputDirectory, 'session-stores.test.mjs') },
  { entry: 'test/combat-presentation-replay.test.ts', output: path.join(outputDirectory, 'combat-presentation-replay.test.mjs') },
  { entry: 'test/multiplayer-picker-lifecycle.test.ts', output: path.join(outputDirectory, 'multiplayer-picker-lifecycle.test.mjs') },
  { entry: 'test/battle-hud-history.test.ts', output: path.join(outputDirectory, 'battle-hud-history.test.mjs') }
];
const suiteFilter = process.argv.find((arg) => arg.startsWith('--suite='))?.slice('--suite='.length);
const tests = process.argv.find((arg) => arg.startsWith('--test-name-pattern='))?.slice('--test-name-pattern='.length);
const requiredTestName = process.argv.find((arg) => arg.startsWith('--require-test-name='))?.slice('--require-test-name='.length);
const suites = suiteFilter ? allSuites.filter((suite) => suite.entry.includes(suiteFilter)) : allSuites;
if (suites.length === 0) throw new Error(`No PvE suites matched --suite=${suiteFilter}`);

try {
  for (const suite of suites) {
    await build({
      entryPoints: [path.join(repoRoot, suite.entry)],
      bundle: true,
      format: 'esm',
      platform: 'node',
      target: 'node20',
      outfile: suite.output,
      alias: {
        phaser: path.join(repoRoot, 'test/phaser-stub.ts')
      },
      logLevel: 'silent'
    });
  }

  const exitCode = await new Promise((resolve, reject) => {
    const testArgs = ['--test', ...(tests ? [`--test-name-pattern=${tests}`] : []), ...suites.map((suite) => suite.output)];
    const child = spawn(process.execPath, testArgs, { stdio: ['inherit', 'pipe', 'pipe'] });
    let output = '';
    child.stdout.on('data', (chunk) => {
      process.stdout.write(chunk);
      output += chunk.toString();
    });
    child.stderr.on('data', (chunk) => process.stderr.write(chunk));
    child.once('error', reject);
    child.once('exit', (code) => {
      const requiredTestPassed = output.split(/\r?\n/).some((line) => (
        /^\s*✔\s/.test(line) && line.includes(requiredTestName)
      ));
      if (code === 0 && requiredTestName && !requiredTestPassed) {
        console.error(`No passing test named "${requiredTestName}" ran; refusing to pass an empty smoke run.`);
        resolve(1);
        return;
      }
      resolve(code ?? 1);
    });
  });
  process.exitCode = exitCode;
} finally {
  await rm(outputDirectory, { recursive: true, force: true });
}
