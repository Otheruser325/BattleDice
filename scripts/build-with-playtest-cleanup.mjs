import { spawnSync } from 'node:child_process';
import path from 'node:path';

const npmCommand = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const npmCli = process.env.npm_execpath;
let buildFailed = false;

function runNpm(args) {
  if (npmCli) run(process.execPath, [npmCli, ...args]);
  else run(npmCommand, args);
}

function run(command, args) {
  if (buildFailed) {
    // Skip remaining commands if build already failed
    return;
  }
  const result = spawnSync(command, args, { stdio: 'inherit' });
  if (result.error) {
    // Handle ENOENT (command not found) or other spawn errors
    const error = new Error(`${command} ${args.join(' ')} failed: ${result.error.code || result.error.message}`);
    error.exitCode = 127; // Command not found
    throw error;
  }
  if (typeof result.status === 'number' && result.status !== 0) {
    const error = new Error(`${command} ${args.join(' ')} failed with exit code ${result.status}`);
    error.exitCode = result.status;
    throw error;
  }
  if (result.signal) {
    const error = new Error(`${command} ${args.join(' ')} exited with signal ${result.signal}`);
    error.exitCode = 1;
    throw error;
  }
}

try {
  run(process.execPath, [path.join('node_modules', 'typescript', 'bin', 'tsc'), '--noEmit']);
  runNpm(['run', 'launcher:prepare']);
  run(process.execPath, [path.join('node_modules', 'vite', 'bin', 'vite.js'), 'build']);
} catch (error) {
  buildFailed = true;
  console.error(error.message);
  process.exitCode = Number.isInteger(error.exitCode) ? error.exitCode : 1;
} finally {
  if (!buildFailed) {
    try {
      runNpm(['run', 'launcher:clean']);
    } catch (cleanupError) {
      // Cleanup failure after successful build - log but don't fail the build
      console.error(cleanupError.message);
    }
  } else {
    // Build failed - still attempt cleanup but don't fail on cleanup errors
    try {
      runNpm(['run', 'launcher:clean']);
    } catch {
      // Ignore cleanup errors on failed build
    }
  }
}
