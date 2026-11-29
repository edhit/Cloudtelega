import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';

import { botState, discoverBotUpdates, runBot, stopBot } from '../src/bot.js';
import { config } from '../src/config.js';
import { closeDb } from '../src/db.js';

async function waitForRetry() {
  for (let i = 0; i < 100 && !botState().retryAt; i += 1) await delay(10);
  assert.ok(botState().retryAt, 'bot scheduled a retry');
  return botState().retryAt - Date.now();
}

test('polling owns retries, honors retry_after and stops on conflicts', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cloudtelega-poll-'));
  Object.assign(config, {
    botToken: '123:test-token', adminIds: ['1'], dbPath: path.join(dir, 'poll.db'), tmpDir: dir,
  });
  t.after(async () => {
    stopBot();
    closeDb();
    await fs.rm(dir, { recursive: true, force: true });
  });

  let status = 429;
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url) => {
    calls.push(String(url).split('/').at(-1));
    return Response.json({
      ok: false, description: 'Mock Telegram error',
      ...(status === 429 ? { parameters: { retry_after: 45 } } : {}),
    }, { status });
  });

  const throttled = runBot({ greet: false });
  assert.ok(await waitForRetry() >= 44_000);
  await runBot({ greet: false });
  assert.deepEqual(await discoverBotUpdates(), []);
  assert.deepEqual(calls, ['getUpdates']);
  stopBot();
  await throttled;

  status = 500;
  const unavailable = runBot({ greet: false });
  assert.ok(await waitForRetry() >= 14_000);
  assert.deepEqual(calls, ['getUpdates', 'getUpdates']);
  stopBot();
  await unavailable;

  status = 409;
  await runBot({ greet: false });
  assert.equal(botState().running, false);
  assert.match(botState().error, /409/);
  assert.deepEqual(calls, ['getUpdates', 'getUpdates', 'getUpdates']);

  status = 429;
  await Promise.all([discoverBotUpdates(), discoverBotUpdates()]);
  await discoverBotUpdates();
  assert.equal(calls.length, 4);
});
