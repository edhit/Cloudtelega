/**
 * Общая база для совместной работы.
 *
 * Список файлов живёт в SQLite на компьютере, и у каждого участника он свой.
 * Чтобы все видели одно и то же, база выкладывается в тот же чат, где лежат
 * сами файлы: кто открыл чат — тот и забрал свежий список.
 *
 * Слияние идёт по отпечатку файла (sha256 или tg:file_unique_id), и правило
 * одно: **чужие записи только добавляются, свои не затираются**. Так у слияния
 * нет проигравших — две базы, где каждый заливал своё, сходятся в одну.
 * Расплата за простоту честная: правку одной и той же записи с двух сторон
 * оно не разрешает, выигрывает тот, чью базу прочитали последней.
 *
 * Выкладываем ТОЛЬКО записи хранилища, чей это чат, и без путей на компьютере:
 * в чат диска пускают посторонних, и знать, что у вас лежит в /home/маша/фото,
 * им незачем.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from './config.js';
import { log, humanSize } from './logger.js';
import { describeError } from './errors.js';
import { exportRows, getMeta, importRows, setMeta } from './db.js';
import {
  botConfigured, deleteMessage, downloadBotFile, getChat, pinChatMessage, sendFileViaBot,
} from './telegram/botApi.js';
import { downloadMessageFile, mtprotoConfigured } from './telegram/mtproto.js';

// Формат снимка. Меняется — старые снимки перестают читаться, поэтому
// номер проверяется на входе, а не угадывается
const FORMAT = 1;

// Имя файла и метка в подписи: по ним список узнают в чате — и мы,
// и человек, который туда заглянет
const SNAPSHOT_FILE = (bucket) => `cloudtelega-${bucket}.json`;
const SNAPSHOT_MARK = 'Список файлов';

const BUCKETS = {
  drive: { bucket: 'drive', title: 'Диск', chat: () => config.driveChatId || config.chatId },
  photos: { bucket: 'photos', title: 'Фотоархив', chat: () => config.chatId },
};

const publicationKey = (target, time = false) =>
  `sync_published_${time ? 'at_' : ''}${target.bucket}${target.bucket === 'photos' ? ':' + target.chat() : ''}`;

export function markPhotoCatalogPending() {
  if (config.chatId) setMeta(`photos_pending:${config.chatId}`, '1');
}

export function photoCatalogPending() {
  return Boolean(config.chatId && getMeta(`photos_pending:${config.chatId}`) === '1');
}

export function syncTargets() {
  return Object.entries(BUCKETS)
    .filter(([, t]) => t.chat())
    .map(([id, t]) => ({ id, title: t.title, chatId: String(t.chat()) }));
}

function targetOf(id) {
  const target = BUCKETS[id];
  if (!target) throw new Error(`Неизвестное хранилище: ${id}`);
  if (!target.chat()) throw new Error(`У «${target.title}» ещё не выбран чат`);
  return target;
}

/**
 * Снимок списка файлов одного хранилища. Путей на компьютере в нём нет:
 * их видел бы каждый, кого вы пустили в чат.
 */
export function buildSnapshot(id) {
  const target = targetOf(id);
  const rows = exportRows(target.bucket, id === 'photos' ? target.chat() : null).map((row) => ({
    ...row,
    // abs_path и rel_path — это устройство чужого компьютера, не данные о файле
    abs_path: null,
    rel_path: row.name,
  }));

  return {
    format: FORMAT,
    bucket: target.bucket,
    chatId: String(target.chat()),
    madeAt: Date.now(),
    by: config.profile,
    rows,
  };
}

/** Кладёт снимок в файл — его и отправляем в чат. */
export async function writeSnapshot(id, dir = config.tmpDir || '.') {
  const snapshot = buildSnapshot(id);
  const file = path.join(dir, `cloudtelega-${snapshot.bucket}.json`);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(file, JSON.stringify(snapshot));
  return { file, rows: snapshot.rows.length, bucket: snapshot.bucket };
}

/**
 * Выкладывает список в чат хранилища. Возвращает номер сообщения —
 * по нему список потом и забирают.
 */
