const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { EventEmitter } = require('node:events');
const path = require('node:path');
const vm = require('node:vm');

const script = readFileSync(path.join(__dirname, '../setup/start.cjs'), 'utf8');

async function startup({ installed = false } = {}) {
  const root = path.resolve(__dirname, '..');
  const commands = [];
  const notices = [];
  const process = {
    platform: 'win32', argv: ['node', 'start.cjs'], execPath: 'node',
    env: { npm_execpath: 'npm-cli.js' },
  };
  const { createHash } = require('node:crypto');
  const digest = createHash('sha256').update(Buffer.from('test lockfile')).digest('hex');
  const fs = {
    existsSync: () => installed,
    readFileSync: (file, encoding) => encoding === 'utf8' ? (file.endsWith('.pet-pocket-lock') ? digest : 'electron.exe') : Buffer.from('test lockfile'),
    writeFileSync: () => {},
  };
  const spawn = (command, args) => {
    commands.push([path.basename(command), Array.from(args)]);
    const child = new EventEmitter();
    queueMicrotask(() => child.emit('close', 0));
    return child;
  };
  await vm.runInNewContext(script, {
    __dirname: path.join(root, 'setup'), process,
    console: { log: message => notices.push(message), error: message => notices.push(message) },
    require: name => ({
      'node:child_process': { spawn }, 'node:fs': fs, electron: 'electron.exe',
    })[name] ?? require(name),
  });
  assert.equal(process.exitCode, undefined, notices.join('\n'));
  return commands;
}

test('first start installs dependencies, builds, and launches Electron without Ollama', async () => {
  const commands = await startup();
  assert.deepEqual(commands, [
    ['node', ['npm-cli.js', 'ci']],
    ['node', ['npm-cli.js', 'run', 'build']],
    ['electron.exe', ['.']],
  ]);
});

test('startup skips npm ci when dependencies are already installed', async () => {
  const commands = await startup({ installed: true });
  assert.deepEqual(commands, [
    ['node', ['npm-cli.js', 'run', 'build']],
    ['electron.exe', ['.']],
  ]);
});
