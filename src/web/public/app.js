'use strict';

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];

let state = null;
let paths = [];
let poller = null;

/* ── помощники ───────────────────────────────────────────────────────────── */

async function api(path, body) {
  // no-store и здесь: список дисков и телефонов должен спрашиваться заново
  // каждый раз, а не доставаться из кэша браузера
  const options = body
    ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), cache: 'no-store' }
    : { cache: 'no-store' };
  const res = await fetch(path, options);
  const data = await res.json().catch(() => ({ error: 'сервер ответил непонятно' }));
  if (!res.ok || data.error) throw new Error(data.error || `ошибка ${res.status}`);
  return data;
}

/* ── модальные окна вместо alert / prompt / confirm ──────────────────────── */

let modalResolve = null;

function closeModal(value) {
  $('#modal').hidden = true;
  $('#modalBody').innerHTML = '';
  const resolve = modalResolve;
  modalResolve = null;
  resolve?.(value);
}

/**
 * Значки для окон. Рисуем контуром — тем же языком, что и остальные значки
 * программы, чтобы окно не выбивалось эмодзи из общего вида.
 */
const MODAL_ICONS = {
  warning: { tint: '#ff9500', art: '<path d="M11 4.4 19.2 18H2.8L11 4.4Z"/><path d="M11 9.4v3.8"/><circle cx="11" cy="15.6" r="0.9" fill="currentColor" stroke="none"/>' },
  trash: { tint: '#ff3b30', art: '<path d="M4.6 6.4h12.8"/><path d="M8.6 6.4V4.8h4.8v1.6"/><path d="M6.2 6.4l.8 10.2a1.6 1.6 0 0 0 1.6 1.4h4.8a1.6 1.6 0 0 0 1.6-1.4l.8-10.2"/><path d="M9.4 9.6v5.2"/><path d="M12.6 9.6v5.2"/>' },
  unplug: { tint: '#ff9500', art: '<path d="M11 3.4v7.2"/><path d="M6.4 6.4a6.2 6.2 0 1 0 9.2 0"/>' },
  door: { tint: '#ff3b30', art: '<path d="M12.6 4.4H6.2a1.6 1.6 0 0 0-1.6 1.6v10a1.6 1.6 0 0 0 1.6 1.6h6.4"/><path d="M15.4 8.2 18.6 11l-3.2 2.8"/><path d="M18.2 11h-7.4"/>' },
  // «убрать лишние видео» — кадр с крестиком понятнее метлы
  videoX: { tint: '#5856d6', art: '<rect x="2.8" y="5.2" width="16.4" height="11.6" rx="2.6"/><path d="m8.6 9.2 4.8 4.8M13.4 9.2l-4.8 4.8"/>' },
  key: { tint: '#007aff', art: '<circle cx="8" cy="11" r="3.4"/><path d="M11.4 11h6.2"/><path d="M15.6 11v2.8"/><path d="M17.6 11v2"/>' },
};

/**
 * Одно окно на все случаи: подтверждение, ввод текста, ввод кода.
 * `icon` — имя из MODAL_ICONS.
 * @returns {Promise<any|null>} null — если отменили
 */
function openModal({ title, text = '', icon = null, okText = 'Готово', cancelText = 'Отмена', danger = false, build, collect }) {
  return new Promise((resolve) => {
    modalResolve = resolve;

    $('#modalTitle').textContent = title;
    $('#modalText').textContent = text;
    $('#modalText').hidden = !text;
    const art = icon ? MODAL_ICONS[icon] : null;
    $('#modalIcon').innerHTML = art ? `<svg viewBox="0 0 22 22" aria-hidden="true">${art.art}</svg>` : '';
    $('#modalIcon').style.setProperty('--tint', art?.tint ?? '#8e8e93');
    $('#modalIcon').hidden = !art;
    $('#modalOk').textContent = okText;
    $('#modalOk').className = `btn ${danger ? 'btn-danger' : 'btn-primary'}`;
    $('#modalOk').hidden = !okText;
    $('#modalCancel').textContent = cancelText;
    $('#modalCancel').hidden = !cancelText;

    const body = $('#modalBody');
    body.innerHTML = '';
    // Сначала снимаем блокировку, потом строим тело: build может её вернуть обратно
    $('#modalOk').disabled = false;
    const focusTarget = build?.(body, { setValid: (ok) => { $('#modalOk').disabled = !ok; } });

    $('#modalOk').onclick = () => {
      const value = collect ? collect(body) : true;
      if (value === undefined || value === null || value === false) return;
      closeModal(value);
    };
    $('#modalCancel').onclick = () => closeModal(null);

    $('#modal').hidden = false;
    // Кнопки «Готово» может не быть (список для выбора) — тогда фокус на «Закрыть»
    const fallback = okText ? $('#modalOk') : $('#modalCancel');
    setTimeout(() => (focusTarget ?? fallback).focus?.(), 60);
  });
}

$('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal') closeModal(null); });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('#modal').hidden) closeModal(null);
});

/** Подтверждение вместо confirm. */
const askConfirm = (opts) => openModal({ okText: 'Да', ...opts });

/** Ввод строки вместо prompt. */
/**
 * @param {{allowEmpty?:boolean}} opts allowEmpty — пустой ответ тоже ответ:
 *   так стирают заметку, не отменяя окно
 */
function askText({ title, text, placeholder = '', value = '', okText = 'Готово', allowEmpty = false }) {
  let input;
  return openModal({
    title,
    text,
    okText,
    build: (body) => {
      input = document.createElement('input');
      input.type = 'text';
      input.placeholder = placeholder;
      input.value = value;
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#modalOk').click(); });
      body.append(input);
      return input;
    },
    collect: () => (allowEmpty ? input.value.trim() : input.value.trim() || null),
  });
}

/**
 * Ввод кода по одной цифре, как на телефоне: сам переходит к следующей ячейке,
 * понимает Backspace и вставку кода целиком.
 */
function buildPinField(body, length, onComplete) {
  const wrap = document.createElement('div');
  wrap.className = 'pin';

  const cells = Array.from({ length }, () => {
    const cell = document.createElement('input');
    cell.type = 'text';
    cell.inputMode = 'numeric';
    cell.autocomplete = 'off';
    cell.maxLength = 1;
    wrap.append(cell);
    return cell;
  });

  const value = () => cells.map((c) => c.value).join('');

  cells.forEach((cell, i) => {
    cell.addEventListener('input', () => {
      cell.value = cell.value.replace(/\D/g, '').slice(-1);
      if (cell.value && i < length - 1) cells[i + 1].focus();
      wrap.classList.toggle('filled', value().length === length);
      if (value().length === length) onComplete?.(value());
    });
    cell.addEventListener('keydown', (e) => {
      if (e.key === 'Backspace' && !cell.value && i > 0) cells[i - 1].focus();
      if (e.key === 'ArrowLeft' && i > 0) cells[i - 1].focus();
      if (e.key === 'ArrowRight' && i < length - 1) cells[i + 1].focus();
    });
    cell.addEventListener('paste', (e) => {
      e.preventDefault();
      const digits = (e.clipboardData.getData('text') ?? '').replace(/\D/g, '').slice(0, length);
      digits.split('').forEach((d, k) => { cells[k].value = d; });
      cells[Math.min(digits.length, length - 1)].focus();
      wrap.classList.toggle('filled', value().length === length);
      if (value().length === length) onComplete?.(value());
    });
  });

  body.append(wrap);
  return { wrap, cells, value, clear: () => { cells.forEach((c) => { c.value = ''; }); cells[0].focus(); } };
}

/** Ввод пароля — тем же окном, что и PIN, только строкой, а не по цифрам. */
function askPassword({ title, text, okText = 'Готово', minLength = 6 }) {
  let input;
  return openModal({
    title,
    text,
    build: (body, { setValid }) => {
      input = document.createElement('input');
      input.type = 'password';
      input.autocomplete = 'new-password';
      input.placeholder = 'Пароль';

      const hint = document.createElement('p');
      hint.className = 'hint';
      hint.textContent = `Минимум ${minLength} символов`;

      setValid(false);
      input.addEventListener('input', () => setValid(input.value.length >= minLength));
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && input.value.length >= minLength) $('#modalOk').click();
      });

      body.append(input, hint);
      return input;
    },
    okText,
    collect: () => (input.value.length >= minLength ? input.value : null),
  });
}

function askPin({ title, text, length = 4, okText = 'Готово' }) {
  let field;
  return openModal({
    title,
    text,
    okText,
    build: (body) => {
      field = buildPinField(body, length, () => setTimeout(() => $('#modalOk').click(), 120));
      return field.cells[0];
    },
    collect: () => (field.value().length === length ? field.value() : null),
  });
}

/** Опасное действие: чтобы подтвердить, нужно вписать слово — как при удалении репозитория. */
function askDangerous({ title, text, confirmWord, okText = 'Удалить' }) {
  let input;
  return openModal({
    title,
    text,
    icon: 'warning',
    okText,
    danger: true,
    build: (body, { setValid }) => {
      const label = document.createElement('p');
      label.className = 'hint';
      label.innerHTML = 'Введите <b></b>, чтобы подтвердить:';
      label.querySelector('b').textContent = confirmWord;
      input = document.createElement('input');
      input.type = 'text';
      input.autocomplete = 'off';
      setValid(false);
      input.addEventListener('input', () => setValid(input.value.trim() === confirmWord));
      body.append(label, input);
      return input;
    },
    collect: () => (input.value.trim() === confirmWord ? confirmWord : null),
  });
}

/** Маленький замок в подписи профиля — вместо эмодзи. */
function lockGlyph(locked) {
  const el = document.createElement('span');
  el.className = `lock-mark${locked ? ' shut' : ''}`;
  el.innerHTML = locked
    ? '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3.4" y="7" width="9.2" height="6.4" rx="1.8"/><path d="M5.6 7V5.4a2.4 2.4 0 0 1 4.8 0V7"/></svg>'
    : '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="3.4" y="7" width="9.2" height="6.4" rx="1.8"/><path d="M10.4 7V5.4a2.4 2.4 0 0 0-4.8 0"/></svg>';
  return el;
}

let toastTimer = null;
function toast(text, isError = false) {
  const el = $('#toast');
  el.textContent = text;
  el.classList.toggle('err', isError);
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3200);
}

function pill(el, status, text) {
  el.className = `pill ${status}`;
  el.textContent = text;
}

/**
 * Выполняет действие кнопки и не даёт нажать её второй раз, пока идёт работа.
 *
 * Текст «Секунду…» подставляем только там, где внутри кнопки один текст:
 * у кнопки со значком внутри лежат svg и span, и подмена textContent их
 * молча убила бы — вместе с id, по которым потом ищут эти элементы.
 * Такой кнопке просто вешаем класс, а вид ей меняет таблица стилей.
 */
async function guard(button, fn) {
  const plain = button && !button.firstElementChild;
  const label = plain ? button.textContent : null;
  if (button) {
    button.disabled = true;
    button.classList.add('busy');
    if (plain) button.textContent = 'Секунду…';
  }
  try {
    await fn();
  } catch (err) {
    toast(err.message, true);
  } finally {
    if (button) {
      button.disabled = false;
      button.classList.remove('busy');
      if (plain) button.textContent = label;
    }
  }
}

/** Из вставленного куска сообщения достаём то, что нужно: люди копируют вместе с текстом. */
function extract(value, kind) {
  const raw = String(value ?? '').trim();
  if (kind === 'token') return raw.match(/\d{5,}:[A-Za-z0-9_-]{20,}/)?.[0] ?? raw;
  if (kind === 'hash') return raw.match(/\b[a-f0-9]{32}\b/i)?.[0] ?? raw;
  if (kind === 'id') return raw.match(/\d{5,}/)?.[0] ?? raw;
  if (kind === 'chat') return raw.match(/-100\d{6,}/)?.[0] ?? raw;
  return raw;
}

const humanSize = (bytes) => {
  const units = ['Б', 'КБ', 'МБ', 'ГБ', 'ТБ'];
  let n = Number(bytes) || 0;
  let i = 0;
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i += 1; }
  return `${n.toFixed(i ? 1 : 0)} ${units[i]}`;
};

/* ── навигация ───────────────────────────────────────────────────────────── */

// Что подгрузить, открывая страницу
const PANE_LOAD = {
  archive: () => guard(null, loadArchive),
  restore: () => guard(null, loadRestoreCount),
  profile: () => loadProfile(),
  folders: () => loadDevices(),
  finish: () => renderJob(lastJob ?? {}),
  chat: () => updateCreateAvailability(),
};

let setupReturn = null;

function openSetup(pane, target) {
  setupReturn = { pane, target };
  show(pane);
}

