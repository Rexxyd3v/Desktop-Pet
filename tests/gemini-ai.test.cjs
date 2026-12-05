const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtemp, rmdir, unlink } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { interpret, saveGeneratedFile } = require('../dist/assistant');
const { chatCloud, geminiDefaultModel } = require('../dist/cloud-ai');

const pet = { name: 'Anino', food: 80, energy: 80, bond: 10, asleep: false };
const config = { model: geminiDefaultModel, key: 'fixture-key' };
const ask = (text, cloud = config, onRun, previous = []) => interpret(
  [...previous, { role: 'user', content: text }], pet, 'Downloads', undefined, undefined, { cloud: cloud ?? undefined, onRun },
);

test('Gemini receives conversation history for English and Taglish follow-ups', async t => {
  const answer = 'Detailed explanation. '.repeat(20);
  const fetch = t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ choices: [{ message: { content: 'Short explanation.' } }] }));
  const history = [{ role: 'user', content: 'Explain recursion' }, { role: 'assistant', content: answer }];
  for (const prompt of ['Make it shorter', 'Paikliin mo yan', 'Give another example of that']) {
    await ask(prompt, config, undefined, history);
    const [url, options] = fetch.mock.calls.at(-1).arguments;
    assert.equal(url, 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions');
    const messages = JSON.parse(options.body).messages;
    assert.equal(messages.find(m => m.role === 'assistant').content, answer);
    assert.match(messages[0].content, /Filipino, and Taglish/);
  }
  assert.equal(fetch.mock.callCount(), 3);
});

test('missing Gemini API key prompts to configure Settings while local commands still work', async t => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => assert.fail('No network call expected without a key.'));
  const reply = await ask('Explain arrays', null);
  assert.equal(reply.type, 'reply');
  assert.match(reply.message, /Gemini API key/);
  assert.equal((await ask('Open Spotify', null)).type, 'launch');
  assert.equal(fetch.mock.callCount(), 0);
});

test('multiple Gemini tool proposals cannot execute', async t => {
  const calls = [1, 2].map(n => ({ function: { name: 'create_file', arguments: { name: 'notes.txt', content: String(n) } } }));
  const runs = [];
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({ choices: [{ message: { tool_calls: calls } }] }));
  const result = await ask('Create notes.txt with study notes', config, run => runs.push(run));
  assert.equal(result.type, 'reply');
  assert.match(result.message, /multiple actions/);
  assert.deepEqual(runs, [{ engine: 'gemini' }]);
});

test('truncated Gemini file generation never produces a save intent', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ choices: [{
    finish_reason: 'length',
    message: { tool_calls: [{ function: { name: 'create_file', arguments: { name: 'notes.txt', content: 'Partial' } } }] },
  }] }));
  const result = await ask('Create notes.txt with study notes');
  assert.equal(result.type, 'reply');
  assert.match(result.message, /Gemini could not answer/);
});

test('chatCloud sends Bearer auth header without credentials in body and parses tool calls', async t => {
  const args = { name: 'test.txt', content: 'Hello' };
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({
    choices: [{ message: { tool_calls: [{ function: { name: 'create_file', arguments: JSON.stringify(args) } }] } }],
  }));
  const response = await chatCloud(config, 'system', 'prompt');
  assert.deepEqual(response.tool_calls[0].function, { name: 'create_file', arguments: args });
  const [url, options] = fetch.mock.calls[0].arguments;
  assert.equal(new URL(url).hostname, 'generativelanguage.googleapis.com');
  assert.equal(options.headers.Authorization, 'Bearer fixture-key');
  assert.doesNotMatch(options.body, /fixture-key/);
});

test('an Excel request creates a workbook with typed data from validated Gemini tool output', async t => {
  const rows = [['Item', 'Cost'], ['Coffee', 4]];
  t.mock.method(globalThis, 'fetch', async () => Response.json({ choices: [{ message: { tool_calls: [{ function: {
    name: 'create_file', arguments: JSON.stringify({ name: 'wrong.csv', content: JSON.stringify(rows) }),
  } }] } }] }));
  const intent = await ask('Create expenses.xlsx with an item and cost table');
  assert.equal(intent.type, 'create-file');
  const folder = await mkdtemp(join(tmpdir(), 'pet-pocket-gemini-'));
  const target = join(folder, 'expenses.xlsx');
  t.after(async () => { await unlink(target).catch(() => {}); await rmdir(folder); });
  await saveGeneratedFile(folder, intent.file);
  const { readSheet } = await import('read-excel-file/node');
  assert.deepEqual(await readSheet(target, 'Sheet1'), rows);
});
