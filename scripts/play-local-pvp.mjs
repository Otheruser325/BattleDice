import { execFileSync, spawn } from 'node:child_process';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function findFreePort(start) {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', () => {
      if (start >= 65535) reject(new Error('No free port found.'));
      else resolve(findFreePort(start + 1));
    });
    probe.once('listening', () => probe.close(() => resolve(start)));
    probe.listen(start, '127.0.0.1');
  });
}

function start(child, label) {
  child.stdout?.on('data', (chunk) => process.stdout.write(`[${label}] ${chunk}`));
  child.stderr?.on('data', (chunk) => process.stderr.write(`[${label}] ${chunk}`));
  return child;
}

console.log('Building the authoritative server...');
execFileSync(process.execPath, [
  path.join(root, 'server', 'node_modules', 'typescript', 'bin', 'tsc'),
  '-p',
  path.join(root, 'server', 'tsconfig.json')
], { cwd: root, stdio: 'inherit' });

const API_PORT = await findFreePort(8080);
const CLIENT_PORT = await findFreePort(5173);
const API_ORIGIN = `http://127.0.0.1:${API_PORT}`;
const CLIENT_ORIGIN = `http://127.0.0.1:${CLIENT_PORT}`;

const api = start(spawn(process.execPath, [path.join(root, 'server', 'dist', 'index.js')], {
  cwd: root,
  env: {
    ...process.env,
    NODE_ENV: 'development',
    HOST: '127.0.0.1',
    PORT: String(API_PORT),
    ALLOWED_ORIGINS: `${CLIENT_ORIGIN},http://localhost:${CLIENT_PORT}`,
    LOCAL_OPPONENT: '1'
  },
  stdio: ['ignore', 'pipe', 'pipe']
}), 'api');

const client = start(spawn(process.execPath, [path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'), '--host', '127.0.0.1', '--port', String(CLIENT_PORT), '--strictPort'], {
  cwd: root,
  env: {
    ...process.env,
    VITE_RIVALIS_WS_URL: `ws://127.0.0.1:${API_PORT}/ws`,
    VITE_RIVALIS_TICKET_ENDPOINT: `${API_ORIGIN}/api/rivalis-ticket`,
    VITE_RIVALIS_IDENTITY_ENDPOINT: `${API_ORIGIN}/api/multiplayer/identity`,
    VITE_RIVALIS_RECONNECT_MAX: '4'
  },
  stdio: ['ignore', 'pipe', 'pipe']
}), 'client');

console.log(`\nLocal PvP is starting on port ${CLIENT_PORT} (API ${API_PORT}).`);
console.log(`Open ${CLIENT_ORIGIN}, enter the Arena, and pick MATCHMAKING.`);
console.log('The server owns the board, pips, combat, deadlines, and every opponent move.\n');

let stopping = false;
function stop(exitCode) {
  if (stopping) return;
  stopping = true;
  for (const child of [api, client]) {
    if (!child.killed) child.kill();
  }
  process.exitCode = exitCode;
}

for (const [name, child] of [['api', api], ['client', client]]) {
  child.on('exit', (code, signal) => {
    if (stopping) return;
    if (code !== 0 || signal) console.error(`\n[${name}] stopped unexpectedly (${signal ?? code}).`);
    stop(code ?? 1);
  });
}

process.on('SIGINT', () => stop(0));
process.on('SIGTERM', () => stop(0));
