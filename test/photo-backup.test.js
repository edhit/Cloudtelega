import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';

import { sha256File } from '../src/hash.js';

async function eventually(check) {
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    const result = await check();
    if (result) return result;
    await delay(20);
  }
  assert.fail('Expected application state did not arrive');
}

async function startApp(root, dbName, botUrl, paths = '') {
  const entry = fileURLToPath(new URL('../src/index.js', import.meta.url));
  const child = spawn(process.execPath, [entry, 'setup', '--no-open', '--port=18871'], {
    cwd: root,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      DB_PATH: path.join(root, dbName),
      TMP_DIR: root,
      SCAN_PATHS: paths,
      SEND_DELAY_MS: '800',
      TOPIC_MODE: 'none',
      TELEGRAM_CHAT_ID: '-1001234567890',
      TELEGRAM_BOT_TOKEN: '123:test-token',
      TELEGRAM_BOT_API_ROOT: botUrl,
      TELEGRAM_ADMIN_IDS: '',
      BOT_POLL_ENABLED: 'false',
      CLOUDTELEGA_PROFILE: 'default',
      TELEGRAM_API_ID: '',
      TELEGRAM_API_HASH: '',
      TELEGRAM_SESSION: '',
    },
  });
  let log = '';
  child.stdout.on('data', (chunk) => { log += chunk; });
  child.stderr.on('data', (chunk) => { log += chunk; });
  const close = async () => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    const exited = once(child, 'exit');
    child.kill();
    await exited;
  };

  try {
    const address = await eventually(() => {
      if (child.exitCode !== null) throw new Error(log);
      return log.match(/http:\/\/127\.0\.0\.1:\d+\/\?token=[a-f0-9]+/)?.[0];
    });
    const page = await fetch(address);
    assert.match(await page.text(), /Восстановить файлы/);
    const cookie = page.headers.get('set-cookie').split(';')[0];
    return {
      close,
      async request(endpoint, body, status = 200) {
        const response = await fetch(new URL(endpoint, address), {
          method: body === undefined ? 'GET' : 'POST',
          headers: { cookie, 'content-type': 'application/json' },
          body: JSON.stringify(body),
        });
        const result = await response.json();
        assert.equal(response.status, status, JSON.stringify(result));
        return result;
      },
    };
  } catch (err) {
    await close();
    throw err;
  }
}

test('interrupted backup resumes and a fresh database restores verified originals', async (t) => {
  const root = await fs.mkdtemp(path.join(tmpdir(), 'cloudtelega-test-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const source = path.join(root, 'source');
  const destination = path.join(root, 'restored');
  await fs.mkdir(source);
  await fs.mkdir(destination);

  // The document transport must preserve each byte, including both Live Photo companions.
  const filenames = ['IMG_20240102_120000.jpg', 'IMG_20240102_120000.mov'];
  for (const filename of filenames) await fs.writeFile(path.join(source, filename), Buffer.from(filename));

  const files = new Map();
  let pinned;
  let mediaUploads = 0;
  let corrupt;
  const bot = http.createServer(async (req, res) => {
    const method = req.url.split('/').at(-1);
    const reply = (result) => res.end(JSON.stringify({ ok: true, result }));
    if (req.url.startsWith('/file/')) {
      return res.end(method === corrupt ? Buffer.from('different bytes') : files.get(method).bytes);
    }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    if (method === 'sendDocument') {
      const multipart = new Response(Buffer.concat(chunks), { headers: { 'content-type': req.headers['content-type'] } });
      const form = await multipart.formData();
      const upload = form.get('document');
      const id = String(files.size + 1);
      const document = { file_id: id, file_name: upload.name };
      const bytes = Buffer.from(await upload.arrayBuffer());
      files.set(id, { document, bytes });
      if (upload.name !== 'cloudtelega-photos.json') mediaUploads += 1;
      return reply({ message_id: Number(id), document });
    }
    const body = JSON.parse(Buffer.concat(chunks).toString() || '{}');
    if (method === 'getChat') return reply({ id: -1001234567890, title: 'Тестовый фотоархив', type: 'supergroup', pinned_message: pinned });
    if (method === 'pinChatMessage') {
      pinned = { message_id: body.message_id, document: files.get(String(body.message_id)).document };
      return reply(true);
    }
    if (method === 'getFile') return reply({ file_path: body.file_id });
    res.writeHead(400).end(JSON.stringify({ ok: false, description: `Unexpected request: ${method}` }));
  });
  bot.listen(0, '127.0.0.1');
  await once(bot, 'listening');
  t.after(() => { bot.closeAllConnections(); return new Promise(resolve => bot.close(resolve)); });
  const botUrl = `http://127.0.0.1:${bot.address().port}`;

  const app = await startApp(root, 'original.db', botUrl, source);
  t.after(app.close);
  const job = (instance, name) => eventually(async () => {
    const status = await instance.request('/api/job');
    return status.finished === name ? status : null;
  });

  await app.request('/api/send', { originals: true }, 400);
  await app.request('/api/scan', { originals: true });
  const preview = await job(app, 'scan');
  assert.equal(preview.summary.count, 2);
  assert.deepEqual(preview.summary.sample, filenames);
  await app.request('/api/send', { originals: true, preview: preview.preview });
  await eventually(async () => (await app.request('/api/job')).send.sent === 1);
  assert.equal((await app.request('/api/stop', {})).stopped, true);
  const stopped = (await job(app, 'send')).result;
  assert.equal(stopped.stopped, true);
  assert.equal(stopped.sent, 1);
  assert.equal(stopped.processed, 1);

  await app.request('/api/send', { originals: true, preview: preview.preview });
  const resumed = (await job(app, 'send')).result;
  assert.equal(resumed.sent, 1);
  assert.equal(resumed.duplicates, 1);
  assert.equal(resumed.failed, 0);
  assert.equal(mediaUploads, 2);

  const indexed = await app.request('/api/sync/publish', { storage: 'photos' });
  assert.equal(indexed.pinned, true);
  assert.equal(indexed.rows, 2);
  await app.close();

  const fresh = await startApp(root, 'fresh.db', botUrl);
  t.after(fresh.close);
  assert.equal((await fresh.request('/api/archive')).restoreCount, 0);
  assert.equal((await fresh.request('/api/sync/pull', { storage: 'photos' })).added, 2);

  corrupt = '1';
  await fresh.request('/api/archive/restore', { destination });
  const partial = (await job(fresh, 'restore')).result;
  assert.equal(partial.restored, 1);
  assert.equal(partial.failed, 1);
  assert.equal((await fs.readdir(destination)).length, 1);

  corrupt = null;
  await fresh.request('/api/archive/restore', { destination });
  const restored = (await job(fresh, 'restore')).result;
  assert.equal(restored.restored, 1);
  assert.equal(restored.existing, 1);
  assert.equal(restored.failed, 0);
  assert.deepEqual((await fs.readdir(destination)).sort(), filenames);
  for (const filename of filenames) {
    assert.equal(await sha256File(path.join(destination, filename)), await sha256File(path.join(source, filename)));
  }

  const conflictingPath = path.join(destination, filenames[0]);
  await fs.writeFile(conflictingPath, 'existing local file');
  await fresh.request('/api/archive/restore', { destination });
  const collision = (await job(fresh, 'restore')).result;
  assert.equal(collision.restored, 1);
  assert.equal(collision.existing, 1);
  assert.equal(await fs.readFile(conflictingPath, 'utf8'), 'existing local file');
  const renamed = path.join(destination, 'IMG_20240102_120000 (2).jpg');
  assert.equal(await sha256File(renamed), await sha256File(path.join(source, filenames[0])));
});