export async function publishSnapshot(id, { previousMessageId } = {}) {
  const target = targetOf(id);
  if (!botConfigured()) throw new Error('Не настроен бот — отправлять список некому');

  const chatId = target.chat();
  const key = publicationKey(target);
  const timeKey = publicationKey(target, true);
  const previous = previousMessageId ?? (Number(getMeta(key) ?? 0) || null);
  await fs.mkdir(config.tmpDir, { recursive: true });
  const dir = await fs.mkdtemp(path.join(config.tmpDir, 'cloudtelega-publish-'));

  try {
    const { file, rows } = await writeSnapshot(id, dir);
    if (id === 'photos' && !rows) throw new Error('В этом чате пока нет файлов в фотоархиве');
    const stat = await fs.stat(file);
    const result = await sendFileViaBot({
      filePath: file,
      fileName: SNAPSHOT_FILE(target.bucket),
      size: stat.size,
      mime: 'application/json',
      kind: 'document',
      asDocument: true,
      caption: `${SNAPSHOT_MARK} «${target.title}»: ${rows} ${rows === 1 ? 'запись' : 'записей'}\n`
        + `Обновлён ${new Date().toLocaleString('ru-RU')}. Программа читает его сама — удалять не нужно.`,
      chatId,
    });

    // Закрепляем: по закреплённому сообщению список находится на любом
    // компьютере, даже там, где базы ещё нет вовсе
    const pinned = await pinChatMessage(chatId, result.messageId).then(() => true).catch((err) => {
      log.warn(`Список не закрепился: ${describeError(err, { kind: 'bot' })}. `
        + 'На новом компьютере его придётся найти в чате руками');
      return false;
    });

    // Прежний убираем — иначе чат зарастает копиями одного и того же списка.
    // Сначала новый, потом удаление старого: упадёт отправка — старый цел
    if (pinned && previous && previous !== result.messageId) {
      await deleteMessage(chatId, previous).catch((err) => {
        log.info(`Прежний список удалить не вышло: ${describeError(err, { kind: 'bot' })}`);
      });
    }

    setMeta(key, String(result.messageId));
    setMeta(timeKey, String(Date.now()));
    if (id === 'photos' && pinned) setMeta(`photos_pending:${chatId}`, '0');
    log.ok(`Список «${target.title}» обновлён в чате: ${rows} ${rows === 1 ? 'запись' : 'записей'} (${humanSize(stat.size)})`);
    return { messageId: result.messageId, rows, title: target.title, pinned };
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

/**
 * Ищет список в чате, ничего не зная заранее. Нужно на новом компьютере:
 * базы там ещё нет, номера сообщения — тоже. Смотрим закреплённое: список
 * закрепляется при каждой выкладке именно ради этого.
 */
export async function findSnapshotInChat(id) {
  const target = targetOf(id);
  if (!botConfigured()) return null;

  try {
    const chat = await getChat(target.chat());
    const pinned = chat.pinned_message;
    const name = pinned?.document?.file_name ?? '';
    if (name === SNAPSHOT_FILE(target.bucket)) return pinned.message_id;

    // Закрепить могли не дать — тогда пробуем то, что помним
    return Number(getMeta(publicationKey(target)) ?? 0) || null;
  } catch {
    return null;
  }
}

/**
 * Подтягивает всё, что лежит в чатах, в пустую базу. Это и есть «поставил
 * программу на новый компьютер — и всё на месте»: файлы никуда не девались,
 * они в Telegram, а список к ним лежит там же закреплённым сообщением.
 */
export async function restoreFromChats() {
  const done = [];
  for (const target of syncTargets()) {
    try {
      const r = await pullSnapshot(target.id);
      done.push({ ...target, added: r.added, total: r.total });
    } catch (err) {
      done.push({ ...target, problem: describeError(err) });
    }
  }
  return done;
}

export async function readPhotoCatalogForUpload(knownCatalog) {
  if (!botConfigured()) throw new Error('Подключите бота Telegram для медиатеки');
  if (!config.chatId) throw new Error('Выберите приватный чат для медиатеки');

  const chat = await getChat(config.chatId, { retries: 0, retryFlood: false, signal: AbortSignal.timeout(10_000) });
  if (!['group', 'supergroup', 'channel'].includes(chat.type)
      || chat.username || chat.active_usernames?.length) {
    throw new Error('Выберите приватную группу или канал Telegram без публичного имени');
  }

  const pinned = chat.pinned_message;
  if (pinned?.document?.file_name !== SNAPSHOT_FILE('photos')) {
    return { messageId: null, total: 0 };
  }
  if (knownCatalog?.messageId === pinned.message_id) return knownCatalog;
  const { total } = await pullSnapshot('photos', undefined, { pinnedMessage: pinned });
  return { messageId: pinned.message_id, total };
}

/** Что известно про выложенный список — для панели. */
export function syncState(id) {
  const target = BUCKETS[id];
  if (!target) return null;
  const at = Number(getMeta(publicationKey(target, true)) ?? 0);
  return {
    id,
    title: target.title,
    chatId: target.chat() ? String(target.chat()) : null,
    messageId: Number(getMeta(publicationKey(target)) ?? 0) || null,
    publishedAt: at || null,
  };
}

/**
 * Забирает список из чата и подмешивает к своему. Сообщение со списком
 * скачиваем через бота по закреплённому вложению или через аккаунт по номеру сообщения.
 *
 * @param {string} id хранилище
 * @param {number} messageId сообщение со списком; по умолчанию — последнее своё
 */
export async function pullSnapshot(id, messageId, { pinnedMessage } = {}) {
  const target = targetOf(id);
  // Номер могли передать, могли помнить, а на новом компьютере не будет
  // ни того, ни другого — тогда спрашиваем у чата, что в нём закреплено
  const pinned = pinnedMessage ?? (
    !messageId && botConfigured() ? (await getChat(target.chat()).catch(() => null))?.pinned_message : null
  );
  const document = pinned?.document?.file_name === SNAPSHOT_FILE(target.bucket) ? pinned.document : null;
  const msgId = Number(messageId)
    || (document ? pinned.message_id : null)
    || Number(getMeta(publicationKey(target)) ?? 0);
  if (!msgId) {
    throw new Error('Список файлов не найден в закреплённом сообщении. '
      + 'Укажите номер сообщения со списком или сохраните список на прежнем компьютере');
  }

  const tempRoot = config.tmpDir || '.';
  await fs.mkdir(tempRoot, { recursive: true });
  const dir = await fs.mkdtemp(path.join(tempRoot, 'cloudtelega-index-'));
  const dest = path.join(dir, 'index.json');
  try {
    if (document?.file_id) {
      try {
        await downloadBotFile(document.file_id, dest);
      } catch (err) {
        if (!mtprotoConfigured()) throw err;
        await downloadMessageFile({ chatId: target.chat(), messageId: msgId, destPath: dest });
      }
    } else {
      if (!mtprotoConfigured()) throw new Error('Для загрузки списка по номеру сообщения войдите в Telegram');
      await downloadMessageFile({ chatId: target.chat(), messageId: msgId, destPath: dest });
    }
    const raw = JSON.parse(await fs.readFile(dest, 'utf8'));
    return applySnapshot(id, raw);
  } catch (err) {
    throw new Error(`Не вышло забрать список: ${describeError(err)}`);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

/**
 * Подмешивает чужой снимок к своей базе. Ничего не удаляет и не переписывает:
 * добавляются только записи, которых у нас нет.
 */
export function applySnapshot(id, snapshot) {
  const target = targetOf(id);

  if (Number(snapshot?.format) !== FORMAT) {
    throw new Error(`Этот список сделан другой версией программы (формат ${snapshot?.format ?? '?'}), прочитать его не могу`);
  }
  if (snapshot.bucket !== target.bucket) {
    throw new Error(`Это список «${snapshot.bucket}», а не «${target.bucket}» — не тот чат`);
  }
  if (String(snapshot.chatId) !== String(target.chat())) {
    throw new Error('Список снят с другого чата — подмешивать его к этому нельзя');
  }

  const rows = snapshot.rows ?? [];
  if (!Array.isArray(rows)) throw new Error('Неверный формат списка файлов');
  const matching = id === 'photos' ? rows.filter((row) => String(row?.chat_id) === String(target.chat())) : rows;
  const added = importRows(matching, target.bucket);
  setMeta(`sync_pulled_at_${target.bucket}`, String(Date.now()));
  log.ok(`Список «${target.title}» подмешан: новых записей ${added}, своих не тронуто`);
  return { added, total: matching.length, title: target.title };
}