function stepLinks(panes) {
  const row = $('#stepNext');
  const connectedChat = panes.includes('chat') && state?.settings.chatId;
  const returnTarget = panes.includes(setupReturn?.pane) ? setupReturn.target : null;
  row.hidden = !returnTarget && !connectedChat;
  if (row.hidden) return;

  const next = returnTarget ?? 'finish';
  $('#stepNextBtn').textContent = returnTarget ? 'Назад к задаче' : 'Перейти к загрузке фото';
  $('#stepNextBtn').onclick = () => show(next);
}

function show(pane) {
  if (pane !== setupReturn?.pane) setupReturn = null;
  $('#restoreBotHint').hidden = !(pane === 'bot' && setupReturn?.target === 'restore');
  if (['bot', 'account', 'profile'].includes(pane)) $('#sideSettings').open = true;
  // Пункт меню может указывать на раздел, а не на страницу: у раздела своей
  // страницы нет, открываем его первую вкладку

  // Вкладка может показывать несколько страниц подряд: «выбрать папки»
  // и «отправить» — один разговор, разрывать его вкладкой незачем
  const panes = ['folders', 'finish'].includes(pane) ? ['folders', 'finish'] : [pane];
  $$('.pane').forEach((p) => {
    const id = p.id.replace('pane-', '');
    const on = panes.includes(id);
    p.classList.toggle('active', on);
    // Идут подряд — значит, это разделы одной страницы, а не отдельные
    // экраны: заголовок помельче, и между ними черта
    p.classList.toggle('stacked', on && panes.length > 1);
    p.classList.toggle('stacked-first', on && panes.length > 1 && id === panes[0]);
  });
  stepLinks(panes);
  for (const button of $$('nav [data-go], #navExtra [data-pane]')) {
    button.setAttribute('aria-current', String(panes.includes(button.dataset.go ?? button.dataset.pane)));
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });

  for (const id of panes) PANE_LOAD[id]?.();
}

$$('#navExtra button[data-pane]').forEach((b) =>
  b.addEventListener('click', () => show(b.dataset.pane)));
$$('[data-go]').forEach((b) => b.addEventListener('click', (event) => {
  event.preventDefault();
  show(b.dataset.go);
}));
$$('[data-setup]').forEach((b) => b.addEventListener('click', () => openSetup(b.dataset.setup, b.dataset.return)));



