const { spawn } = require('node:child_process');
const { createHash } = require('node:crypto');
const { existsSync, readFileSync, writeFileSync } = require('node:fs');
const { join, resolve } = require('node:path');

const root = resolve(__dirname, '..');

function run(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { cwd: root, stdio: 'inherit', ...options });
    child.once('error', reject);
    child.once('close', (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(command + ' stopped with ' + (signal ?? 'exit code ' + code) + '.'));
    });
  });
}

function npm(...args) {
  if (!process.env.npm_execpath) throw new Error('Run this through npm start.');
  return run(process.execPath, [process.env.npm_execpath, ...args]);
}

async function installDependencies() {
  const lock = readFileSync(join(root, 'package-lock.json'));
  const digest = createHash('sha256').update(lock).digest('hex');
  const modules = join(root, 'node_modules');
  const stamp = join(modules, '.pet-pocket-lock');
  const electronPath = join(modules, 'electron', 'path.txt');
  const electronReady = existsSync(electronPath) &&
    existsSync(join(modules, 'electron', 'dist', readFileSync(electronPath, 'utf8').trim()));
  if (electronReady && existsSync(join(modules, 'typescript', 'bin', 'tsc')) &&
      existsSync(stamp) && readFileSync(stamp, 'utf8') === digest) return;
  console.log('Pet Pocket | Installing locked dependencies…');
  await npm('ci');
  writeFileSync(stamp, digest);
}

async function main() {
  if (process.platform !== 'win32') throw new Error('Pet Pocket requires Windows.');
  await installDependencies();
  await npm('run', 'build');
  await run(require('electron'), ['.']);
}

main().catch(error => {
  console.error('Pet Pocket | ' + error.message);
  process.exitCode = 1;
});
