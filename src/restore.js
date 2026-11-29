import { constants } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

import { config } from './config.js';
import { exportRows } from './db.js';
import { describeError } from './errors.js';
import { sha256File } from './hash.js';
import { botConfigured, downloadBotFile } from './telegram/botApi.js';
import { downloadMessageFile, mtprotoConfigured } from './telegram/mtproto.js';

async function placeVerifiedFile(temporary, dir, row) {
  const name = String(row.name).split(/[\\/]/).at(-1).replace(/[<>:"|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/, '');
  const fallback = row.sha256;
  const { name: stem, ext } = path.parse(name || fallback);
  for (let attempt = 0; ; attempt += 1) {
    const filename = attempt === 0 ? stem + ext : `${stem} (${attempt + 1})${ext}`;
    const destination = path.join(dir, filename);
    try {
      try {
        await fs.link(temporary, destination);
      } catch (err) {
        if (!['ENOSYS', 'ENOTSUP', 'EOPNOTSUPP', 'EPERM'].includes(err.code)) throw err;
        await fs.copyFile(temporary, destination, constants.COPYFILE_EXCL);
      }
      return 'restored';
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
      const stat = await fs.lstat(destination).catch(() => null);
      if (stat?.isFile() && await sha256File(destination).catch(() => null) === row.sha256) return 'existing';
    }
  }
}

async function downloadOriginal(row, destination) {
  if (!/^[a-f0-9]{64}$/.test(row.sha256)) throw new Error('В списке архива нет SHA-256 оригинала');
  const fitsBot = config.botApiRoot !== 'https://api.telegram.org' || row.size <= 20 * 1024 * 1024;
  if (fitsBot && botConfigured() && row.file_id && (row.backup_original === 1 || row.file_type === 'document')) {
    try {
      await downloadBotFile(row.file_id, destination);
      return;
    } catch (err) {
      if (!mtprotoConfigured()) throw err;
      await fs.rm(destination, { force: true });
    }
  }
  if (!mtprotoConfigured()) {
    throw new Error('Для этого вложения нужен вход в аккаунт Telegram');
  }
  if (!row.message_id) throw new Error('В списке архива нет номера сообщения');
  await downloadMessageFile({ chatId: row.chat_id, messageId: row.message_id, destPath: destination });
}

export async function downloadVerifiedPhoto(row, destination) {
  await downloadOriginal(row, destination);
  if (await sha256File(destination) !== row.sha256) {
    throw new Error('Содержимое отличается от оригинала. Возможно, в Telegram сохранилась сжатая версия');
  }
}

export async function restorePhotos(destination, onFile) {
  if (typeof destination !== 'string' || !path.isAbsolute(destination)) {
    throw new Error('Выберите папку для восстановления');
  }
  if (!config.chatId) throw new Error('Выберите чат с фотоархивом');
  const rows = exportRows('photos', config.chatId);
  if (!rows.length) throw new Error('Список архива пуст. Загрузите его из Telegram или сначала создайте копию');

  const dir = await fs.realpath(destination);
  const temporaryDir = await fs.mkdtemp(path.join(dir, '.cloudtelega-'));
  const temporary = path.join(temporaryDir, 'file');
  const result = { total: rows.length, restored: 0, existing: 0, failed: 0, destination: dir };
  try {
    for (const row of rows) {
      try {
        await downloadVerifiedPhoto(row, temporary);
        result[await placeVerifiedFile(temporary, dir, row)] += 1;
      } catch (err) {
        result.failed += 1;
        onFile?.(result, row.name, describeError(err));
        continue;
      } finally {
        await fs.rm(temporary, { force: true });
      }
      onFile?.(result, row.name);
    }
    return result;
  } finally {
    await fs.rm(temporaryDir, { recursive: true, force: true });
  }
}
