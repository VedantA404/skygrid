// SKYGRID one-command dev launcher.
// Starts the backend API (port 3001) and the frontend (port 3000)
// in a single terminal. Press Ctrl+C once to stop both.
//
// Usage (from the project root):  npm run dev
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Tee all output to logs/dev-all.log so startup failures can be diagnosed
// after the terminal is closed.
const logDir = path.join(root, 'logs');
fs.mkdirSync(logDir, { recursive: true });
const logStream = fs.createWriteStream(path.join(logDir, 'dev-all.log'), {
  flags: 'w',
});
function logLine(text) {
  process.stdout.write(text);
  logStream.write(text);
}
function logError(text) {
  process.stderr.write(text);
  logStream.write(text);
}
const isWindows = process.platform === 'win32';
const npmCmd = isWindows ? 'npm.cmd' : 'npm';

const services = [
  { name: 'server', cwd: path.join(root, 'server'), args: ['run', 'dev'] },
  { name: 'web', cwd: root, args: ['run', 'dev:web'] },
];

const children = [];
let shuttingDown = false;

function prefixLines(name, stream, write) {
  let buffer = '';
  stream.setEncoding('utf8');
  stream.on('data', (chunk) => {
    buffer += chunk;
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      write(`[${name}] ${line}\n`);
    }
  });
  stream.on('end', () => {
    if (buffer) write(`[${name}] ${buffer}\n`);
  });
}

function stopAll(signal = 'SIGTERM') {
  if (shuttingDown) return;
  shuttingDown = true;
  logLine('\n[skygrid] Stopping frontend and backend...\n');
  for (const child of children) {
    if (child.exitCode === null && !child.killed) {
      if (isWindows && child.pid) {
        // Kill the whole process tree so next/tsx children do not linger
        // and hold ports 3000/3001 after Ctrl+C.
        spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
          stdio: 'ignore',
          shell: true,
        });
      } else {
        child.kill(signal);
      }
    }
  }
  // Give children a moment to exit, then make sure we do not hang forever.
  setTimeout(() => process.exit(0), 3000).unref();
}

logLine('[skygrid] Starting SKYGRID (one command, both services)\n');
logLine('[skygrid]   Frontend: http://localhost:3000\n');
logLine('[skygrid]   Backend:  http://localhost:3001\n');
logLine('[skygrid] Press Ctrl+C to stop both.\n\n');

for (const service of services) {
  const child = spawn(npmCmd, service.args, {
    cwd: service.cwd,
    shell: isWindows,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: process.env,
  });
  children.push(child);
  prefixLines(service.name, child.stdout, logLine);
  prefixLines(service.name, child.stderr, logError);

  child.on('error', (err) => {
    logError(`[${service.name}] Failed to start: ${err.stack ?? err.message}\n`);
    stopAll();
    process.exitCode = 1;
  });

  child.on('exit', (code, signal) => {
    if (!shuttingDown) {
      logError(
        `[${service.name}] exited (${signal ?? `code ${code}`}). Stopping the other service too — check the logs above, fix the error, then run: npm run dev\n`,
      );
      process.exitCode = code && code !== 0 ? code : 1;
      stopAll();
    }
  });
}

process.on('SIGINT', () => stopAll('SIGINT'));
process.on('SIGTERM', () => stopAll('SIGTERM'));