/** Правильное окончание: 1 файл, 2 файла, 5 файлов. */
function plural(n, one, few, many) {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

function renderVersion() {
  $('#appVersion').textContent = state?.version ? `Версия ${state.version}` : '';
}

/* ── чипы: показываем имена, а не технические идентификаторы ─────────────── */

/**
 * Кружок с буквой, поверх которого ложится фото, если оно есть.
 * Фото приходит прямо из Telegram и нигде не сохраняется — не загрузилось,
 * значит остаётся буква.
 */
function makeAvatar({ key, letter, photo, className = 'chip-avatar' }) {
  const avatar = document.createElement('span');
  avatar.className = className;
  avatar.style.setProperty('--h', hueOf(key ?? letter ?? '?'));
  avatar.textContent = (letter ?? '?').replace(/^@/, '').slice(0, 1);

  if (photo) {
    const img = document.createElement('img');
    img.src = photo;
    img.alt = '';
    img.loading = 'lazy';
    img.addEventListener('error', () => img.remove());
    avatar.append(img);
  }
  return avatar;
}

function renderChips(box, items, { empty = 'Пока никого', onRemove } = {}) {
  box.innerHTML = '';
  if (!items.length) {
    const hint = document.createElement('span');
    hint.className = 'chips-empty';
    hint.textContent = empty;
    box.append(hint);
    return;
  }

  for (const item of items) {
    const chip = document.createElement('span');
    chip.className = 'chip-item';
    chip.title = item.title ?? '';

    const avatar = makeAvatar({ key: item.id ?? item.label, letter: item.title ?? item.label, photo: item.photo });

    const text = document.createElement('span');
    text.className = 'chip-text';
    text.textContent = item.label;

    chip.append(avatar, text);

    if (onRemove) {
      const x = document.createElement('button');
      x.className = 'chip-x';
      x.textContent = '×';
      x.title = 'Убрать';
      x.addEventListener('click', () => onRemove(item));
      chip.append(x);
    }
    box.append(chip);
  }
}

/** Строка списка: кружок с фото или буквой, название и подпись под ним. */
function pickerRow(item) {
  const btn = document.createElement('button');
  let avatar;
  if (item.art) {
    // «Создать новую группу» или «Удалить» — не чат, буква в кружке
    // для них бессмысленна; цвет задаётся тем же способом, что везде
    avatar = document.createElement('span');
    avatar.className = 'picker-glyph';
    if (item.tint) avatar.style.setProperty('--tint', item.tint);
    avatar.innerHTML = `<svg viewBox="0 0 22 22" aria-hidden="true">${item.art}</svg>`;
  } else {
    avatar = makeAvatar({ key: item.id ?? item.label, letter: item.label, photo: item.photo });
  }

  const wrap = document.createElement('span');
  const b = document.createElement('b');
  b.textContent = item.label;
  const small = document.createElement('small');
  small.textContent = item.sub ?? '';
  wrap.append(b, small);

  btn.append(avatar, wrap);
  btn.addEventListener('click', () => closeModal(item));
  return btn;
}

const pickerText = (item) => [item.label, item.sub, item.username].filter(Boolean).join(' ')
  .toLowerCase().replaceAll('@', '');

/**
 * Выбор из списка людей или чатов — вместо ввода числового id.
 *
 * `search` добавляет сверху поле, которое отсеивает список на лету и не
 * уезжает при прокрутке: список бывает длинным, и мотать его до нужного
 * человека — то же самое, что набирать id руками, от чего мы и уходили.
 * `search.remote` подключает поиск за пределами списка (у нас — по всему
 * Telegram): его результаты дописываются отдельной группой под своими.
 */
function pickFromList({ title, text, items, empty, search = null }) {
  return openModal({
    title,
    text,
    okText: '',
    cancelText: 'Закрыть',
    build: (body) => {
      let input = null;
      if (search) {
        const box = document.createElement('div');
        box.className = 'picker-search';
        box.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true">'
          + '<circle cx="8.8" cy="8.8" r="4.9"/><path d="m12.5 12.5 3.6 3.6"/></svg>';
        input = document.createElement('input');
        input.type = 'text';
        input.placeholder = search.placeholder ?? 'Поиск';
        box.append(input);
        body.append(box);
      }

      const list = document.createElement('div');
      list.className = 'picker';
      body.append(list);

      // Группа «нашлось снаружи» живёт отдельно: свои строки она не трогает
      let found = null;
      let state = '';

      const draw = (query) => {
        list.innerHTML = '';
        const q = query.trim().toLowerCase().replaceAll('@', '');
        const seen = new Set();
        let shown = 0;

        // Подпись группы придерживаем до первой её строки: отсев мог убрать
        // всю группу, и заголовок повис бы над пустотой
        let head = null;
        for (const item of items) {
          if (item.head !== undefined) { head = item.head; continue; }
          // Строки-действия («Создать группу») не отсеиваем: они нужны
          // как раз тогда, когда ничего не нашлось
          if (q && !item.always && !pickerText(item).includes(q)) continue;
          if (head) { list.append(pickerHead(head)); head = null; }
          seen.add(String(item.id));
          list.append(pickerRow(item));
          if (!item.always) shown += 1;
        }

        if (found?.query === q && found.people.length) {
          list.append(pickerHead(search.remoteLabel ?? 'Найдено'));
          for (const p of found.people) {
            if (seen.has(String(p.id))) continue;
            list.append(pickerRow(p));
            shown += 1;
          }
        }

        if (state) list.append(pickerNote(state));
        else if (!shown) list.append(pickerNote(q ? `По запросу «${query.trim()}» никого нет` : empty));
      };

      let timer = null;
      let seq = 0;
      input?.addEventListener('input', () => {
        draw(input.value);
        if (!search.remote) return;

        const query = input.value.trim().toLowerCase().replaceAll('@', '');
        clearTimeout(timer);
        seq += 1;
        if (query.length < 3) {
          found = null;
          state = '';
          draw(input.value);
          return;
        }

        // Ждём паузу в наборе: искать на каждую букву — это очередь запросов
        // в Telegram и верный способ поймать ограничение
        timer = setTimeout(async () => {
          const mine = ++seq;
          state = 'Ищу в Telegram…';
          draw(input.value);
          try {
            const people = await search.remote(query);
            if (mine !== seq) return;
            found = { query, people };
            state = '';
          } catch (err) {
            if (mine !== seq) return;
            found = null;
            state = err.message;
          }
          draw(input.value);
        }, 450);
      });
      draw('');
      return input;
    },
    collect: () => null,
  });
}

/** Подпись над группой строк. */
function pickerHead(label) {
  const head = document.createElement('div');
  head.className = 'picker-head';
  head.textContent = label;
  return head;
}

/** Строка-пояснение вместо списка: «ничего не нашлось», «ищу…». */
function pickerNote(textContent) {
  const note = document.createElement('p');
  note.className = 'hint';
  note.textContent = textContent;
  return note;
}

/* ── профили ─────────────────────────────────────────────────────────────── */

/** Цвет кружка выводим из имени — у каждого профиля свой, но всегда один и тот же. */
function hueOf(name) {
  let hash = 0;
  for (const ch of String(name)) hash = (hash * 31 + ch.codePointAt(0)) % 360;
  return hash;
}

async function switchProfile(name, label) {
  const result = await api('/api/profiles/switch', { name });

  if (result.needsUnlock) {
    showLock({ name, method: result.method, pinLength: result.pinLength, canCode: result.canCode, label });
    return;
  }

  state = result;
  archiveOffset = 0;
  profileData = null;
  await refresh();
  toast(`Профиль: ${label ?? name}`);
  show('archive');
}

function renderProfiles() {
  const list = $('#profileList');
  list.innerHTML = '';

  for (const p of state.profiles ?? []) {
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.className = 'account';
    btn.setAttribute('aria-current', String(p.active));

    const label = p.displayName || (p.name === 'default' ? 'Основной' : p.name);

    const avatar = document.createElement('span');
    avatar.className = 'account-avatar';
    avatarStyle(avatar, { name: p.name, hasAvatar: p.hasAvatar, letter: label });

    const text = document.createElement('span');
    text.className = 'account-text';
    const title = document.createElement('b');
    title.textContent = label;
    const sub = document.createElement('small');
    const marks = [];
    if (p.lock !== 'none') marks.push(p.locked ? 'закрыт' : 'открыт');
    if (!p.configured) marks.push('не настроен');
    else if (p.lastLoginAt) marks.push(`вход ${timeAgo(p.lastLoginAt)}`);
    else marks.push('настроен');
    if (p.lock !== 'none') sub.append(lockGlyph(p.locked));
    sub.append(marks.join(' · '));
    text.append(title, sub);

    btn.append(avatar, text);

    if (!p.active && p.name !== 'default') {
      const del = document.createElement('span');
      del.className = 'account-del';
      del.textContent = '×';
      del.title = 'Удалить профиль';
      del.addEventListener('click', (e) => {
        e.stopPropagation();
        guard(null, () => deleteProfileFlow(p.name, label));
      });
      btn.append(del);
    }

    if (p.active) btn.addEventListener('click', () => show('profile'));
    else btn.addEventListener('click', () => guard(null, () => switchProfile(p.name, label)));
    li.append(btn);
    list.append(li);
  }
}

$('#newProfile').addEventListener('click', () => guard(null, async () => {
  const name = await askText({
    title: 'Новый профиль',
    text: 'У него будут свои бот, группа, аккаунт и архив — от других профилей он полностью отделён.',
    placeholder: 'Например, Маша',
    okText: 'Создать',
  });
  if (!name) return;
  await api('/api/profiles/create', { name });
  await switchProfile(name);
  toast(`Профиль «${name}» создан — настройте его с первого шага`);
  show('bot');
}));

/** Удаление профиля со страховкой: нужно вписать его имя. */
async function deleteProfileFlow(name, label) {
  const confirmed = await askDangerous({
    title: `Удалить профиль «${label}»?`,
    text:
      'Из программы исчезнут его настройки, ключ от аккаунта Telegram и база отправленного. ' +
      'Фото и сообщения в самом Telegram останутся на месте — их программа не трогает. ' +
      'Отменить это будет нельзя.',
    confirmWord: name,
    okText: 'Удалить профиль',
  });
  if (!confirmed) return;

  await api('/api/profiles/delete', { name });
  await refresh();
  toast(`Профиль «${label}» удалён`);
}

/* ── состояние ───────────────────────────────────────────────────────────── */

async function refresh() {
  const previous = state;
  state = await api('/api/state');
  if (previous?.profile !== state.profile || previous?.settings.chatId !== state.settings.chatId) {
    restoreArchiveCount = null;
    $('#archiveSearch').value = '';
    $('#archiveRows').replaceChildren();
    $('#libraryPending').hidden = true;
    $('#restoreStatus').hidden = true;
    $('#backupIndexResult').textContent = '';
  }
  const s = state.settings;
  renderProfiles();

  if (s.botTokenSet) $('#botToken').placeholder = s.botToken;
  $('#topicYear').checked = s.topicMode === 'year';
  $('#apiId').value = s.apiId || '';
  if (s.apiHashSet) $('#apiHash').placeholder = s.apiHash;
  admins = (s.admins ?? []).map((a) => ({
    id: a.id,
    label: a.username ? `@${a.username}` : a.name,
    title: a.name,
    photo: `/api/user-photo?id=${encodeURIComponent(a.id)}`,
  }));
  renderAdminChips();


  applyStyle(state.style);
  // Версию рисуем здесь, а не на главной: на свежей установке человек
  // сразу попадает на вводный экран, и в меню было пусто
  renderVersion();
  paths = [...s.scanPaths];
  renderPaths();
  lastJob = state.job;
  renderJob(lastJob ?? {});

  renderChatChip();

  if (s.botTokenSet) pill($('#botStatus'), '', 'бот подключён');
  if (s.chatId) pill($('#chatStatus'), '', s.chatTitle ? `группа «${s.chatTitle}»` : 'группа выбрана');
  if (s.sessionSet) pill($('#accountStatus'), 'ok', 'аккаунт подключён');
  if (paths.length) pill($('#pathStatus'), 'ok', `папок: ${paths.length}`);

  renderBot();
  updateCreateAvailability();
  stepLinks($$('.pane.active').map((pane) => pane.id.slice(5)));
}

setInterval(async () => {
  if (!$('#pane-bot').classList.contains('active') || state?.locked) return;
  try {
    const current = await api('/api/bot/status');
    state.bot = current;
    renderBot();
  } catch {
    // The local server may have shut down.
  }
}, 5000);

/* ── бот: слушает команды с телефона ─────────────────────────────────────── */

function renderBot() {
  const bot = state?.bot ?? {};
  const settings = state?.settings ?? {};
  const ready = Boolean(settings.botTokenSet && settings.admins?.length);
  const toggle = $('#botToggle');
  toggle.textContent = bot.running ? 'Выключить' : 'Включить';
  toggle.disabled = !ready && !bot.running;
  toggle.dataset.action = bot.running ? 'stop' : 'start';

  let label = 'Выключено';
  let message = ready
    ? 'Включайте, если хотите давать команды из Telegram или закрывать доступ гостей по сроку.'
    : 'Сначала подключите бота и добавьте человека, который сможет давать ему команды.';
  if (bot.connected) {
    label = 'На связи';
    message = 'Можно отправлять команды боту. Напишите /help в личном чате с ним.';
  } else if (bot.retryAt) {
    label = 'Пауза';
    message = `Связь с Telegram недоступна. Следующая попытка около ${new Date(bot.retryAt).toLocaleTimeString()}.`;
  } else if (bot.running) {
    label = 'Подключение';
    message = 'Ждём ответа от Telegram.';
  } else if (bot.error) {
    label = 'Остановлено';
    message = bot.error;
  }
  pill($('#botPill'), bot.connected ? 'ok' : bot.error ? 'warn' : '', label);
  $('#botText').textContent = message;
}

$('#botToggle').addEventListener('click', (e) => guard(e.target, async () => {
  const stopping = e.target.dataset.action === 'stop';
  await api(stopping ? '/api/bot/stop' : '/api/bot/start', {});
  await refresh();
  toast(stopping ? 'Приём команд выключен' : 'Подключаем приём команд');
}));

/* ── бот ─────────────────────────────────────────────────────────────────── */

$('#saveBot').addEventListener('click', (e) => guard(e.currentTarget, async () => {
  const token = extract($('#botToken').value, 'token');
  if (!token && !state?.settings.botTokenSet) throw new Error('Вставьте токен от @BotFather');
  try {
    const bot = await api('/api/bot/connect', { token });
    $('#botToken').value = '';
    await refresh();
    pill($('#botStatus'), 'ok', `@${bot.username}`);
    if (setupReturn?.pane === 'bot') show(setupReturn.target);
  } catch (err) {
    pill($('#botStatus'), 'err', 'Подключение не подтверждено');
    throw err;
  }
}));

/* ── шаг 2: куда складывать ──────────────────────────────────────────────── */

function renderChatChip() {
  const s = state?.settings ?? {};
  const items = s.chatId
    ? [{ id: s.chatId, label: s.chatTitle || 'Группа выбрана', title: 'Подключённая группа' }]
    : [];
  renderChips($('#chatChips'), items, { empty: 'Группа ещё не выбрана' });
}

function selectChatOption(mode) {
  $('#optionCreate').setAttribute('aria-pressed', String(mode === 'create'));
  $('#optionExisting').setAttribute('aria-pressed', String(mode === 'existing'));
  $('#createBlock').hidden = mode !== 'create';
  $('#existingBlock').hidden = mode !== 'existing';
}

$('#optionCreate').addEventListener('click', () => selectChatOption('create'));
$('#optionExisting').addEventListener('click', () => selectChatOption('existing'));

function updateCreateAvailability() {
  const ready = Boolean(state?.settings.sessionSet);
  $('#createGroup').disabled = !ready;
  $('#needAccount').hidden = ready;
  $('#createHint').textContent = ready
    ? 'Программа создаст приватную группу, включит темы и сделает бота администратором'
    : 'Нужен вход в аккаунт — у ботов нет права создавать группы';
}

$('#createGroup').addEventListener('click', (e) => guard(e.target, async () => {
  const title = $('#groupTitle').value.trim() || 'Мой фотоархив';
  const topics = $('#groupTopics').checked;

  const created = await api('/api/create-group', { title, topics });
  $('#topicYear').checked = created.isForum && topics;

  pill($('#chatStatus'), 'ok', `${created.title}${created.isForum ? ' · с темами' : ''}`);
  toast(created.isForum ? 'Группа создана, темы включены, бот добавлен' : 'Группа создана, бот добавлен');
  for (const w of created.warnings ?? []) toast(w, true);

  await refresh();
  updateCreateAvailability();
}));

$('#detectChat').addEventListener('click', (e) => guard(e.target, async () => {
  const picked = await pickStorageChat({
    title: 'Где хранить снимки',
    text: 'Фотоархив личный: сюда уедут снимки с телефона и дисков. Чат, занятый диском, не предлагаю — '
      + 'кроме того, в котором ваши снимки лежат уже сейчас.',
    currentChatId: state?.settings.chatId,
    createLabel: 'Создать новую группу',
    createSub: 'Приватная, с темами — программа сделает всё сама',
  });
  if (!picked) return;

  if (picked.id === '__new__') {
    $('#createGroup').click();
    return;
  }

  await api('/api/settings', {
    TELEGRAM_CHAT_ID: picked.id,
    TOPIC_MODE: picked.isForum && $('#topicYear').checked ? 'year' : 'none',
  });
  await refresh();
  toast(`Снимки: «${picked.label}»`);
  await checkChat();
}));

async function checkChat() {
  const checks = await api('/api/checks', { scope: 'chat' });
  if (checks.chat?.ok) {
    pill($('#chatStatus'), 'ok', checks.chat.title);
    await refresh();
    if ($('#topicYear').checked && !checks.chat.isForum) {
      pill($('#chatStatus'), 'warn', 'темы не включены');
      throw new Error('В этой группе не включены темы. Включите их в настройках группы или выключите папки по годам');
    }
    toast(`«${checks.chat.title}» готова принимать файлы`);
    // Право удалять к отправке не относится, но без него не убрать старый файл
    if (checks.chat.note) toast(checks.chat.note, true);
  } else {
    pill($('#chatStatus'), 'err', 'нет доступа');
    throw new Error(checks.chat?.problem ?? 'Группа не найдена. Проверьте, что бот добавлен администратором');
  }
}

$('#saveChat').addEventListener('click', (e) => guard(e.target, async () => {
  if (!state?.settings.chatId) throw new Error('Сначала создайте группу или выберите готовую');
  await api('/api/settings', { TOPIC_MODE: $('#topicYear').checked ? 'year' : 'none' });
  await checkChat();
}));

$('#topicYear').addEventListener('change', () => guard(null, async () => {
  await api('/api/settings', { TOPIC_MODE: $('#topicYear').checked ? 'year' : 'none' });
}));

/* ── ваш аккаунт ─────────────────────────────────────────────────────────── */

let loginPoll = null;

function renderLogin(login) {
  $('#codeBox').hidden = login.stage !== 'code';
  $('#passBox').hidden = login.stage !== 'password';

  if (login.stage === 'code') pill($('#accountStatus'), 'warn', 'ждём код');
  else if (login.stage === 'password') pill($('#accountStatus'), 'warn', 'ждём пароль');
  else if (login.stage === 'done') {
    pill($('#accountStatus'), 'ok', login.user?.name || 'вход выполнен');
    clearInterval(loginPoll);
    loginPoll = null;
    toast('Аккаунт подключён — большие файлы теперь тоже уйдут');
    refresh().then(() => {
      if (setupReturn?.pane === 'account') show(setupReturn.target);
    }).catch((err) => toast(err.message, true));
  } else if (login.stage === 'error') {
    pill($('#accountStatus'), 'err', 'не вышло');
    clearInterval(loginPoll);
    loginPoll = null;
    toast(login.error ?? 'вход не удался', true);
  }
  if (login.error && login.stage !== 'error') toast(login.error, true);
}

$('#loginStart').addEventListener('click', (e) => guard(e.target, async () => {
  const apiId = extract($('#apiId').value, 'id');
  const apiHash = extract($('#apiHash').value, 'hash');
  const phone = $('#phone').value.trim();

  if (!apiId) throw new Error('Нужен api_id с my.telegram.org');
  if (!apiHash && !state?.settings.apiHashSet) throw new Error('Нужен api_hash с my.telegram.org');
  if (!phone) throw new Error('Укажите номер телефона в формате +79991234567');

  const login = await api('/api/login/start', { apiId, apiHash, phone });
  renderLogin(login);

  clearInterval(loginPoll);
  loginPoll = setInterval(async () => {
    try {
      renderLogin(await api('/api/login/state'));
    } catch {
      /* сервер перезапускается — попробуем в следующий раз */
    }
  }, 1500);
}));

$('#sendCode').addEventListener('click', (e) => guard(e.target, async () => {
  const code = $('#code').value.trim();
  if (!code) throw new Error('Введите код из Telegram');
  renderLogin(await api('/api/login/code', { code }));
}));

$('#sendPass').addEventListener('click', (e) => guard(e.target, async () => {
  const password = $('#pass').value;
  if (!password) throw new Error('Введите облачный пароль');
  renderLogin(await api('/api/login/password', { password }));
}));

/* ── шаг 3: что отправлять ───────────────────────────────────────────────── */

/**
 * Выбранные папки. Показываем имя папки крупно, а полный путь — мелко под ним:
 * раньше строка была одним длинным путём моноширинным шрифтом, который
 * не помещался и обрывался на середине.
 */
function renderPaths() {
  const list = $('#pathList');
  list.innerHTML = '';

  if (!paths.length) {
    const row = document.createElement('div');
    row.className = 'row';
    row.innerHTML = '<div class="row-label"><b>Пока ничего не выбрано</b>'
      + '<small>Добавьте папку со снимками — или подключите телефон и нажмите «Показать диски и телефоны»</small></div>';
    list.append(row);
    return;
  }

  for (const p of paths) {
    const row = document.createElement('div');
    row.className = 'row';

    const glyph = fileGlyph(p, { folder: true });
    glyph.classList.add('glyph-sm');

    const label = document.createElement('div');
    label.className = 'row-label';
    const name = document.createElement('b');
    name.textContent = p.split('/').filter(Boolean).at(-1) || p;
    const full = document.createElement('small');
    full.className = 'path-full';
    full.textContent = p;
    full.title = p;
    label.append(name, full);

    const del = document.createElement('button');
    del.className = 'icon-remove';
    del.title = 'Убрать эту папку';
    del.setAttribute('aria-label', `Убрать ${p}`);
    del.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m6.6 6.6 6.8 6.8M13.4 6.6l-6.8 6.8"/></svg>';
    del.addEventListener('click', () => {
      paths = paths.filter((x) => x !== p);
      renderPaths();
      guard(null, savePaths);
    });

    row.append(glyph, label, del);
    list.append(row);
  }
}

async function addPath(p) {
  if (paths.includes(p)) return;
  paths.push(p);
  renderPaths();
  await savePaths();
  toast(`Добавлено: ${p}`);
}

/**
 * @param {{say?:boolean}} opts say — сказать вслух, что нашлось. Список часто
 *   не меняется, и без этого нажатие выглядит так, будто ничего не случилось.
 */
async function loadDevices({ say = false } = {}) {
  const { mounts, phones, connect } = await api('/api/devices');
  const box = $('#disks');
  box.innerHTML = '';

  const group = document.createElement('div');
  group.className = 'group';

  // Значок подсказывает, что перед вами: телефон, диск или просто папка
  const deviceGlyph = (tint, art) => {
    const el = document.createElement('span');
    el.className = 'glyph glyph-sm';
    el.style.setProperty('--tint', tint);
    el.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${art}</svg>`;
    return el;
  };
  const PHONE_ART = '<rect x="6.4" y="2.8" width="11.2" height="18.4" rx="2.6"/><path d="M10 5.6h4"/><path d="M10.4 18.4h3.2"/>';
  const DISK_ART = '<rect x="3" y="5" width="18" height="6" rx="2"/><rect x="3" y="13" width="18" height="6" rx="2"/><circle cx="6.8" cy="8" r="1"/><circle cx="6.8" cy="16" r="1"/>';

  const deviceRow = ({ glyph, title, sub, onPick }) => {
    const row = document.createElement('div');
    row.className = 'row';
    const label = document.createElement('div');
    label.className = 'row-label';
    const b = document.createElement('b');
    b.textContent = title;
    const small = document.createElement('small');
    small.className = 'path-full';
    small.textContent = sub;
    small.title = sub;
    label.append(b, small);
    row.append(glyph, label);

    if (onPick) {
      const btn = document.createElement('button');
      btn.className = 'btn';
      btn.textContent = 'Выбрать';
      btn.addEventListener('click', () => guard(btn, async () => onPick()));
      row.append(btn);
    }
    return row;
  };

  for (const phone of phones ?? []) {
    group.append(deviceRow({
      glyph: deviceGlyph('#34c759', PHONE_ART),
      title: phone.name,
      sub: phone.kind === 'android' ? 'Android подключён по кабелю' : 'iPhone подключён по кабелю',
    }));
  }

  for (const m of mounts) {
    const kind = m.looksLikeIPhone
      ? { tint: '#34c759', art: PHONE_ART, what: 'похоже на iPhone' }
      : m.looksLikeAndroid
        ? { tint: '#34c759', art: PHONE_ART, what: 'похоже на Android' }
        : { tint: '#8e8e93', art: DISK_ART, what: m.hasDcim ? 'есть папка DCIM' : 'диск или папка' };

    group.append(deviceRow({
      glyph: deviceGlyph(kind.tint, kind.art),
      title: m.path.split('/').filter(Boolean).at(-1) || m.path,
      sub: `${m.path} · ${kind.what}`,
      onPick: async () => {
        await addPath(m.dcimPath ?? m.path);
        // На Android снимки из мессенджеров и скриншоты лежат вне DCIM
        for (const extra of m.extraPaths ?? []) await addPath(extra);
      },
    }));
  }

  if (!mounts.length && !phones?.length) {
    group.innerHTML = '<div class="row"><div class="row-label"><b>Ничего не нашлось</b><small>Подключите диск или телефон и нажмите ещё раз — ниже написано, как это сделать</small></div></div>';
  }
  box.append(group);

  if (connect) renderConnectGuide(box, connect);

  if (say) {
    const parts = [];
    if (phones?.length) parts.push(`${phones.length} ${plural(phones.length, 'телефон', 'телефона', 'телефонов')}`);
    if (mounts.length) parts.push(`${mounts.length} ${plural(mounts.length, 'диск', 'диска', 'дисков')}`);
    toast(parts.length ? `Нашлось: ${parts.join(', ')}` : 'Ничего не нашлось — подключите диск или телефон');
  }
}

/* ── как подключить телефон: своя инструкция для каждой системы ──────────── */

// Какую систему и какой телефон человек смотрит сейчас. Свёрнута инструкция
// или развёрнута — тоже здесь: развёрнутая занимала пол-страницы между
// «какие папки» и «отправить», хотя нужна один раз в жизни
const guideView = { platform: null, kind: 'ios', open: false };

/**
 * Инструкцию показываем ту, что подходит этому компьютеру: систему программа
 * определяет сама. Переключатель систем оставлен на случай, когда настраивают
 * не для себя — или когда определение промахнулось (например, в WSL).
 */
function renderConnectGuide(box, connect) {
  guideView.platform ??= connect.platform;

  const wrap = document.createElement('div');
  wrap.className = 'guide';

  const head = document.createElement('button');
  head.className = 'guide-head';
  head.type = 'button';
  head.setAttribute('aria-expanded', String(guideView.open));
  head.addEventListener('click', () => {
    guideView.open = !guideView.open;
    renderConnectGuide(box, connect);
  });

  const title = document.createElement('div');
  title.className = 'guide-title';
  const b = document.createElement('b');
  b.textContent = 'Как подключить телефон';
  const small = document.createElement('small');
  const chosen = connect.names[guideView.platform] ?? guideView.platform;
  small.textContent = !connect.known
    ? 'Систему определить не вышло — выберите свою'
    : guideView.platform === connect.platform
      ? `Показываю для ${connect.detected} — эту систему программа нашла на вашем компьютере`
      : `Смотрите инструкцию для ${chosen}, а на этом компьютере — ${connect.detected}`;
  title.append(b, small);

  const caret = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  caret.setAttribute('viewBox', '0 0 20 20');
  caret.setAttribute('class', 'guide-caret');
  caret.setAttribute('aria-hidden', 'true');
  const caretPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  caretPath.setAttribute('d', 'm6.5 8.2 3.5 3.4 3.5-3.4');
  caret.append(caretPath);

  head.append(title, caret);
  wrap.append(head);

  // Всё остальное — под складкой
  const body = document.createElement('div');
  body.className = 'guide-inner';
  body.hidden = !guideView.open;

  const osSeg = document.createElement('div');
  osSeg.className = 'seg';
  for (const [id, name] of Object.entries(connect.names)) {
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = 'guide-os';
    input.value = id;
    input.checked = id === guideView.platform;
    const span = document.createElement('span');
    span.textContent = name;
    input.addEventListener('change', () => {
      guideView.platform = id;
      renderConnectGuide(box, connect);
    });
    label.append(input, span);
    osSeg.append(label);
  }

  body.append(osSeg);

  const kindSeg = document.createElement('div');
  kindSeg.className = 'seg seg-wide';
  for (const [id, name] of [['ios', 'iPhone'], ['android', 'Android']]) {
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = 'guide-kind';
    input.value = id;
    input.checked = id === guideView.kind;
    const span = document.createElement('span');
    span.textContent = name;
    input.addEventListener('change', () => {
      guideView.kind = id;
      renderConnectGuide(box, connect);
    });
    label.append(input, span);
    kindSeg.append(label);
  }
  body.append(kindSeg);

  const guide = connect.guides[guideView.platform]?.[guideView.kind];
  if (guide) {
    body.append(guideBlock(guide.lead, guide.steps));
    if (guide.alt) {
      const altTitle = document.createElement('div');
      altTitle.className = 'guide-alt';
      altTitle.textContent = guide.alt.title;
      body.append(altTitle, guideBlock(null, guide.alt.steps));
    }
  }
  wrap.append(body);

  // Перерисовка на месте: блок инструкции всегда последний
  box.querySelector('.guide')?.remove();
  box.append(wrap);
}

/** Шаги списком; там, где нужна команда, — кнопка «Скопировать». */
function guideBlock(lead, steps) {
  const block = document.createElement('div');
  block.className = 'group guide-body';

  if (lead) {
    const p = document.createElement('p');
    p.className = 'guide-lead';
    p.textContent = lead;
    block.append(p);
  }

  const ol = document.createElement('ol');
  ol.className = 'steps';
  for (const step of steps) {
    const li = document.createElement('li');
    li.textContent = step.text;
    if (step.command) li.append(commandRow(step.command));
    ol.append(li);
  }
  block.append(ol);
  return block;
}

function commandRow(command) {
  const row = document.createElement('div');
  row.className = 'cmd';

  const code = document.createElement('code');
  code.textContent = command;

  const copy = document.createElement('button');
  copy.className = 'btn btn-small';
  copy.textContent = 'Скопировать';
  copy.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(command);
      toast('Команда скопирована');
    } catch {
      toast('Не вышло скопировать — выделите и скопируйте вручную', true);
    }
  });

  row.append(code, copy);
  return row;
}

$('#findDisks').addEventListener('click', (e) => guard(e.target, () => loadDevices({ say: true })));

/**
 * Обзор папок компьютера — в окне, как и все остальные списки программы.
 * Наверху путь, куда зашли, ниже вложенные папки, внизу одно действие:
 * взять эту папку. Раньше обзор разворачивался прямо в странице и терялся
 * среди всего остального.
 */
async function pickDirectory({ restore = false } = {}) {
  let here = null;

  for (;;) {
    const data = await api('/api/browse', { path: here });

    const picked = await pickFromList({
      title: data.path.split('/').filter(Boolean).at(-1) || data.path,
      text: data.path,
      items: [
        {
          id: '__pick__',
          label: restore ? 'Скачать в эту папку' : 'Взять эту папку',
          sub: restore ? 'Оригиналы будут сохранены здесь' : data.dirs.length
            ? `Внутри ${data.dirs.length} ${plural(data.dirs.length, 'папка', 'папки', 'папок')} — их обойдём тоже`
            : 'Вложенных папок нет',
          art: '<path d="M11 3.6v10.8"/><path d="m6.8 10.2 4.2 4.2 4.2-4.2"/><path d="M4.4 16.4v1.2a1.6 1.6 0 0 0 1.6 1.6h10a1.6 1.6 0 0 0 1.6-1.6v-1.2"/>',
          tint: '#34c759',
        },
        ...(data.parent ? [{
          id: '__up__',
          label: 'Наверх',
          sub: data.parent,
          art: '<path d="M11 18.4V6"/><path d="m5.8 11.2 5.2-5.2 5.2 5.2"/>',
          tint: '#8e8e93',
        }] : []),
        ...data.dirs.map((dir) => ({
          id: dir.path,
          label: dir.name,
          sub: 'папка',
          art: FOLDER_ART,
          tint: '#007aff',
        })),
      ],
      empty: 'Внутри нет вложенных папок — можно взять эту.',
    });

    if (!picked) return;
    if (picked.id === '__pick__') return data.path;
    here = picked.id === '__up__' ? data.parent : picked.id;
  }
}

$('#addPath').addEventListener('click', (e) => guard(e.target.closest('button'), async () => {
  const directory = await pickDirectory();
  if (directory) await addPath(directory);
}));

/** Папки сохраняются сразу — отдельной кнопки «Сохранить» нет. */
async function savePaths() {
  lastJob = null;
  renderJob({});
  try {
    state = await api('/api/settings', { SCAN_PATHS: paths.join(',') });
  } catch (err) {
    await refresh();
    throw err;
  }
  renderJob({});
  pill($('#pathStatus'), paths.length ? 'ok' : '', paths.length ? `сохранено, папок: ${paths.length}` : 'папки не выбраны');
}

let admins = [];

function renderAdminChips() {
  renderChips($('#adminChips'), admins, {
    empty: 'Пока никто — командовать ботом сможете только из программы',
    onRemove: (item) => {
      admins = admins.filter((a) => a.id !== item.id);
      renderAdminChips();
      guard(null, saveAdmins);
    },
  });
}

async function saveAdmins() {
  await api('/api/settings', { TELEGRAM_ADMIN_IDS: admins.map((a) => a.id).join(',') });
  await refresh();
}

$('#detectOwner').addEventListener('click', (e) => guard(e.target, async () => {
  const { owners } = await api('/api/detect-owner', {});
  const source = {
    account: 'ваш аккаунт',
    group: 'участник группы',
    bot: 'писал вашему боту',
    known: 'писал боту раньше',
  };

  const candidates = owners
    .filter((o) => !admins.some((a) => a.id === o.id))
    .map((o) => ({
      id: o.id,
      label: o.username ? `@${o.username}` : o.name,
      username: o.username ?? null,
      name: o.name,
      sub: [o.username ? o.name : null, source[o.source]].filter(Boolean).join(' · '),
      photo: `/api/user-photo?id=${encodeURIComponent(o.id)}`,
    }));

  const picked = await pickFromList({
    title: 'Кто может командовать ботом',
    text: 'Участники вашей группы и те, кто писал боту. Если нужного человека нет — попросите его написать боту любое сообщение и откройте список снова.',
    items: candidates,
    empty: 'Пока никого не нашлось. Попросите человека написать вашему боту любое сообщение и попробуйте ещё раз.',
  });

  if (!picked) return;
  admins.push({
    id: picked.id,
    label: picked.username ? `@${picked.username}` : picked.name,
    title: picked.name,
    photo: picked.photo,
  });
  renderAdminChips();
  await saveAdmins();
  toast(`${picked.name} теперь может командовать ботом`);
}));

/* ── профиль: оформление, аккаунт, защита ────────────────────────────────── */

const ACCENTS = ['#007aff', '#34c759', '#ff9500', '#ff2d55', '#af52de', '#5856d6', '#00c7be', '#8e8e93'];

// Готовые фоны — мягкие градиенты, чтобы текст поверх оставался читаемым
const WALLPAPERS = [
  { id: 'dawn', css: 'linear-gradient(160deg, #ffd7a8, #ffb3c1 55%, #c9a7ff)' },
  { id: 'ocean', css: 'linear-gradient(160deg, #a8d8ff, #7fb4e8 60%, #5f8fd0)' },
  { id: 'mint', css: 'linear-gradient(160deg, #c7f0d8, #9fdcc0 60%, #74c7a8)' },
  { id: 'sand', css: 'linear-gradient(160deg, #f3e2c7, #e2c9a0 60%, #cbb089)' },
  { id: 'dusk', css: 'linear-gradient(160deg, #6a7ba8, #4a5578 60%, #2f364f)' },
  { id: 'graphite', css: 'linear-gradient(160deg, #3a3a3c, #2c2c2e 60%, #1c1c1e)' },
];

// Направления градиента — словами, а не в градусах: так понятнее
const GRADIENT_ANGLES = [
  { id: 'down', angle: 180, label: '↓' },
  { id: 'diag', angle: 160, label: '↘' },
  { id: 'right', angle: 90, label: '→' },
  { id: 'up', angle: 20, label: '↗' },
];

/** CSS для своего фона: один цвет или переход между двумя. */
function ownWallpaperCss(wall) {
  const from = wall?.from ?? '#dfe6f2';
  if (!wall?.to) return `linear-gradient(180deg, ${from}, ${from})`;
  const angle = Number.isFinite(wall.angle) ? wall.angle : 160;
  return `linear-gradient(${angle}deg, ${from}, ${wall.to})`;
}

/** Тема, цвет и фон — свои у каждого профиля, применяются ко всей странице. */
function applyStyle(style) {
  if (!style) return;
  document.documentElement.style.setProperty('--accent', style.accent || '#007aff');
  if (style.theme === 'light' || style.theme === 'dark') {
    document.documentElement.dataset.theme = style.theme;
  } else {
    delete document.documentElement.dataset.theme;
  }

  const content = $('.content');
  const wall = style.wallpaper ?? { type: 'none' };
  if (wall.type === 'preset') {
    const preset = WALLPAPERS.find((w) => w.id === wall.value);
    content.style.setProperty('--wallpaper', preset?.css ?? 'none');
    content.classList.toggle('has-wallpaper', Boolean(preset));
  } else if (wall.type === 'own') {
    content.style.setProperty('--wallpaper', ownWallpaperCss(wall));
    content.classList.add('has-wallpaper');
  } else if (wall.type === 'custom') {
    content.style.setProperty('--wallpaper', `url(/api/wallpaper?name=${encodeURIComponent(state?.profile ?? '')}&v=${Date.now()})`);
    content.classList.add('has-wallpaper');
  } else {
    content.classList.remove('has-wallpaper');
  }
}

function renderWallpapers(current = { type: 'none' }) {
  const box = $('#wallpapers');
  box.innerHTML = '';

  const none = document.createElement('button');
  none.className = 'wall none';
  none.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 5l6 6M11 5l-6 6"/></svg>';
  none.title = 'Без фона';
  none.setAttribute('aria-pressed', String(current.type === 'none'));
  none.addEventListener('click', () => guard(null, () => setWallpaper({ type: 'none' })));
  box.append(none);

  for (const w of WALLPAPERS) {
    const btn = document.createElement('button');
    btn.className = 'wall';
    btn.style.background = w.css;
    btn.setAttribute('aria-pressed', String(current.type === 'preset' && current.value === w.id));
    btn.addEventListener('click', () => guard(null, () => setWallpaper({ type: 'preset', value: w.id })));
    box.append(btn);
  }

  // Свой цвет: плитка показывает то, что выбрано, и открывает окно подбора
  const mine = document.createElement('button');
  mine.className = 'wall wall-own';
  mine.title = 'Свой цвет или градиент';
  mine.setAttribute('aria-pressed', String(current.type === 'own'));
  mine.style.background = current.type === 'own'
    ? ownWallpaperCss(current)
    : 'conic-gradient(from 210deg, #ff9500, #ff2d55, #af52de, #007aff, #34c759, #ff9500)';
  if (current.type !== 'own') {
    const plus = document.createElement('span');
    plus.textContent = '+';
    mine.append(plus);
  }
  mine.addEventListener('click', () => guard(null, () => pickOwnWallpaper(current)));
  box.append(mine);

  if (current.type === 'custom') {
    const own = document.createElement('button');
    own.className = 'wall';
    own.style.backgroundImage = `url(/api/wallpaper?name=${encodeURIComponent(state?.profile ?? '')}&v=${Date.now()})`;
    own.setAttribute('aria-pressed', 'true');
    own.title = 'Ваша картинка';
    box.append(own);
  }
}

/**
 * Свой фон: два цвета, направление перехода и выключатель «однотонный».
 * Всё видно сразу — большой образец наверху меняется вместе с настройками.
 */
async function pickOwnWallpaper(current) {
  const start = current.type === 'own'
    ? { from: current.from, to: current.to, angle: current.angle ?? 160 }
    : { from: '#a8d8ff', to: '#5f8fd0', angle: 160 };

  const picked = await openModal({
    title: 'Свой фон',
    text: 'Выберите цвет — или два, чтобы получился переход.',
    okText: 'Поставить',
    build: (body) => {
      const draft = { ...start, gradient: Boolean(start.to) };

      const preview = document.createElement('div');
      preview.className = 'wall-preview';

      const rows = document.createElement('div');
      rows.className = 'wall-controls';

      const colorRow = (labelText, key) => {
        const row = document.createElement('label');
        row.className = 'wall-row';
        const name = document.createElement('span');
        name.textContent = labelText;
        const input = document.createElement('input');
        input.type = 'color';
        input.value = draft[key] ?? '#5f8fd0';
        input.addEventListener('input', () => { draft[key] = input.value; paint(); });
        row.append(name, input);
        return { row, input };
      };

      const first = colorRow('Цвет', 'from');
      const second = colorRow('Второй цвет', 'to');

      const toggle = document.createElement('label');
      toggle.className = 'wall-row';
      const toggleName = document.createElement('span');
      toggleName.textContent = 'Переход между цветами';
      const toggleBox = document.createElement('label');
      toggleBox.className = 'switch';
      const toggleInput = document.createElement('input');
      toggleInput.type = 'checkbox';
      toggleInput.checked = draft.gradient;
      toggleBox.append(toggleInput, document.createElement('span'));
      toggle.append(toggleName, toggleBox);

      const dirRow = document.createElement('div');
      dirRow.className = 'wall-row';
      const dirName = document.createElement('span');
      dirName.textContent = 'Направление';
      const dirSeg = document.createElement('div');
      dirSeg.className = 'seg';
      for (const dir of GRADIENT_ANGLES) {
        const label = document.createElement('label');
        const input = document.createElement('input');
        input.type = 'radio';
        input.name = 'wall-dir';
        input.checked = dir.angle === draft.angle;
        const span = document.createElement('span');
        span.textContent = dir.label;
        input.addEventListener('change', () => { draft.angle = dir.angle; paint(); });
        label.append(input, span);
        dirSeg.append(label);
      }
      dirRow.append(dirName, dirSeg);

      function paint() {
        const wall = { from: draft.from, to: draft.gradient ? draft.to : null, angle: draft.angle };
        preview.style.background = ownWallpaperCss(wall);
        second.row.hidden = !draft.gradient;
        dirRow.hidden = !draft.gradient;
        first.input.parentElement.querySelector('span').textContent = draft.gradient ? 'Первый цвет' : 'Цвет';
        body.dataset.wall = JSON.stringify(wall);
      }

      toggleInput.addEventListener('change', () => {
        draft.gradient = toggleInput.checked;
        if (draft.gradient && !draft.to) { draft.to = draft.from; second.input.value = draft.from; }
        paint();
      });

      rows.append(first.row, toggle, second.row, dirRow);
      body.append(preview, rows);
      paint();
      return first.input;
    },
    collect: (body) => JSON.parse(body.dataset.wall),
  });

  if (!picked) return;
  await setWallpaper({ type: 'own', ...picked });
  toast('Фон обновлён');
}

async function setWallpaper(payload) {
  const { wallpaper } = await api('/api/profile/wallpaper', payload);
  applyStyle({ ...(state?.style ?? {}), wallpaper });
  if (state) state.style = { ...(state.style ?? {}), wallpaper };
  renderWallpapers(wallpaper);
}

$('#pickWallpaper').addEventListener('click', () => $('#wallpaperInput').click());
$('#wallpaperInput').addEventListener('change', () => guard(null, async () => {
  const file = $('#wallpaperInput').files?.[0];
  if (!file) return;
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
  await setWallpaper({ type: 'custom', dataUrl });
  $('#wallpaperInput').value = '';
  toast('Фон обновлён');
}));

function avatarStyle(el, { name, hasAvatar, letter }) {
  el.style.setProperty('--h', hueOf(name));
  if (hasAvatar) {
    el.style.backgroundImage = `url(/api/avatar?name=${encodeURIComponent(name)}&v=${Date.now()})`;
    el.textContent = '';
  } else {
    el.style.backgroundImage = '';
    el.textContent = (letter || name || '?').slice(0, 1);
  }
}

const timeAgo = (ms) => {
  if (!ms) return 'ещё ни разу';
  const mins = Math.round((Date.now() - ms) / 60000);
  if (mins < 1) return 'только что';
  if (mins < 60) return `${mins} мин назад`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} ч назад`;
  return new Date(ms).toLocaleString('ru-RU', { dateStyle: 'medium', timeStyle: 'short' });
};

let profileData = null;

async function loadProfile() {
  profileData = await api('/api/profile');
  const p = profileData;
  // Вход есть — значит обновлять есть откуда, даже если имя ещё не подтянуто
  const connected = Boolean(p.accountConnected);
  const known = p.telegram;
  const label = p.displayName || known?.name || (p.name === 'default' ? 'Основной' : p.name);

  avatarStyle($('#profileAvatar'), { name: p.name, hasAvatar: p.hasAvatar, letter: label });
  $('#profileTitle').textContent = label;
  $('#profileSub').textContent = known?.username
    ? `@${known.username}`
    : connected ? 'Аккаунт Telegram подключён' : 'Аккаунт Telegram не подключён';
  $('#profileLast').textContent = `Последний вход: ${timeAgo(p.lastLoginAt)}`;

  // Пока аккаунт не подключён, обновлять нечего — ведём на шаг входа
  $('#refreshTelegram').textContent = connected ? 'Обновить из Telegram' : 'Войти в свой Telegram';
  $('#tgWho').textContent = !connected
    ? 'Никто — большие файлы отправляться не будут'
    : known
      ? [known.username ? `@${known.username}` : known.name, known.premium ? 'Premium' : null]
          .filter(Boolean).join(' · ')
      : 'Вход выполнен — нажмите «Обновить из Telegram», чтобы увидеть кто';
  $('#goAccount').hidden = connected;

  $('#displayName').value = p.displayName ?? '';
  $$('#segTheme input').forEach((i) => { i.checked = i.value === p.theme; });
  $$('#segLock input').forEach((i) => { i.checked = i.value === p.lock.type; });
  $('#autoLock').value = p.lock.autoLockMinutes ?? 30;
  $('#tgLimit').textContent = !connected
    ? 'до 50 МБ, пока не подключён аккаунт'
    : known?.premium
      ? 'до 4 ГБ — у аккаунта есть Premium'
      : 'до 2 ГБ (с Telegram Premium стало бы 4 ГБ)';

  renderSwatches(p.accent);
  renderWallpapers(p.wallpaper ?? { type: 'none' });
  updateLockRow();
}

function renderSwatches(active) {
  const box = $('#accentSwatches');
  box.innerHTML = '';
  for (const color of ACCENTS) {
    const b = document.createElement('button');
    b.className = 'swatch';
    b.style.background = color;
    b.setAttribute('aria-pressed', String(color === active));
    b.title = color;
    b.addEventListener('click', () => guard(null, async () => {
      const saved = await api('/api/profile', { accent: color });
      applyStyle(saved);
      renderSwatches(saved.accent);
      await refresh();
    }));
    box.append(b);
  }
}

function updateLockRow() {
  const type = $('#segLock input:checked')?.value ?? 'none';
  $('#pinLengthRow').hidden = type !== 'pin';
  $('#saveLock').textContent = type === 'none' ? 'Выключить защиту' : 'Придумать и включить';
  $('#lockHint').textContent = type === 'telegram'
    ? (profileData?.canUseTelegramCode
        ? 'Код будет приходить вашему боту в личку'
        : 'Нужны бот и ваш id в списке владельцев — иначе код прислать некуда')
    : type === 'none'
      ? 'Профиль будет открываться сразу'
      : 'Забудете — можно будет войти по коду из Telegram';
}

$$('#segLock input').forEach((i) => i.addEventListener('change', updateLockRow));

$('#displayName').addEventListener('input', () => {
  clearTimeout(prefsTimer);
  prefsTimer = setTimeout(() => guard(null, async () => {
    await api('/api/profile', { displayName: $('#displayName').value });
    await refresh();
  }), 400);
});

$$('#segTheme input').forEach((i) => i.addEventListener('change', () => guard(null, async () => {
  applyStyle(await api('/api/profile', { theme: i.value }));
})));

$('#goAccount').addEventListener('click', () => show('account'));

$('#refreshTelegram').addEventListener('click', (e) => guard(e.target, async () => {
  if (!profileData?.accountConnected) {
    show('account');
    toast('Войдите в аккаунт — он в блоке «Этот профиль» слева');
    return;
  }
  await api('/api/profile/refresh-telegram', {});
  await loadProfile();
  await refresh();
  toast('Имя и аватар взяты из Telegram');
}));

$('#pickAvatar').addEventListener('click', () => $('#avatarInput').click());
$('#avatarInput').addEventListener('change', () => guard(null, async () => {
  const file = $('#avatarInput').files?.[0];
  if (!file) return;
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
  await api('/api/profile/avatar', { dataUrl });
  $('#avatarInput').value = '';
  await loadProfile();
  await refresh();
  toast('Картинка профиля обновлена');
}));

$('#saveLock').addEventListener('click', (e) => guard(e.target, async () => {
  const type = $('#segLock input:checked').value;
  let secret = '';

  if (type === 'pin') {
    const length = Number($('#pinLength input:checked')?.value) || 4;
    const word = length === 4 ? 'Четыре цифры' : 'Шесть цифр';
    const first = await askPin({ title: 'Придумайте PIN', text: `${word} — их нужно будет вводить при входе в профиль`, length });
    if (!first) return;
    const again = await askPin({ title: 'Повторите PIN', length });
    if (!again) return;
    if (first !== again) throw new Error('PIN не совпал — попробуйте ещё раз');
    secret = first;
  } else if (type === 'password') {
    const first = await askPassword({
      title: 'Придумайте пароль',
      text: 'Его нужно будет вводить при входе в профиль. Забудете — войдёте по коду из Telegram.',
    });
    if (!first) return;
    const again = await askPassword({ title: 'Повторите пароль', okText: 'Включить защиту' });
    if (!again) return;
    if (first !== again) throw new Error('Пароль не совпал — попробуйте ещё раз');
    secret = first;
  }

  await api('/api/profile/lock', { type, secret, autoLockMinutes: Number($('#autoLock').value) || 30 });
  await loadProfile();
  await refresh();
  toast(type === 'none' ? 'Защита выключена' : 'Защита включена');
}));

$('#lockNow').addEventListener('click', (e) => guard(e.target, async () => {
  const { locked } = await api('/api/profiles/lock-now', {});
  if (!locked) {
    show('profile');
    throw new Error('У профиля нет защиты — сначала включите PIN, пароль или код');
  }

  // Показываем экран замка сразу: с него можно и войти обратно, и уйти в другой профиль
  const me = state.profiles.find((p) => p.active);
  showLock({
    name: state.profile,
    method: me?.lock ?? 'pin',
    pinLength: me?.pinLength ?? 4,
    canCode: true,
    label: me?.displayName,
  });
}));

$('#logoutTelegram').addEventListener('click', (e) => guard(e.target, async () => {
  const ok = await askConfirm({
    title: 'Отключить аккаунт Telegram?',
    text: 'Программа забудет ключ от аккаунта: файлы больше 50 МБ отправляться перестанут, пока не войдёте снова. Архив, настройки и сам аккаунт останутся целыми.',
    icon: 'unplug',
    okText: 'Отключить',
    danger: true,
  });
  if (!ok) return;

  await api('/api/profile/logout-telegram', {});
  await loadProfile();
  await refresh();
  toast('Аккаунт отключён');
}));

$('#deleteProfile').addEventListener('click', (e) => guard(e.target, async () => {
  const label = profileData?.displayName || (state.profile === 'default' ? 'Основной' : state.profile);
  if (state.profile === 'default') {
    throw new Error('Основной профиль удалить нельзя — можно отключить аккаунт или удалить другие профили');
  }
  // Переключаемся на основной, иначе удалять активный профиль нельзя
  const target = state.profile;
  await switchProfile('default', 'Основной');
  await deleteProfileFlow(target, label);
}));

/**
 * Значки типов файлов — рисованные, а не эмодзи: эмодзи в каждой системе свои
 * и рядом друг с другом смотрятся вразнобой.
 * У каждого типа свой цвет, как в Finder.
 */
const FILE_KINDS = [
  {
    test: /\.(jpe?g|png|gif|webp|heic|heif|avif|bmp|tiff?|svg)$/i,
    tint: '#34c759',
    art: '<rect x="3.5" y="5" width="17" height="14" rx="3"/><circle cx="8.6" cy="10" r="1.6"/><path d="m4.4 17.2 4.4-4.2a1.8 1.8 0 0 1 2.5 0l3 2.9"/><path d="m14.2 14.6 1.6-1.5a1.8 1.8 0 0 1 2.5 0l1.9 1.8"/>',
  },
  {
    test: /\.(mp4|mov|mkv|avi|webm|m4v|mpe?g|3gp|hevc|wmv|mts)$/i,
    tint: '#5856d6',
    art: '<rect x="3" y="5.5" width="18" height="13" rx="3"/><path d="M10 9.6v4.8l4.2-2.4z"/>',
  },
  {
    test: /\.(mp3|wav|flac|ogg|m4a|aac|opus|aiff?)$/i,
    tint: '#ff2d55',
    art: '<path d="M9.4 16.4V6.6l8-1.6v9.6"/><circle cx="7.2" cy="16.8" r="2.2"/><circle cx="15.2" cy="14.8" r="2.2"/>',
  },
  {
    test: /\.(zip|rar|7z|tar|gz|bz2|xz|tgz)$/i,
    tint: '#ff9500',
    art: '<path d="M5.5 4.5h13a1.5 1.5 0 0 1 1.5 1.5v12a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18V6a1.5 1.5 0 0 1 1.5-1.5Z"/><path d="M11 4.5v2m2 0v2m-2 2v2m2 0v2"/><rect x="10.2" y="14.5" width="3.6" height="3.4" rx="1"/>',
  },
  {
    test: /\.pdf$/i,
    tint: '#ff3b30',
    art: '<path d="M6.5 3.5h7L18 8v11.5a1 1 0 0 1-1 1H6.5a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1Z"/><path d="M13.2 3.6V8H18"/><path d="M8.6 16.4c2.4-1 4-3.4 4-5.4 0-.8-.4-1.2-.9-1.2-.6 0-1 .6-.8 1.7.4 2.2 2.2 4.2 4.4 4.6"/>',
  },
  {
    test: /\.(docx?|odt|rtf|pages)$/i,
    tint: '#007aff',
    art: '<path d="M6.5 3.5h7L18 8v11.5a1 1 0 0 1-1 1H6.5a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1Z"/><path d="M13.2 3.6V8H18"/><path d="M8.4 12h7M8.4 15h7M8.4 18h4"/>',
  },
  {
    test: /\.(xlsx?|csv|tsv|ods|numbers)$/i,
    tint: '#34c759',
    art: '<rect x="4" y="4.5" width="16" height="15" rx="2"/><path d="M4 9.4h16M4 14.4h16M9.6 9.4v10.1M14.4 9.4v10.1"/>',
  },
  {
    test: /\.(pptx?|odp|key)$/i,
    tint: '#ff9500',
    art: '<rect x="3.5" y="4.5" width="17" height="11" rx="2"/><path d="M12 15.5v3.4M8.6 19h6.8"/><path d="M7.6 12.4V9m3.4 3.4V7.6m3.4 4.8v-2.2"/>',
  },
  {
    test: /\.(txt|md|log|rtf)$/i,
    tint: '#8e8e93',
    art: '<path d="M6.5 3.5h7L18 8v11.5a1 1 0 0 1-1 1H6.5a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1Z"/><path d="M13.2 3.6V8H18"/><path d="M8.4 12.4h7M8.4 15.4h7M8.4 18.2h3.6"/>',
  },
  {
    test: /\.(js|mjs|ts|tsx|jsx|json|html|css|py|sh|java|go|rs|c|cpp|rb|php|yml|yaml|xml)$/i,
    tint: '#5ac8fa',
    art: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="m9.4 10.4-2.2 1.8 2.2 1.8M14.6 10.4l2.2 1.8-2.2 1.8M12.8 9.4l-1.6 5.6"/>',
  },
];

const GENERIC_FILE = {
  tint: '#8e8e93',
  art: '<path d="M6.5 3.5h7L18 8v11.5a1 1 0 0 1-1 1H6.5a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1Z"/><path d="M13.2 3.6V8H18"/>',
};

const FOLDER_ART = '<path d="M3.2 7.4a2 2 0 0 1 2-2h3.4l1.8 2h6.4a2 2 0 0 1 2 2v7.2a2 2 0 0 1-2 2H5.2a2 2 0 0 1-2-2V7.4Z"/>';

// Telegram знает вид файла и без расширения — этим и пользуемся, когда имя
// ничего не подсказывает. Live Photo рисуем отдельно: это не просто снимок.
const KIND_ART = {
  photo: () => FILE_KINDS[0],
  video: () => FILE_KINDS[1],
  audio: () => FILE_KINDS[2],
  voice: () => FILE_KINDS[2],
  live_photo: () => ({
    tint: '#34c759',
    art: '<rect x="3.5" y="5" width="17" height="14" rx="3"/><circle cx="12" cy="12" r="3.2"/><path d="M12 8.2a3.8 3.8 0 0 1 0 7.6" stroke-dasharray="1.6 2.4"/>',
  }),
};

/** <svg> с обводкой по типу файла; цвет задаётся переменной --tint. */
function fileGlyph(name, { folder = false, kind = null } = {}) {
  const art = folder
    ? { tint: '#007aff', art: FOLDER_ART }
    : FILE_KINDS.find((k) => k.test.test(name)) ?? KIND_ART[kind]?.() ?? GENERIC_FILE;

  const el = document.createElement('span');
  el.className = 'glyph';
  el.style.setProperty('--tint', art.tint);
  el.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${art.art}</svg>`;
  return el;
}

const CREATE_ART = '<path d="M3.4 7.4a2 2 0 0 1 2-2h3.4l1.8 2h6a2 2 0 0 1 2 2v6.2a2 2 0 0 1-2 2H5.4a2 2 0 0 1-2-2V7.4Z"/><path d="M11 10.6v4.2M8.9 12.7h4.2"/>';

function chatSub(chat) {
  return [
    chat.type === 'channel' ? 'канал' : 'группа',
    chat.isForum ? 'с темами' : 'без тем',
  ].join(' · ');
}

/**
 * @param {{busyChatId?:string, currentChatId?:string}} opts
 *   busyChatId — чат соседнего хранилища, его прячем;
 *   currentChatId — чат этого хранилища, его не прячем НИКОГДА.
 *
 * Второе важнее первого: если оба хранилища указывают на один чат, то чат,
 * куда человек уже сложил свой архив, пропадал из собственного выбора — и
 * выглядело это так, будто программа потеряла группу.
 */
async function pickStorageChat({ title, text, busyChatId, currentChatId, createLabel, createSub }) {
  const { chats } = await api('/api/detect-chats', {});
  const mine = currentChatId ? String(currentChatId) : null;

  const free = chats.filter((chat) => {
    const id = String(chat.id);
    if (mine && id === mine) return true;
    return !busyChatId || id !== String(busyChatId);
  });

  const items = [
    ...(createLabel ? [{ id: '__new__', label: createLabel, sub: createSub, art: CREATE_ART }] : []),
    ...free.map((chat) => ({
      id: chat.id,
      label: chat.title,
      sub: String(chat.id) === mine ? `${chatSub(chat)} · выбран сейчас` : chatSub(chat),
      photo: chat.photo ? `/api/chat-photo?file=${encodeURIComponent(chat.photo)}` : null,
      isForum: chat.isForum,
      type: chat.type,
    })),
    // Запасной путь. Telegram показывает группу в списке только вместе
    // со свежим сообщением в ней — прав администратора для этого мало,
    // и без этого пункта готовая группа могла оказаться недостижимой
    {
      id: '__byhand__',
      label: 'Указать группу вручную',
      sub: 'Если нужной нет в списке: по ссылке, @имени или id',
      art: '<circle cx="9.6" cy="9.6" r="5.4"/><path d="m13.8 13.8 4 4"/>',
      tint: '#8e8e93',
    },
  ];

  const picked = await pickFromList({
    title,
    text,
    items,
    empty: 'Пока ничего не вижу.',
  });

  if (picked?.id !== '__byhand__') return picked;
  return addChatByHand();
}

/**
 * Спрашиваем Telegram про конкретную группу. Работает, даже если в ней
 * давно никто не писал: боту достаточно быть там участником.
 */
async function addChatByHand() {
  const ref = await askText({
    title: 'Указать группу вручную',
    text: 'Откройте группу в Telegram, нажмите на любое сообщение в ней → «Копировать ссылку» и вставьте сюда. '
      + 'Подойдёт также @имя группы или её числовой id. Бот должен быть в этой группе.',
    placeholder: 'https://t.me/c/2233445566/12 или @mygroup',
    okText: 'Найти',
  });
  if (!ref) return null;

  const { chat } = await api('/api/add-chat', { ref });
  toast(`Нашлась группа «${chat.title}»`);
  return {
    id: chat.id,
    label: chat.title,
    sub: chatSub(chat),
    isForum: chat.isForum,
    type: chat.type,
  };
}

/* ── экран замка ─────────────────────────────────────────────────────────── */

let lockTarget = null;

let lockField = null;

function showLock({ name, method, pinLength = 4, canCode, label }) {
  if (!$('#modal').hidden) closeModal(null);
  lockTarget = { name, method, pinLength, canCode };
  $('#lockscreen').hidden = false;

  const profile = state?.profiles?.find((p) => p.name === name);
  const title = label || profile?.displayName || (name === 'default' ? 'Основной' : name);

  avatarStyle($('#lockAvatar'), { name, hasAvatar: profile?.hasAvatar ?? false, letter: title });
  $('#lockTitle').textContent = title;
  $('#lockSub').textContent = method === 'telegram'
    ? 'Нажмите «Прислать код» — он придёт вам в Telegram'
    : method === 'password' ? 'Введите пароль' : 'Введите PIN';

  const field = $('#lockField');
  field.innerHTML = '';

  if (method === 'password') {
    const input = document.createElement('input');
    input.type = 'password';
    input.placeholder = 'Пароль';
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') guard(null, submitUnlock); });
    field.append(input);
    lockField = { value: () => input.value.trim(), clear: () => { input.value = ''; input.focus(); }, focus: () => input.focus() };
  } else {
    // PIN и код из Telegram вводим по одной цифре
    const length = method === 'telegram' ? 6 : pinLength;
    const pin = buildPinField(field, length, () => setTimeout(() => guard(null, submitUnlock), 120));
    lockField = { ...pin, focus: () => pin.cells[0].focus() };
  }

  $('#lockCode').hidden = !(canCode || method === 'telegram');
  $('#lockNote').textContent = method === 'telegram' ? '' : 'Забыли? Можно войти по коду из Telegram';

  renderLockProfiles(name);
  setTimeout(() => lockField.focus(), 60);
}

/**
 * Рядом с полем ввода — остальные профили. Закрыли свой и хотите зайти в чужой
 * или завести новый: не нужно сначала открывать закрытый.
 */
function renderLockProfiles(current) {
  const box = $('#lockOthers');
  const list = $('#lockProfiles');
  list.innerHTML = '';

  const others = (state?.profiles ?? []).filter((p) => p.name !== current);
  box.hidden = false;
  $('#lockSepText').textContent = others.length ? 'или войдите в другой профиль' : 'или заведите ещё один профиль';

  for (const p of others) {
    const label = p.displayName || (p.name === 'default' ? 'Основной' : p.name);
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.className = 'account';

    const avatar = document.createElement('span');
    avatar.className = 'account-avatar';
    avatarStyle(avatar, { name: p.name, hasAvatar: p.hasAvatar, letter: label });

    const text = document.createElement('span');
    text.className = 'account-text';
    const title = document.createElement('b');
    title.textContent = label;
    const sub = document.createElement('small');
    if (p.lock !== 'none') sub.append(lockGlyph(p.locked));
    sub.append(p.lock === 'none' ? 'открыт' : p.locked ? 'спросит код' : 'открыт');
    text.append(title, sub);

    btn.append(avatar, text);
    btn.addEventListener('click', () => guard(btn, () => switchFromLock(p, label)));
    li.append(btn);
    list.append(li);
  }
}

/** Переход в другой профиль прямо с экрана замка. */
async function switchFromLock(profile, label) {
  const res = await api('/api/profiles/switch', { name: profile.name });
  if (res.needsUnlock) {
    // У соседа тоже замок — просто перерисовываем экран под него
    showLock({
      name: res.name,
      method: res.method,
      pinLength: res.pinLength,
      canCode: res.canCode,
      label,
    });
    return;
  }

  state = res;
  hideLock();
  archiveOffset = 0;
  profileData = null;
  await refresh();
  toast(`Профиль: ${label}`);
  show('archive');
}

function hideLock() {
  lockTarget = null;
  lockField = null;
  $('#lockscreen').hidden = true;
}

async function submitUnlock() {
  const value = lockField?.value() ?? '';
  if (!value) throw new Error('Введите код');

  const body = lockTarget.method === 'telegram' || lockTarget.codeSent
    ? { name: lockTarget.name, code: value }
    : { name: lockTarget.name, secret: value };

  try {
    state = await api('/api/profiles/unlock', body);
  } catch (err) {
    // Неверный код: тряхнём поле и дадим ввести заново
    const wrap = $('#lockField .pin');
    if (wrap) {
      wrap.classList.add('shake');
      setTimeout(() => wrap.classList.remove('shake'), 400);
    }
    lockField.clear();
    throw err;
  }

  hideLock();
  await refresh();
  toast('Добро пожаловать');
  show('archive');
}

$('#lockNewProfile').addEventListener('click', (e) => guard(e.target, async () => {
  const name = await askText({
    title: 'Новый профиль',
    text: 'У него будут свои бот, группа, аккаунт и архив — от других профилей он полностью отделён.',
    placeholder: 'Например, Маша',
    okText: 'Создать',
  });
  if (!name) return;

  const { profiles } = await api('/api/profiles/create', { name });
  state = { ...state, profiles: profiles ?? state.profiles };
  await switchFromLock({ name, lock: 'none', locked: false }, name);
  toast(`Профиль «${name}» создан — настройте его с первого шага`);
  show('bot');
}));

$('#lockUnlock').addEventListener('click', (e) => guard(e.target, submitUnlock));

$('#lockCode').addEventListener('click', (e) => guard(e.target, async () => {
  const res = await api('/api/profiles/request-code', { name: lockTarget.name });
  lockTarget.codeSent = true;
  showLock({ ...lockTarget, method: 'telegram', label: $('#lockTitle').textContent });
  lockTarget.codeSent = true;
  $('#lockSub').textContent = 'Введите код из Telegram';
  $('#lockNote').textContent = `Код отправлен (${res.sentTo}), действует 5 минут`;
  toast('Код отправлен в Telegram');
}));

/* ── база отправленного ──────────────────────────────────────────────────── */

let archiveOffset = 0;
let libraryRequest = 0;

function openLibraryItem(item) {
  const url = `/api/archive/file?id=${item.id}`;
  return openModal({
    title: item.name,
    text: humanSize(item.size),
    okText: '',
    cancelText: 'Закрыть',
    build(body) {
      const image = /\.(jpe?g|png|webp|gif|avif)$/i.test(item.name);
      const video = /\.(mp4|webm)$/i.test(item.name);
      if ((image || video) && item.size <= 20 * 1024 * 1024) {
        const media = document.createElement(image ? 'img' : 'video');
        media.className = 'library-preview';
        if (image) media.alt = item.name;
        else media.controls = true;
        media.addEventListener('error', () => {
          const note = document.createElement('p');
          note.className = 'hint';
          note.textContent = 'Предпросмотр недоступен. Попробуйте скачать оригинал или открыть файл в Telegram.';
          media.replaceWith(note);
        });
        media.src = `${url}&view=1`;
        body.append(media);
      }
      const actions = document.createElement('div');
      actions.className = 'btn-row';
      for (const [link, label] of [[url, 'Скачать оригинал'], [item.link, 'Открыть в Telegram']]) {
        if (!link) continue;
        const button = document.createElement('a');
        button.className = label === 'Скачать оригинал' ? 'btn btn-primary' : 'btn';
        button.href = link;
        button.target = '_blank';
        button.rel = 'noopener';
        button.textContent = label;
        actions.append(button);
      }
      body.append(actions);
    },
  });
}

async function loadArchive({ append = false } = {}) {
  const sequence = ++libraryRequest;
  const profile = state?.profile;
  const chat = state?.settings.chatId;
  const query = $('#archiveSearch').value.trim();
  const page = await api('/api/archive/rows', {
    library: true, status: 'sent', query, offset: append ? archiveOffset : 0, limit: 50,
  });
  if (sequence !== libraryRequest || profile !== state?.profile || chat !== state?.settings.chatId) return;

  const box = $('#archiveRows');
  if (!append) box.replaceChildren();
  for (const item of page.rows) {
    const row = document.createElement('div');
    row.className = 'row task-row';
    row.innerHTML = '<div class="row-label"><b></b><small></small></div>';
    row.querySelector('b').textContent = item.name;
    const date = item.taken_at ? new Date(item.taken_at).toLocaleDateString('ru-RU') + ' · ' : '';
    row.querySelector('small').textContent = date + humanSize(item.size);
    const open = document.createElement('button');
    open.className = 'btn';
    open.textContent = 'Открыть';
    open.setAttribute('aria-label', `Открыть ${item.name}`);
    open.addEventListener('click', () => openLibraryItem(item));
    row.append(open);
    box.append(row);
  }

  archiveOffset = page.offset + page.rows.length;
  $('#libraryPending').hidden = !page.pending;
  $('#libraryTools').hidden = !query && !page.total;
  $('#openExistingLibrary').textContent = page.total ? 'Скачать медиатеку' : 'Открыть существующую медиатеку';
  $('#archiveMoreRow').hidden = !page.total;
  $('#archiveMore').hidden = archiveOffset >= page.total;
  $('#archiveCounter').textContent = `${archiveOffset} из ${page.total}`;
  $('#libraryHint').textContent = query
    ? (page.total ? `Найдено файлов: ${page.total}` : 'По этому имени ничего не найдено.')
    : page.total
      ? `В медиатеке файлов: ${page.total}. Чтобы посмотреть снимок, нажмите «Открыть».`
      : 'Здесь будут ваши фото и видео. Добавьте папку или откройте медиатеку, которую уже сохранили в Telegram.';
}

async function loadRestoreCount() {
  const result = await api('/api/archive/library');
  restoreArchiveCount = result.count;
  renderRestore(lastJob ?? {});
}

$('#syncLibrary').addEventListener('click', (e) => guard(e.currentTarget, async () => {
  const result = await api('/api/archive/sync', {});
  if (result.pinned) {
    await loadArchive();
    toast('Медиатека синхронизирована');
  } else {
    $('#libraryPendingText').textContent = 'Дайте боту право закреплять сообщения и повторите синхронизацию.';
  }
}));

let searchTimer = null;
$('#archiveSearch').addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => guard(null, loadArchive), 300);
});
$('#archiveMore').addEventListener('click', (e) => guard(e.currentTarget, () => loadArchive({ append: true })));

/* ── загрузка с телефона или диска ───────────────────────────────────────── */

let restoreArchiveCount = null;

function renderRestore(job) {
  const settings = state?.settings ?? {};
  const configured = Boolean(settings.chatId);
  const hasFiles = restoreArchiveCount > 0;
  const needsBot = !settings.botTokenSet && (!configured || !hasFiles);
  const active = job.mode === 'restore' || job.finished === 'restore';
  const result = active ? job.result : null;
  $('#restoreBot').hidden = !needsBot;
  $('#restoreChat').hidden = configured || needsBot;
  $('#restoreFiles').hidden = !configured || !hasFiles;
  $('#restoreFolderHint').hidden = $('#restoreFiles').hidden;
  $('#loadBackupIndex').hidden = !configured || hasFiles || needsBot;
  $('#restoreByMessage').hidden = !configured;
  for (const id of ['restoreFiles', 'loadBackupIndex', 'loadBackupMessage', 'restoreSearchAgain', 'restoreChangeChat']) {
    $('#' + id).disabled = Boolean(job.running);
  }

  const chatName = settings.chats?.[String(settings.chatId)]?.title || settings.chatTitle || settings.chatId;
  let hint = 'Выберите чат Telegram, в котором раньше сохранили копию.';
  if (needsBot) {
    hint = 'Подключите того же бота, через которого создавали копию.';
  } else if (configured && hasFiles) {
    hint = `Копия найдена в чате «${chatName}». Выберите папку для скачивания.`;
  } else if (configured) {
    hint = `Поищем список файлов в чате «${chatName}».`;
  }
  $('#restoreHint').textContent = hint;
  const status = $('#restoreStatus');
  if (active) {
    status.hidden = false;
    status.textContent = job.problem ?? (result
      ? `${job.running ? 'Скачиваем файлы. ' : ''}Восстановлено: ${result.restored} из ${result.total}. Уже были в папке: ${result.existing}. Ошибки: ${result.failed}. Папка: ${result.destination}`
      : 'Готовим восстановление…');
  }
  const issues = active ? (job.lines ?? []).filter((line) => line.level === 'error') : [];
  $('#restoreIssues').hidden = !issues.length;
  $('#restoreIssueList').replaceChildren(...issues.map(({ text }) => {
    const item = document.createElement('li');
    item.textContent = text;
    return item;
  }));
}

/** Текст лога целиком — его копируют, чтобы прислать или разобраться позже. */
let lastLogLines = [];

function renderLog(lines) {
  const box = $('#log');
  lastLogLines = lines.map((l) => (typeof l === 'string' ? l : `${logTime(l.at)} ${l.text}`));

  $('#logTools').hidden = !lines.length;
  box.hidden = !lines.length;
  if (!lines.length) return;

  // Прокручиваем к концу, только если человек и так смотрел конец:
  // иначе он не сможет разглядеть строку с ошибкой выше.
  const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 40;

  box.innerHTML = '';
  const onlyProblems = $('#logOnlyProblems')?.checked;
  for (const line of lines) {
    const entry = typeof line === 'string' ? { level: 'info', text: line } : line;
    if (onlyProblems && entry.level !== 'warn' && entry.level !== 'error') continue;

    const row = document.createElement('div');
    row.className = `log-line log-${entry.level ?? 'info'}`;
    if (entry.at) {
      const time = document.createElement('span');
      time.className = 'log-time';
      time.textContent = logTime(entry.at);
      row.append(time);
    }
    const text = document.createElement('span');
    text.textContent = entry.text;
    row.append(text);
    box.append(row);
  }

  if (atBottom) box.scrollTop = box.scrollHeight;
}

const logTime = (ms) => new Date(ms).toLocaleTimeString('ru-RU', { hour12: false });

function renderJob(job) {
  const running = job.running;
  const hasScan = job.finished === 'scan' && !job.problem && job.summary?.count > 0;
  const scanReady = Boolean(job.preview && (hasScan || job.finished === 'send'));
  const sendResult = job.finished === 'send' ? job.result : null;
  const settings = state?.settings ?? {};
  const canSend = Boolean(settings.chatId && settings.botTokenSet);
  const destination = settings.chats?.[String(settings.chatId)]?.title || settings.chatId;
  $('#backupDestination').textContent = destination ? `Чат назначения: ${destination}` : 'Чат назначения ещё не выбран.';
  const repeat = Boolean(sendResult && (sendResult.failed || sendResult.skipped || sendResult.processed < sendResult.total));
  const showSend = !running && canSend && scanReady;
  $('#backupBot').hidden = Boolean(running || !paths.length || settings.botTokenSet);
  $('#backupChat').hidden = Boolean(running || !paths.length || settings.chatId || !$('#backupBot').hidden);
  $('#doScan').classList.toggle('btn-primary', !showSend || !repeat);
  $('#doScan').hidden = !canSend || !paths.length || Boolean(showSend && !sendResult);
  $('#doScan').disabled = Boolean(running);
  $('#doSend').hidden = !showSend || Boolean(sendResult && !repeat);
  $('#doSend').textContent = repeat ? 'Повторить отправку' : 'Загрузить оригиналы';
  $('#goRestore').hidden = !sendResult || !(sendResult.sent || sendResult.duplicates);
  const catalog = job.finished === 'send' ? job.catalog : null;
  $('#backupIndex').hidden = !catalog;
  $('#saveBackupIndex').hidden = Boolean(catalog?.pinned);
  if (catalog) {
    $('#backupIndexResult').textContent = catalog.pinned
      ? 'Медиатека синхронизирована с Telegram.'
      : catalog.problem
        ? `Файлы загружены, но медиатека ещё не синхронизирована: ${catalog.problem}`
        : 'Файлы загружены. Разрешите боту закреплять сообщения в чате и повторите синхронизацию.';
  }
  let instructions = 'Проверьте папки, чтобы увидеть количество файлов и общий объём.';
  if (running && job.mode !== 'restore') {
    instructions = 'Идёт обработка файлов. Ниже появится результат.';
  } else if (!paths.length) {
    instructions = 'Добавьте папку с фото и видео.';
  } else if (sendResult) {
    instructions = 'Проверьте результат загрузки.';
  } else if (job.finished === 'scan' && !job.problem && job.summary?.count === 0) {
    instructions = 'В выбранных папках нет фото и видео. Выберите другие папки или проверьте диск.';
  } else if (!canSend) {
    instructions = settings.botTokenSet ? 'Выберите приватный чат для хранения фото.' : 'Подключите бота Telegram, чтобы загружать фото.';
  } else if (showSend) {
    instructions = 'Оригиналы будут загружены без сжатия.';
  }
  $('#backupNext').textContent = instructions;
  $('#backupResult').hidden = !sendResult;
  if (sendResult) {
    const remaining = sendResult.total - sendResult.processed;
    const counts = `Сохранено: ${sendResult.sent}. Уже были в архиве: ${sendResult.duplicates}. Пропущено: ${sendResult.skipped ?? 0}. Ошибки: ${sendResult.failed}. Не обработано: ${remaining}.`;
    $('#backupResult').textContent = sendResult.stopped ? `Отправка остановлена. ${counts}` : counts;
  }
  renderRestore(job);
  $('#doStop').hidden = !(running && job.mode === 'send' && job.send?.running);
  renderLog(job.lines ?? []);

  const s = job.send ?? {};
  const sending = job.mode === 'send' && s.running && s.total;
  $('#progressWrap').hidden = !sending;
  if (sending) {
    $('#progressBar').style.width = `${Math.round((s.processed / s.total) * 100)}%`;
  }

  $('#scanResult').hidden = !job.summary;
  if (job.summary) {
    const b = job.summary;
    $('#scanResult').hidden = false;
    $('#scanResult').innerHTML = `
      <div class="stat"><b>${b.count}</b><small>найдено файлов</small></div>
      <div class="stat"><b>${humanSize(b.bytes)}</b><small>общий объём</small></div>
      <div class="stat"><b>${b.photos} / ${b.videos}</b><small>фото / видео</small></div>
      <div class="stat"><b>${b.big ?? 0}</b><small>крупнее 50 МБ</small></div>` +
      // Нечитаемое прячем, когда его нет, и показываем красным, когда есть
      (b.unreadable
        ? `<div class="stat wide bad"><b>${b.unreadable}</b><small>не прочиталось с диска — в архив не попадут, подробности в логе</small></div>`
        : '');
  }

  const sample = job.summary?.sample ?? [];
  $('#scanFiles').hidden = !sample.length;
  if (sample.length) {
    $('#scanFilesLabel').textContent = sample.length < job.summary.count
      ? `Первые ${sample.length} из ${job.summary.count} файлов`
      : 'Найденные файлы';
    $('#scanFileList').replaceChildren(...sample.map((name) => {
      const item = document.createElement('li');
      item.textContent = name;
      return item;
    }));
  }

  // Ошибка целиком остаётся на виду: тост исчезает, а разбираться надо по ней
  $('#jobError').hidden = !job.problem || job.finished === 'restore';
  if (job.problem) $('#jobErrorText').textContent = job.problem;

  if (!running && poller) {
    clearInterval(poller);
    poller = null;
    const failed = sendResult?.failed ?? 0;
    if (job.problem) toast('Не получилось — подробности ниже', true);
    else if (failed) toast(`Отправка закончена, но ${failed} не ушло — причина в логе`, true);
    else if (job.finished === 'send') toast(sendResult?.stopped ? 'Отправка остановлена' : 'Результат отправки готов');
    else if (job.finished === 'scan') toast('Готово — смотрите, что нашлось');
  }
}

$('#logCopy').addEventListener('click', (e) => guard(e.target, async () => {
  await navigator.clipboard.writeText(lastLogLines.join('\n'));
  toast('Лог скопирован');
}));

$('#logOnlyProblems').addEventListener('change', () => renderLog(lastJob?.lines ?? []));

let lastJob = null;

function startPolling() {
  clearInterval(poller);
  poller = setInterval(async () => {
    try {
      lastJob = await api('/api/job');
      renderJob(lastJob);
    } catch {
      /* подождём следующего тика */
    }
  }, 1200);
}

$('#doScan').addEventListener('click', (e) => guard(e.target, async () => {
  await api('/api/scan', { originals: true });
  toast('Считаю файлы — это может занять пару минут');
  startPolling();
}));

$('#doSend').addEventListener('click', (e) => guard(e.target, async () => {
  await api('/api/send', { cloud: true, preview: lastJob?.preview });
  toast('Отправка началась. Можно закрыть вкладку — программа продолжит');
  startPolling();
}));

$('#saveBackupIndex').addEventListener('click', (e) => guard(e.currentTarget, async () => {
  const { rows, pinned, messageId } = await api('/api/archive/sync', {});
  $('#saveBackupIndex').hidden = pinned;
  $('#backupIndexResult').textContent = pinned
    ? `Список сохранён и закреплён. Файлов в списке: ${rows}.`
    : `Список сохранён в сообщении №${messageId}. Закрепите его в чате, чтобы программа могла найти его автоматически.`;
}));

async function loadBackupIndex(messageId) {
  const status = $('#restoreStatus');
  status.hidden = false;
  status.textContent = 'Ищем список файлов в Telegram…';
  try {
    const { total } = await api('/api/sync/pull', { storage: 'photos', messageId });
    await loadRestoreCount();
    status.textContent = total ? `В медиатеке файлов: ${total}.` : 'В медиатеке пока нет файлов.';
    if (total) show('archive');
  } catch (err) {
    status.textContent = err.message;
    $('#restoreByMessage').open = true;
  }
}

async function chooseRestoreChat() {
  const picked = await pickStorageChat({
    title: 'Где хранится копия',
    text: 'Выберите чат, в который раньше отправляли фото и видео.',
    currentChatId: state?.settings.chatId,
  });
  if (!picked) return;
  await api('/api/settings', { TELEGRAM_CHAT_ID: picked.id });
  await refresh();
  await loadBackupIndex();
}

$('#restoreBot').addEventListener('click', () => openSetup('bot', 'restore'));
for (const id of ['restoreChat', 'restoreChangeChat']) {
  $('#' + id).addEventListener('click', (e) => guard(e.currentTarget, chooseRestoreChat));
}
for (const id of ['loadBackupIndex', 'restoreSearchAgain']) {
  $('#' + id).addEventListener('click', (e) => guard(e.currentTarget, () => loadBackupIndex()));
}
$('#loadBackupMessage').addEventListener('click', (e) => guard(e.currentTarget, async () => {
  const id = $('#restoreMessage').valueAsNumber;
  if (!Number.isSafeInteger(id) || id < 1) throw new Error('Введите номер сообщения из Telegram');
  await loadBackupIndex(id);
}));
$('#restoreFiles').addEventListener('click', (e) => guard(e.currentTarget, async () => {
  const destination = await pickDirectory({ restore: true });
  if (!destination) return;
  await api('/api/archive/restore', { destination });
  startPolling();
}));

$('#doStop').addEventListener('click', (e) => guard(e.target, async () => {
  await api('/api/stop', {});
  toast('Остановлюсь после текущего файла');
}));

/* ── старт ───────────────────────────────────────────────────────────────── */

refresh()
  .then(async () => {
    if (state.locked) {
      const me = state.profiles.find((p) => p.active);
      showLock({ name: state.profile, method: me?.lock ?? 'pin', pinLength: me?.pinLength ?? 4, canCode: true, label: me?.displayName });
      return null;
    }
    show('archive');
    return api('/api/job').then((j) => { lastJob = j; renderJob(j); if (j.running) startPolling(); }).catch(() => {});
  })
  .catch((err) => toast(err.message, true));
