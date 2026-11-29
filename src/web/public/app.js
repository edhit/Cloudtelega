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

/* ── меню по правой кнопке ───────────────────────────────────────────────── */

const CTX_ART = {
  download: '<path d="M11 3.6v10.8"/><path d="m6.8 10.2 4.2 4.2 4.2-4.2"/><path d="M4.4 16.4v1.2a1.6 1.6 0 0 0 1.6 1.6h10a1.6 1.6 0 0 0 1.6-1.6v-1.2"/>',
  note: '<path d="M4.6 17.4h3.2l8-8a2.1 2.1 0 0 0-3-3l-8 8v3Z"/><path d="M13.4 5.6l3 3"/>',
  move: '<path d="M3.4 7.4a2 2 0 0 1 2-2h3.4l1.8 2h6a2 2 0 0 1 2 2v6.2a2 2 0 0 1-2 2H5.4a2 2 0 0 1-2-2V7.4Z"/><path d="M8.6 12.4h5"/><path d="m11.6 10.4 2 2-2 2"/>',
  open: '<path d="M9.4 4.6H5.6a1.6 1.6 0 0 0-1.6 1.6v10a1.6 1.6 0 0 0 1.6 1.6h10a1.6 1.6 0 0 0 1.6-1.6v-3.8"/><path d="M13 4h5v5"/><path d="m10.2 11.8 7.4-7.4"/>',
  folder: '<path d="M3.4 7.4a2 2 0 0 1 2-2h3.4l1.8 2h6a2 2 0 0 1 2 2v6.2a2 2 0 0 1-2 2H5.4a2 2 0 0 1-2-2V7.4Z"/>',
  share: '<path d="M11 14.4V3.8"/><path d="m7.2 7.2 3.8-3.4 3.8 3.4"/><path d="M4.4 12.4v4a1.8 1.8 0 0 0 1.8 1.8h9.6a1.8 1.8 0 0 0 1.8-1.8v-4"/>',
  rename: '<path d="M4.6 17.4h3.2l8-8a2.1 2.1 0 0 0-3-3l-8 8v3Z"/><path d="M13.4 5.6l3 3"/><path d="M4.6 19.6h12.8"/>',
  sort: '<path d="M6.4 4.6v12.8"/><path d="m3.6 7.4 2.8-2.8 2.8 2.8"/><path d="M12.2 6.4h6.2"/><path d="M12.2 11h4.4"/><path d="M12.2 15.6h2.6"/>',
  trash: '<path d="M4.6 6.4h12.8"/><path d="M8.6 6.4V4.8h4.8v1.6"/><path d="m6.2 6.4.8 10.2a1.6 1.6 0 0 0 1.6 1.4h4.8a1.6 1.6 0 0 0 1.6-1.4l.8-10.2"/>',
};

let ctxClose = null;

/**
 * Показывает меню у курсора. Пункт — { label, art, danger, run }.
 * Разделитель — строка 'sep'.
 */
function openContextMenu(event, { title, items }) {
  event.preventDefault();
  closeContextMenu();

  const menu = $('#ctxMenu');
  menu.innerHTML = '';
  menu.hidden = false;

  if (title) {
    const head = document.createElement('span');
    head.className = 'ctx-title';
    head.textContent = title;
    menu.append(head);
  }

  for (const item of items) {
    if (item === 'sep') {
      menu.append(document.createElement('hr'));
      continue;
    }
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('role', 'menuitem');
    if (item.danger) btn.classList.add('danger');
    btn.innerHTML = `<svg viewBox="0 0 22 22" aria-hidden="true">${item.art ?? ''}</svg>`;
    btn.append(item.label);
    btn.addEventListener('click', () => {
      closeContextMenu();
      guard(null, item.run);
    });
    menu.append(btn);
  }

  // Ставим у курсора, но не даём вылезти за край окна
  const { innerWidth: w, innerHeight: h } = window;
  const box = menu.getBoundingClientRect();
  menu.style.left = `${Math.min(event.clientX, w - box.width - 8)}px`;
  menu.style.top = `${Math.min(event.clientY, h - box.height - 8)}px`;

  const away = (e) => { if (!menu.contains(e.target)) closeContextMenu(); };
  const key = (e) => { if (e.key === 'Escape') closeContextMenu(); };
  setTimeout(() => {
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', key);
    window.addEventListener('scroll', closeContextMenu, true);
  }, 0);

  ctxClose = () => {
    document.removeEventListener('mousedown', away);
    document.removeEventListener('keydown', key);
    window.removeEventListener('scroll', closeContextMenu, true);
    menu.hidden = true;
    ctxClose = null;
  };
}

function closeContextMenu() {
  ctxClose?.();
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
  archive: () => loadArchive(),
  home: () => loadHome(),
  drive: () => loadDrive(),
  access: () => loadAccess(),
  sync: () => loadSync(),
  profile: () => loadProfile(),
  folders: () => loadDevices(),
  finish: () => runChecks(),
  chat: () => updateCreateAvailability(),
  prefs: () => renderPreview(),
};

/**
 * Порядок первой настройки — один список на всю программу. По нему и список
 * дел на главной, и кнопка «Дальше» внизу страницы: раньше «дальше» были
 * разбросаны по страницам, и после перегруппировки во вкладки цепочка
 * порвалась — с настроек фотоархива не вело никуда.
 */
const SETUP = [
  {
    pane: 'bot',
    title: 'Бот',
    about: 'От его имени уходят файлы',
    go: 'Подключить',
    done: () => Boolean(state?.settings.botTokenSet),
    what: () => (state?.bot?.running ? 'подключён, на связи' : 'подключён'),
  },
  {
    pane: 'chat',
    title: 'Куда складывать снимки',
    about: 'Приватная группа в Telegram — ваш архив',
    go: 'Выбрать',
    done: () => Boolean(state?.settings.chatId),
    // Пустое название — не «нет названия», а «не успели узнать»: ?? тут
    // не спасает, пустая строка пройдёт мимо него
    what: () => state?.settings.chats?.[String(state.settings.chatId)]?.title || 'группа выбрана',
  },
  {
    pane: 'folders',
    title: 'Откуда брать файлы',
    about: 'Папки с фото на этом компьютере или на телефоне',
    go: 'Указать',
    done: () => (state?.settings.scanPaths?.length ?? 0) > 0,
    what: () => {
      const n = state.settings.scanPaths.length;
      return `${n} ${plural(n, 'папка', 'папки', 'папок')}`;
    },
  },
  {
    pane: 'account',
    title: 'Вход в аккаунт',
    about: 'Нужен для больших файлов и скачивания вложений, которые бот не может скачать',
    go: 'Войти',
    optional: true,
    done: () => Boolean(state?.settings.sessionSet),
    what: () => 'вход выполнен',
  },
];

/** Первый невыполненный шаг — на него и зовём. */
const nextStep = () => SETUP.find((step) => !step.done());

/**
 * Кнопка «Дальше» внизу страницы — пока настройка не закончена. Потом это
 * просто мусор: человек ходит по вкладкам сам, и звать его некуда.
 */
function stepLinks(panes) {
  const row = $('#stepNext');
  const here = SETUP.findIndex((step) => panes.includes(step.pane));
  const next = here < 0 ? null
    : SETUP.find((step) => !step.done() && !step.optional) ?? { pane: 'finish', title: 'Создать копию' };

  // Зовём дальше только когда с этим шагом покончено: торопить человека
  // с недоделанного шага — значит гонять его туда-обратно
  const ready = here >= 0 && SETUP[here].done();
  row.hidden = !next || !ready || panes.includes('finish');
  if (row.hidden) return;

  // «Настройки» — это настройки чего? Если шаг в другом разделе, называем его
  const to = PANE_OWNER.get(next.pane);
  const app = to ? SECTIONS.find((sec) => sec.id === to) : null;
  const tab = tabOf(next.pane, to ?? openStorage);
  $('#stepNextBtn').textContent = app && to !== PANE_OWNER.get(panes[0])
    ? `Дальше: ${app.title} · ${tab?.label ?? next.title} →`
    : `Дальше: ${next.title.toLowerCase()} →`;
  $('#stepNextBtn').onclick = () => show(next.pane);
}

function show(pane) {
  if (pane !== 'bot') connectingRestoreBot = false;
  $('#restoreBotHint').hidden = !connectingRestoreBot;
  // Пункт меню может указывать на раздел, а не на страницу: у раздела своей
  // страницы нет, открываем его первую вкладку
  const section = SECTIONS.find((sec) => sec.id === pane && !document.getElementById(`pane-${pane}`));
  if (section) return show(section.tabs[0].panes[0]);

  // Вкладка может показывать несколько страниц подряд: «выбрать папки»
  // и «отправить» — один разговор, разрывать его вкладкой незачем
  const panes = tabOf(pane)?.panes ?? [pane];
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
  renderStorageHead(pane);

  // В боковом меню подсвечивается хранилище, а не отдельная вкладка внутри него
  const navPane = PANE_OWNER.get(pane) ?? (SHARED_PANES.has(pane) ? openStorage : pane);
  $$('#nav button, #navExtra button, #navApps button, #navHome button').forEach((b) =>
    b.setAttribute('aria-current', String(b.dataset.pane === navPane)));
  window.scrollTo({ top: 0, behavior: 'smooth' });

  for (const id of panes) PANE_LOAD[id]?.();
}

$$('#nav button[data-pane], #navExtra button[data-pane]').forEach((b) =>
  b.addEventListener('click', () => show(b.dataset.pane)));
$$('[data-go]').forEach((b) => b.addEventListener('click', () => show(b.dataset.go)));



/** Правильное окончание: 1 файл, 2 файла, 5 файлов. */
function plural(n, one, few, many) {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

/* ── приложения сервиса ──────────────────────────────────────────────────── */

/**
 * Реестр приложений. Добавить новый раздел — добавить сюда запись:
 * из неё строятся и плитки на главной, и пункты бокового меню.
 * ready() решает, настроено ли приложение, stat() — что написать на плитке.
 */
const APPS = [
  {
    id: 'drive',
    title: 'Диск',
    about: 'Любые файлы: документы, архивы, музыка. Папками и с поиском.',
    tint: '#007aff',
    icon: '<path d="M6.6 17.4a3.9 3.9 0 0 1-.4-7.8 4.9 4.9 0 0 1 9.4-1.2 3.5 3.5 0 0 1 .3 7H6.6Z"/><path d="M11 14.4V9.6"/><path d="m8.9 11.5 2.1-2 2.1 2"/>',
    // Чат хранилища: диску можно отвести свой, иначе он делит чат со снимками
    chat: () => state?.settings.driveChatId || state?.settings.chatId,
    tabs: [
      { panes: ['drive'], label: 'Файлы' },
      { panes: ['access'], label: 'Доступ' },
      { panes: ['drive-prefs', 'sync'], label: 'Настройки' },
    ],
    ready: () => Boolean(state?.settings.driveChatId || state?.settings.chatId),
    stat: () => (home?.drive?.files ? `${home.drive.files} файлов · ${humanSize(home.drive.bytes)}` : 'Пусто — перетащите файлы'),
  },
  {
    id: 'archive',
    title: 'Фотоархив',
    about: 'Снимки с телефона и дисков — по годам, без повторов.',
    tint: '#34c759',
    icon: '<rect x="3" y="5.6" width="16" height="11.4" rx="2.4"/><circle cx="11" cy="11.3" r="3"/><path d="M7.4 5.6l1-1.8h5.2l1 1.8"/>',
    chat: () => state?.settings.chatId,
    /*
     * Вкладок было семь, и три из них — настройки вперемешку с содержимым.
     * Теперь четыре, по одному вопросу на каждую: что внутри, как положить,
     * кого пускаю, как это устроено. Страницы при этом прежние — вкладка
     * просто показывает их подряд, потому что «выбрать папки» и «отправить» —
     * это один разговор, а не два.
     */
    tabs: [
      { panes: ['archive'], label: 'Снимки и восстановление' },
      { panes: ['folders', 'finish'], label: 'Создать копию' },
      { panes: ['access'], label: 'Доступ' },
      { panes: ['chat', 'prefs', 'sync'], label: 'Настройки' },
    ],
    ready: () => Boolean(state?.settings.chatId),
    stat: () => (home?.photos?.n ? `${home.photos.n} снимков · ${humanSize(home.photos.bytes)}` : 'Пока пусто'),
  },
];

/* ── хранилища и их вкладки ──────────────────────────────────────────────── */

// Какая панель какому хранилищу принадлежит. Панель доступа общая: она
// показывает то хранилище, которое сейчас открыто.
const SECTIONS = APPS;

const SHARED_PANES = new Set(['access', 'sync']);

// Какому разделу принадлежит страница. Общие — «Доступ» и «Общий список» —
// не принадлежат никому: их показывает то хранилище, что открыто сейчас
const PANE_OWNER = new Map();
for (const app of SECTIONS) {
  for (const tab of app.tabs) {
    for (const pane of tab.panes) {
      if (!SHARED_PANES.has(pane)) PANE_OWNER.set(pane, app.id);
    }
  }
}

let openStorage = 'drive';

const storageById = (id) => SECTIONS.find((a) => a.id === id);

/**
 * Вкладка, которая показывает эту страницу.
 *
 * Одной карты «страница → вкладка» тут мало, и это стоило неприятного бага:
 * «Доступ» и «Общий список» есть у обоих хранилищ, карта хранила ту вкладку,
 * что записана последней, и диск по «Настройкам» открывал настройки
 * фотоархива — «куда складывать снимки» под заголовком «Диск». Поэтому
 * спрашиваем всегда у конкретного хранилища, начиная с открытого.
 */
function tabOf(pane, appId = openStorage) {
  const own = storageById(appId)?.tabs.find((t) => t.panes.includes(pane));
  if (own) return own;
  // Страница не из этого хранилища — значит, идём к тому, чья она
  for (const app of SECTIONS) {
    const tab = app.tabs.find((t) => t.panes.includes(pane));
    if (tab) return tab;
  }
  return null;
}

/** Чат открытого сейчас хранилища — по нему спрашиваем и раздаём доступ. */
function activeStorageChat() {
  return storageById(openStorage)?.chat() ?? null;
}

/** Шапка хранилища: значок, название, чат и вкладки. */
function renderStorageHead(pane) {
  const owner = PANE_OWNER.get(pane) ?? (SHARED_PANES.has(pane) ? openStorage : null);
  const head = $('#storageHead');
  if (!owner) {
    head.hidden = true;
    // Полосу чистим, а не просто прячем: иначе на «Боте» в ней продолжают
    // висеть вкладки фотоархива — невидимые, но живые
    $('#storageTabs').innerHTML = '';
    return;
  }

  // Вкладки доступа и общего списка показываем только у хранилищ:
  // у настройки своего чата нет, и пускать в неё некого
  if (SHARED_PANES.has(pane) && !storageById(openStorage)?.chat) return;

  openStorage = owner;
  const app = storageById(owner);
  head.hidden = false;

  $('#storageIcon').style.setProperty('--tint', app.tint);
  $('#storageIcon').innerHTML = `<svg viewBox="0 0 22 22" aria-hidden="true">${app.icon}</svg>`;
  $('#storageName').textContent = app.title;

  const tabs = $('#storageTabs');
  tabs.innerHTML = '';
  const here = tabOf(pane, owner);
  for (const tab of app.tabs) {
    const btn = document.createElement('button');
    btn.textContent = tab.label;
    btn.setAttribute('aria-current', String(tab === here));
    btn.addEventListener('click', () => show(tab.panes[0]));
    tabs.append(btn);
  }

  // У настройки чата нет — прятать нечего, но и показывать тоже
  $('#storageChat').hidden = !app.chat;
  if (app.chat) renderStorageChat(app);
}

/** Чат хранилища — названием и аватаром: числовой id людям ничего не говорит. */
function renderStorageChat(app) {
  const chatId = app.chat();
  const name = $('#storageChatName');
  const avatar = $('#storageChatAvatar');
  const chip = $('#storageChat');

  avatar.querySelector('img')?.remove();
  if (!chatId) {
    name.textContent = 'Выбрать чат в Telegram';
    avatar.textContent = '?';
    avatar.style.setProperty('--h', 210);
    chip.title = 'Хранилище ещё не привязано к чату';
    return;
  }

  // Названия чатов сервер держит наготове, поэтому шапка не ждёт сети
  const known = state?.settings.chats?.[String(chatId)]
    ?? (app.id === 'drive' ? driveChatInfo : null);
  const title = known?.title || 'Чат в Telegram';
  name.textContent = title;

  // Один чат на двоих — законно, но человек должен знать: тот, кого пустили
  // на диск, увидит там и снимки. Молчать об этом нельзя
  const shared = state?.settings.driveChatId
    && String(state.settings.driveChatId) === String(state.settings.chatId);
  chip.classList.toggle('shared', Boolean(shared));
  chip.title = shared
    ? 'Диск и снимки лежат в одном чате: кого пустите на диск, тот увидит и снимки'
    : 'Здесь это хранилище лежит в Telegram';
  avatar.style.setProperty('--h', hueOf(String(chatId)));
  avatar.textContent = title.slice(0, 1);
  if (known?.photo) {
    const img = document.createElement('img');
    img.src = `/api/chat-photo?file=${encodeURIComponent(known.photo)}`;
    img.alt = '';
    avatar.append(img);
  }
}

function appIcon(app) {
  const span = document.createElement('span');
  span.className = 'app-icon';
  span.style.setProperty('--tint', app.tint);
  span.innerHTML = `<svg viewBox="0 0 22 22" aria-hidden="true">${app.icon}</svg>`;
  return span;
}

const HOME_ITEM = {
  id: 'home',
  title: 'Главная',
  icon: '<path d="M4 9.6 11 4l7 5.6v7.2a1.6 1.6 0 0 1-1.6 1.6H5.6A1.6 1.6 0 0 1 4 16.8V9.6Z"/><path d="M9 18.4v-5.2h4v5.2"/>',
};

function renderAppNav() {
  // «Главная» — не хранилище, поэтому живёт над разделом, а не внутри него
  renderNavList($('#navHome'), [HOME_ITEM]);
  renderNavList($('#navApps'), APPS);
}

function renderNavList(list, items) {
  list.innerHTML = '';
  for (const app of items) {
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.dataset.pane = app.id;
    btn.innerHTML = `<svg class="nav-icon" viewBox="0 0 22 22" aria-hidden="true">${app.icon}</svg>`;
    const label = document.createElement('span');
    label.className = 'nav-label';
    label.textContent = app.title;
    btn.append(label);
    btn.addEventListener('click', () => show(app.id));
    li.append(btn);
    list.append(li);
  }
}

/* ── главный экран ───────────────────────────────────────────────────────── */

let home = null;

async function loadHome() {
  home = await api('/api/home').catch(() => null);

  const label = profileData?.displayName || (state?.profile === 'default' ? 'Основной' : state?.profile);
  $('#homeTitle').textContent = label ? `Облако: ${label}` : 'Cloudtelega';
  avatarStyle($('#homeAvatar'), {
    name: state?.profile ?? 'default',
    hasAvatar: state?.profiles?.find((p) => p.active)?.hasAvatar ?? false,
    letter: label,
  });

  renderAppTiles();

  const total = (home?.photos?.bytes ?? 0) + (home?.drive?.bytes ?? 0);
  $('#homeNumbers').innerHTML = `
    <div class="stat"><b>${humanSize(total)}</b><small>всего в Telegram — место не ограничено</small></div>
    <div class="stat"><b>${(home?.photos?.n ?? 0) + (home?.drive?.files ?? 0)}</b><small>файлов под присмотром</small></div>`;

  renderSetupList();
}

/**
 * Что осталось настроить — списком, где у каждого шага своя кнопка.
 * Раньше тут была одна строка «осталось подключить: бот, чат…» и одна
 * кнопка: сделал шаг — возвращайся сюда и гадай, какой следующий.
 */
/** Версия — мелко внизу меню: назвать её проще, чем искать в файлах. */
function renderVersion() {
  const box = $('#appVersion');
  if (box) box.textContent = state?.version ? `Версия ${state.version}` : '';
}

function renderSetupList() {
  const left = SETUP.filter((step) => !step.done());
  const need = left.filter((step) => !step.optional);
  $('#homeSetup').hidden = !left.length;
  if (!left.length) return;

  $('#homeSetupTitle').textContent = need.length
    ? `Осталось настроить: ${need.length} ${plural(need.length, 'шаг', 'шага', 'шагов')}`
    : 'Можно настроить ещё';

  const box = $('#homeSetupList');
  box.innerHTML = '';
  for (const step of SETUP) {
    const done = step.done();
    const row = document.createElement('div');
    row.className = 'row';

    const glyph = document.createElement('span');
    glyph.className = `row-glyph ${done ? 'green' : 'blue'}`;
    glyph.innerHTML = done
      ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6.5 12.4 3.6 3.6 7.4-7.8"/></svg>'
      : '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="7.6"/></svg>';

    const label = document.createElement('div');
    label.className = 'row-label';
    const b = document.createElement('b');
    b.textContent = step.title;
    const small = document.createElement('small');
    // Сделанный шаг говорит, чем он кончился; несделанный — зачем он нужен
    small.textContent = done ? step.what() : step.about + (step.optional ? ' · можно позже' : '');
    label.append(b, small);
    row.append(glyph, label);

    if (done) {
      const pill = document.createElement('span');
      pill.className = 'pill ok';
      pill.textContent = 'готово';
      row.append(pill);
    } else {
      const go = document.createElement('button');
      go.className = `btn ${step === nextStep() ? 'btn-primary' : ''}`;
      go.textContent = step.go;
      go.addEventListener('click', () => show(step.pane));
      row.append(go);
    }
    box.append(row);
  }
}

function renderAppTiles() {
  const box = $('#appTiles');
  box.innerHTML = '';

  for (const app of APPS) {
    const tile = document.createElement('button');
    tile.className = 'app-tile';
    tile.style.setProperty('--tint', app.tint);
    tile.dataset.ready = String(app.ready());

    const title = document.createElement('b');
    title.textContent = app.title;
    const about = document.createElement('small');
    about.textContent = app.about;
    const stat = document.createElement('span');
    stat.className = 'app-stat';
    stat.textContent = app.ready() ? app.stat() : 'Нужно настроить';

    tile.append(appIcon(app), title, about, stat);
    tile.addEventListener('click', () => show(app.id));
    box.append(tile);
  }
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
  captionSamples = null;
  archiveOffset = 0;
  profileData = null;
  await refresh();
  toast(`Профиль: ${label ?? name}`);
  show('start');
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

  $$('#segSend input').forEach((i) => { i.checked = i.value === (s.sendAsDocument ? 'doc' : 'feed'); });
  $$('#segLive input').forEach((i) => { i.checked = i.value === s.livePhotoVideos; });
  $$('#segCaption input').forEach((i) => { i.checked = i.value === s.captionStyle; });
  $('#keepHeic').checked = s.keepHeicOriginal;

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
}

/* ── бот: слушает команды с телефона ─────────────────────────────────────── */

/**
 * Бот включается сам вместе с мастером — отдельную команду в терминале
 * запускать не нужно. Здесь только видно, работает он или нет.
 */
function renderBot() {
  const bot = state?.bot ?? { running: false };
  const s = state?.settings ?? {};
  const ready = Boolean(s.botTokenSet && (s.admins ?? []).length);

  const toggle = $('#botToggle');
  toggle.textContent = bot.running ? 'Выключить' : 'Включить';
  toggle.disabled = !ready;
  toggle.dataset.action = bot.running ? 'stop' : 'start';

  if (bot.running) {
    pill($('#botPill'), 'ok', 'на связи');
    $('#botText').textContent =
      'Бот уже написал вам в Telegram — командуйте оттуда: /send, /status, /random. ' +
      'Слушает, пока открыта эта программа.';
    return;
  }

  pill($('#botPill'), ready ? '' : 'warn', ready ? 'выключен' : 'не готов');
  $('#botText').textContent = ready
    ? 'Включите — и командуйте архивом из Telegram, не подходя к компьютеру'
    : bot.error
      ? `Не запустился: ${bot.error}`
      : !s.botTokenSet
        ? 'Сначала подключите бота — он в блоке «Этот профиль»'
        : 'Сначала укажите здесь же, кто может им командовать';
}

$('#botToggle').addEventListener('click', (e) => guard(e.target, async () => {
  const stopping = e.target.dataset.action === 'stop';
  await api(stopping ? '/api/bot/stop' : '/api/bot/start', {});
  await refresh();
  toast(stopping ? 'Бот выключен' : 'Бот на связи — посмотрите Telegram');
}));

/* ── бот ─────────────────────────────────────────────────────────────────── */

$('#saveBot').addEventListener('click', (e) => guard(e.target, async () => {
  const token = extract($('#botToken').value, 'token');
  if (!token && !state?.settings.botTokenSet) throw new Error('Вставьте токен от @BotFather');
  if (token) await api('/api/settings', { TELEGRAM_BOT_TOKEN: token });

  const checks = await api('/api/checks', {});
  if (checks.bot?.ok) {
    pill($('#botStatus'), 'ok', `@${checks.bot.username}`);
    toast(`Бот @${checks.bot.username} на связи`);
    $('#botToken').value = '';
    await refresh();
    if (connectingRestoreBot) show('archive');
  } else {
    pill($('#botStatus'), 'err', 'токен не подошёл');
    throw new Error(checks.bot?.problem ?? 'Telegram не принял этот токен — скопируйте его целиком');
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
    busyChatId: state?.settings.driveChatId,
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
  const checks = await api('/api/checks', {});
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
    refresh();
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

/* ── шаг 4: как отправлять ───────────────────────────────────────────────── */

/** Настройки применяются сразу, как в системных настройках. */
async function savePrefs() {
  pill($('#prefsStatus'), '', 'сохраняю…');
  await api('/api/settings', {
    SEND_AS_DOCUMENT: String($('#segSend input:checked').value === 'doc'),
    KEEP_HEIC_ORIGINAL: String($('#keepHeic').checked),
    LIVE_PHOTO_VIDEOS: $('#segLive input:checked').value,
    CAPTION_STYLE: $('#segCaption input:checked').value,
  });
  pill($('#prefsStatus'), 'ok', 'сохранено');
  renderPreview();
}

let prefsTimer = null;
function schedulePrefsSave() {
  clearTimeout(prefsTimer);
  prefsTimer = setTimeout(() => guard(null, savePrefs), 350);
}

$$('#segSend input, #segLive input, #segCaption input, #keepHeic').forEach((el) =>
  el.addEventListener('change', schedulePrefsSave));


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
  pill($('#prefsStatus'), 'ok', 'сохранено');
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

/* ── превью подписи ──────────────────────────────────────────────────────── */

let captionSamples = null;

async function renderPreview() {
  try {
    captionSamples ??= await api('/api/caption-preview');
  } catch {
    return;
  }
  const style = $('#segCaption input:checked')?.value ?? 'pretty';
  const kind = $('#segPreviewKind input:checked')?.value ?? 'photo';
  const sample = captionSamples[style]?.[kind];
  if (!sample) return;

  const box = $('#captionPreview');
  // Текст сгенерирован программой из образца, посторонних данных в нём нет
  if (sample.parseMode === 'HTML') box.innerHTML = sample.text;
  else box.textContent = sample.text;

  // Значок в пузыре — тот же язык контурных иконок, что и на диске
  const BUBBLE_ART = {
    video: '<circle cx="12" cy="12" r="7.4"/><path d="M10.2 8.8v6.4l5-3.2z"/>',
    live: '<circle cx="12" cy="12" r="3.4"/><path d="M12 7.4a4.6 4.6 0 0 1 0 9.2" stroke-dasharray="1.8 2.6"/><path d="M12 4.2a7.8 7.8 0 0 1 0 15.6" stroke-dasharray="1.8 3.4"/>',
    photo: '<path d="M4.6 17.6 9.4 12a2 2 0 0 1 3 0l2.2 2.6"/><path d="m13.4 14.2 1.6-1.8a2 2 0 0 1 3 0l2.4 2.8"/><circle cx="8.4" cy="8.2" r="1.7"/>',
  };
  $('#bubblePhoto').innerHTML = `<svg viewBox="0 0 24 24">${BUBBLE_ART[kind] ?? BUBBLE_ART.photo}</svg>`;
}

$$('#segCaption input, #segPreviewKind input').forEach((i) => i.addEventListener('change', renderPreview));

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

/* ── диск: настоящий файловый менеджер ───────────────────────────────────── */

// Где мы сейчас: '' — корень, иначе имя папки
// rows — то, что сейчас на экране, включая догруженные страницы: по нему
// работает выделение (Shift отмечает диапазон именно видимого)
const drive = { folder: '', query: '', offset: 0, total: 0, data: null, rows: [], sort: 'date', dir: 'desc' };

// Порядок в списке. Название говорит, что получится, а не как это устроено:
// «сначала новые» понятнее, чем «по дате, по убыванию»
const SORTS = [
  { sort: 'date', dir: 'desc', label: 'Сначала новые' },
  { sort: 'date', dir: 'asc', label: 'Сначала старые' },
  { sort: 'name', dir: 'asc', label: 'По имени, А–Я' },
  { sort: 'name', dir: 'desc', label: 'По имени, Я–А' },
  { sort: 'size', dir: 'desc', label: 'Сначала крупные' },
  { sort: 'size', dir: 'asc', label: 'Сначала мелкие' },
];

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

async function loadDrive({ append = false } = {}) {
  if (!append) drive.offset = 0;

  const data = await api('/api/drive/search', {
    query: drive.query,
    folder: drive.query ? null : drive.folder,
    offset: drive.offset,
    sort: drive.sort,
    dir: drive.dir,
  });
  drive.data = data;
  drive.total = data.total;
  drive.rows = append ? [...drive.rows, ...data.rows] : [...data.rows];

  $('#driveWhere').hidden = Boolean(data.chatId);
  driveChatInfo = data.chat ?? null;
  renderStorageChat(storageById('drive'));

  // Куда именно уедет файл — видно в момент перетаскивания, а не после.
  // Личные снимки и рабочий диск легко перепутать, если назначение молчит
  const where = drive.folder ? `папка «${drive.folder.split('/').at(-1)}»` : 'корень диска';
  $('#driveDropWhere').textContent = `Отпустите — загружу в ${where}`;
  $('#driveDropChat').textContent = data.chat?.title ? `чат «${data.chat.title}» в Telegram` : '';
  $('#driveFolders').checked = data.folders;

  renderCrumbs();
  renderCols();
  renderDriveBody(data, append);

  paintSelection();
  drive.offset += data.rows.length;
  $('#driveMoreRow').hidden = drive.offset >= drive.total;
  $('#driveCounter').textContent = `Показано ${Math.min(drive.offset, drive.total)} из ${drive.total}`;
}

// Что известно про чат диска — этим же пользуется шапка хранилища
let driveChatInfo = null;

function renderCrumbs() {
  const box = $('#driveCrumbs');
  box.innerHTML = '';

  if (drive.query) {
    const label = document.createElement('span');
    label.className = 'crumb-current';
    label.textContent = `Поиск: ${drive.query}`;
    box.append(label);
    return;
  }

  // Папка хранится путём «Договоры/2026/Аренда» — крошки разбирают его
  // по звеньям, и каждое звено кликабельно, кроме последнего
  const parts = drive.folder ? drive.folder.split('/') : [];
  const crumbs = [{ label: 'Все файлы', path: '' }];
  for (const [i, part] of parts.entries()) {
    crumbs.push({ label: part, path: parts.slice(0, i + 1).join('/') });
  }

  for (const [i, crumb] of crumbs.entries()) {
    if (i) {
      const sep = document.createElement('span');
      sep.className = 'crumb-sep';
      sep.textContent = '›';
      box.append(sep);
    }
    if (i === crumbs.length - 1) {
      const here = document.createElement('span');
      here.className = 'crumb-current';
      here.textContent = crumb.label;
      box.append(here);
    } else {
      const btn = document.createElement('button');
      btn.textContent = crumb.label;
      btn.addEventListener('click', () => guard(null, () => openFolder(crumb.path)));

      // На крошку тоже можно бросить файл — так его поднимают на уровень выше
      btn.addEventListener('dragover', (e) => {
        if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
        e.preventDefault();
        btn.classList.add('drop-here');
      });
      btn.addEventListener('dragleave', () => btn.classList.remove('drop-here'));
      btn.addEventListener('drop', (e) => {
        if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
        e.preventDefault();
        e.stopPropagation();
        btn.classList.remove('drop-here');
        const file = dragged;
        if (file) guard(null, () => moveFileTo(file, crumb.path));
      });

      box.append(btn);
    }
  }
}

function renderDriveBody(data, append) {
  const box = $('#driveBody');
  if (!append) box.innerHTML = '';

  const list = document.createElement('div');
  list.className = 'files-list';

  // Подпапки идут первыми на любом уровне — как в любом файловом менеджере.
  // Порядок внутри них слушается той же колонки: по имени — по имени,
  // по размеру — по числу файлов. Даты у папки нет, тогда остаётся имя
  if (!append && !drive.query) {
    const folders = [...(data.list ?? [])];
    const sign = drive.dir === 'asc' ? 1 : -1;
    folders.sort((a, b) => (drive.sort === 'size'
      ? sign * ((a.bytes ?? 0) - (b.bytes ?? 0))
      : (drive.sort === 'name' ? sign : 1) * a.name.localeCompare(b.name, 'ru')));
    for (const folder of folders) list.append(folderCard(folder));
  }

  for (const row of data.rows) list.append(fileCard(row));

  if (!list.children.length) {
    const empty = document.createElement('div');
    empty.className = 'files-empty';
    empty.innerHTML = drive.query
      ? '<b>Ничего не нашлось</b>Попробуйте другое слово'
      : '<b>Здесь пусто</b>Перетащите файлы в это окно — они уедут в Telegram';
    box.append(empty);
    return;
  }

  if (append && box.lastElementChild?.classList.contains('files-list')) {
    box.lastElementChild.append(...list.children);
  } else {
    box.append(list);
  }
}

function folderCard(folder) {
  const card = document.createElement('div');
  card.className = 'file-row folder';
  card.title = folder.name;

  const name = document.createElement('span');
  name.className = 'file-name';
  name.textContent = folder.name;

  // Считаем всё, что внутри, вместе с вложенными папками: от папки
  // «Договоры» человек ждёт числа всех договоров, а не только верхних
  const parts = [];
  if (folder.folders) parts.push(`${folder.folders} ${plural(folder.folders, 'папка', 'папки', 'папок')}`);
  if (folder.n) parts.push(`${folder.n} ${plural(folder.n, 'файл', 'файла', 'файлов')} · ${humanSize(folder.bytes)}`);

  const size = document.createElement('span');
  size.className = 'file-sub col-size';
  size.textContent = parts.join(' · ') || 'пусто';

  const when = document.createElement('span');
  when.className = 'file-sub col-date';
  when.textContent = '';

  // Папку тоже надо уметь убрать — раньше её можно было только завести
  const menu = document.createElement('button');
  menu.className = 'file-menu';
  menu.textContent = '⋯';
  menu.title = 'Что сделать с папкой';
  menu.addEventListener('click', (e) => {
    e.stopPropagation();
    folderActions(folder, e);
  });

  card.append(fileGlyph(folder.name, { folder: true }), name, size, when, menu);
  card.addEventListener('click', () => guard(null, () => openFolder(folder.path)));
  card.addEventListener('contextmenu', (e) => folderActions(folder, e));

  // Папка принимает перетащенный файл — и подсвечивается, пока его держат над ней
  card.addEventListener('dragover', (e) => {
    if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    card.classList.add('drop-here');
  });
  card.addEventListener('dragleave', () => card.classList.remove('drop-here'));
  card.addEventListener('drop', (e) => {
    if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
    e.preventDefault();
    e.stopPropagation();
    card.classList.remove('drop-here');
    const file = dragged;
    if (!file) return;
    // Тащили отмеченное — переезжает вся пачка: иначе непонятно, почему
    // подсвечено пять строк, а уехала одна
    if (selection.size > 1 && selection.has(file.id)) {
      guard(null, () => forEachSelected(
        'Перекладываю',
        (r) => api('/api/drive/move', { id: r.id, folder: folder.path, from: drive.folder }),
        { done: (n) => `Переложено: ${n} → ${folder.path.split('/').join(' / ')}` },
      ));
      return;
    }
    guard(null, () => moveFileTo(file, folder.path));
  });

  return card;
}

function folderActions(folder, event) {
  return openContextMenu(event, {
    title: folder.name,
    items: [
      { label: 'Открыть', art: CTX_ART.folder, run: () => openFolder(folder.path) },
      { label: 'Переименовать…', art: CTX_ART.rename, run: () => renameFolderAsked(folder) },
      {
        label: 'Отправить человеку…',
        art: CTX_ART.share,
        run: () => pickPersonAndSend({
          title: `Кому отправить папку «${folder.name}»`,
          send: (to) => api('/api/drive/share-folder', { path: folder.path, ...to }),
          done: (who) => `Папка «${folder.name}» отправлена: ${who}`,
        }),
      },
      'sep',
      { label: 'Удалить папку', art: CTX_ART.trash, danger: true, run: () => removeFolderAsked(folder) },
    ],
  });
}

async function renameFolderAsked(folder) {
  const name = await askText({
    title: `Переименовать «${folder.name}»`,
    text: 'Файлы останутся на месте — в Telegram сменится только название темы.',
    placeholder: 'Новое имя',
    value: folder.name,
  });
  if (!name || name === folder.name) return;

  const r = await api('/api/drive/rename-folder', { path: folder.path, name, from: drive.folder });
  // Если открыта сама переименованная папка, идти нужно уже по новому пути
  if (drive.folder === folder.path) drive.folder = r.renamed.next;
  else if (drive.folder.startsWith(`${folder.path}/`)) {
    drive.folder = r.renamed.next + drive.folder.slice(folder.path.length);
  }
  await loadDrive();
  toast(r.renamed.failed
    ? `Папка переименована, но тему в Telegram переименовать не вышло`
    : `Папка «${folder.name}» → «${name}»`);
}

async function removeFolderAsked(folder) {
  const inside = [];
  if (folder.folders) inside.push(`${folder.folders} ${plural(folder.folders, 'папка', 'папки', 'папок')}`);
  if (folder.n) inside.push(`${folder.n} ${plural(folder.n, 'файл', 'файла', 'файлов')}`);

  // Удаление темы Telegram не отменяет: спрашиваем прямо, что будет
  const ok = await askConfirm({
    title: `Удалить папку «${folder.name}»?`,
    text: inside.length
      ? `Внутри ${inside.join(' и ')}. Всё это будет удалено из Telegram безвозвратно — корзины у тем нет.`
      : 'Папка пустая. Тема в Telegram будет удалена.',
    icon: 'trash',
    okText: 'Удалить',
    danger: true,
  });
  if (!ok) return;

  const r = await api('/api/drive/remove-folder', { path: folder.path, from: drive.folder });
  await loadDrive();
  toast(r.removed?.files
    ? `Папка «${folder.name}» убрана: файлов ${r.removed.files}`
    : `Папка «${folder.name}» убрана`);
}

function fileCard(r) {
  const card = document.createElement('div');
  card.className = 'file-row';
  card.dataset.id = String(r.id);
  card.title = `${r.name}${r.folder ? ` · папка ${r.folder}` : ''}`;
  card.classList.toggle('selected', selection.has(r.id));

  const icon = fileGlyph(r.name, { kind: r.file_type ?? r.kind });
  if (r.status !== 'sent') icon.classList.add('pending');

  // Галочка поверх значка: видна, когда на строку навели или её отметили.
  // Так отметить можно мышью, не запоминая сочетаний клавиш
  const pick = document.createElement('button');
  pick.className = 'file-pick';
  pick.title = 'Отметить';
  pick.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5.4 10.4 3 3 6.2-6.6"/></svg>';
  pick.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleSelected(r, e.shiftKey);
  });
  icon.append(pick);

  const name = document.createElement('span');
  name.className = 'file-name';
  name.textContent = r.name;

  // Размер и дата — отдельными колонками, под шапкой, по которой сортируют
  const size = document.createElement('span');
  size.className = 'file-sub col-size';
  size.textContent = r.status === 'sent' ? humanSize(r.size) : '';

  const when = document.createElement('span');
  when.className = 'file-sub col-date';
  when.textContent = r.status === 'sent'
    ? whenAdded(r)
    : (r.last_error ? 'не ушёл' : 'в очереди');

  // При поиске папка важнее даты: иначе непонятно, откуда файл
  if (drive.query && r.folder) {
    name.title = `${r.folder.split('/').join(' / ')} / ${r.name}`;
    const where = document.createElement('small');
    where.className = 'file-where';
    where.textContent = r.folder.split('/').join(' / ');
    name.append(where);
  }

  const menu = document.createElement('button');
  menu.className = 'file-menu';
  menu.textContent = '⋯';
  menu.title = 'Что сделать';
  menu.addEventListener('click', (e) => {
    e.stopPropagation();
    fileActions(r, e);
  });

  card.append(icon, name, size, when, menu);

  // Щелчок открывает само сообщение в Telegram, правая кнопка — меню действий.
  // С Ctrl (на маке — ⌘) и Shift щелчок отмечает: так в любом файловом
  // менеджере, и человеку не нужно целиться в галочку
  card.addEventListener('click', (e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey || selection.size) {
      toggleSelected(r, e.shiftKey);
      return;
    }
    if (r.link) window.open(r.link, '_blank', 'noopener');
    else toast('Файл ещё не отправлен', true);
  });
  card.addEventListener('contextmenu', (e) => {
    // Правая кнопка по отмеченному — меню на всю пачку, а не на одну строку
    if (selection.size > 1 && selection.has(r.id)) return bulkActions(e);
    fileActions(r, e);
  });

  // Перетаскивание: файл можно бросить на папку — как в проводнике
  card.draggable = true;
  card.addEventListener('dragstart', (e) => {
    dragged = r;
    card.classList.add('dragging');
    // Потащили то, что не отмечено, — значит, речь про него одного
    if (!selection.has(r.id)) clearSelection();
    e.dataTransfer.effectAllowed = 'move';
    // Свой тип, чтобы отличать наш файл от файлов, притащенных из системы
    e.dataTransfer.setData(DRAG_TYPE, String(r.id));
    e.dataTransfer.setData('text/plain', r.name);
  });
  card.addEventListener('dragend', () => {
    dragged = null;
    card.classList.remove('dragging');
  });

  return card;
}

/** Когда файл попал на диск. «Сегодня» и «вчера» читаются лучше даты. */
function whenAdded(r) {
  const ms = Number(r.sent_at || r.taken_at || 0);
  if (!ms) return '';

  const date = new Date(ms);
  const day = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((day(new Date()) - day(date)) / 86400000);

  if (days === 0) return `сегодня, ${date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}`;
  if (days === 1) return 'вчера';
  if (days < 7) return `${days} ${plural(days, 'день', 'дня', 'дней')} назад`;

  const sameYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) });
}

/* ── перетаскивание файлов по папкам ─────────────────────────────────────── */

// Свой тип данных: по нему отличаем свой файл из списка от файлов,
// притащенных из системы, — их принимает вся область целиком
const DRAG_TYPE = 'application/x-cloudtelega-file';
let dragged = null;

/* ── дерево папок: раскрывается и сворачивается ──────────────────────────── */

// Какие ветки человек раскрыл — помним между открытиями окна
const treeOpen = new Set();

/**
 * Окно «куда переложить»: всё дерево папок сразу, ветки раскрываются
 * треугольником. Плоский список годился, пока папки не вкладывались друг
 * в друга; теперь по нему было бы не понять, что во что входит.
 *
 * @param {{skip?:string}} opts skip — папка, в которой файл уже лежит:
 *   перекладывать в неё же и в её подпапки бессмысленно и вредно
 * @returns {Promise<string|null>} путь папки, '' — корень, null — отменили
 */
async function pickFolderTree({ title, text, skip = '' }) {
  const { folders } = await api('/api/drive/tree', {});

  return openModal({
    title,
    text,
    okText: '',
    cancelText: 'Закрыть',
    build: (body) => {
      const box = document.createElement('div');
      box.className = 'tree';

      // Ветка видна, если раскрыты все её родители
      const visible = (f) => f.path
        .split('/')
        .slice(0, -1)
        .every((_, i, parts) => treeOpen.has(parts.slice(0, i + 1).join('/')));

      const draw = () => {
        box.innerHTML = '';
        box.append(treeRow({ path: '', name: 'Корень диска', depth: 0, n: 0 }, folders, skip, draw));
        for (const f of folders) if (visible(f)) box.append(treeRow(f, folders, skip, draw));
      };

      draw();
      body.append(box);
      return null;
    },
    collect: () => null,
  });
}

function treeRow(folder, all, skip, redraw) {
  const row = document.createElement('div');
  row.className = 'tree-row';
  row.style.setProperty('--depth', folder.depth ?? 0);

  // У корня треугольника нет: верхние папки видны всегда, и сворачивать
  // их было бы нечем — получилась бы кнопка, которая ничего не делает
  const hasKids = Boolean(folder.path) && all.some((f) => f.path.startsWith(`${folder.path}/`));
  const open = treeOpen.has(folder.path);

  // Треугольник — отдельная кнопка рядом: раскрыть ветку и выбрать папку
  // это разные намерения, и мешать их в один щелчок нельзя
  const twist = document.createElement('button');
  twist.className = 'tree-twist';
  twist.type = 'button';
  twist.disabled = !hasKids;
  if (hasKids) {
    twist.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m7.5 5.5 5 4.5-5 4.5"/></svg>';
    twist.setAttribute('aria-expanded', String(open));
    twist.title = open ? 'Свернуть' : 'Раскрыть';
    twist.addEventListener('click', () => {
      if (open) treeOpen.delete(folder.path);
      else treeOpen.add(folder.path);
      redraw();
    });
  }

  const glyph = fileGlyph(folder.name, { folder: true });
  glyph.classList.add('glyph-sm');

  const name = document.createElement('b');
  name.textContent = folder.name;
  const sub = document.createElement('small');
  sub.textContent = folder.n ? `${folder.n} ${plural(folder.n, 'файл', 'файла', 'файлов')}` : 'пусто';

  const label = document.createElement('span');
  label.className = 'tree-label';
  label.append(name, sub);

  const pick = document.createElement('button');
  pick.className = 'tree-pick';
  pick.type = 'button';
  pick.append(glyph, label);

  if (folder.path === skip) {
    pick.disabled = true;
    sub.textContent = 'файл уже здесь';
  } else {
    pick.addEventListener('click', () => closeModal(folder.path));
  }

  row.append(twist, pick);
  return row;
}

/* ── кому отправить ──────────────────────────────────────────────────────── */

/**
 * Выбор человека: сверху те, кому шлют чаще всего, ниже контакты Telegram,
 * и тут же поиск по всему Telegram. Смысл — чтобы почти никогда не
 * приходилось ничего набирать: обычно файл уходит одним и тем же людям.
 */
async function pickPersonAndSend({ title, send, done }) {
  const { people, account } = await api('/api/drive/people', {});

  const asItem = (p) => ({
    id: p.id,
    label: p.name,
    sub: [
      p.often ? `отправляли ${p.times} ${plural(p.times, 'раз', 'раза', 'раз')}` : null,
      p.username ? `@${p.username}` : null,
      p.contact ? 'контакт' : p.wroteBot ? 'писал боту' : null,
    ].filter(Boolean).join(' · '),
    username: p.username,
    name: p.name,
    photo: `/api/user-photo?id=${encodeURIComponent(p.id)}`,
  });

  // Частые — наверх, отдельной группой: за ними человек и пришёл
  const often = people.filter((p) => p.often).map(asItem);
  const rest = people.filter((p) => !p.often).map(asItem);

  const target = await pickFromList({
    title,
    text: 'Человек получит только это — копией в личные сообщения. Ни чата, ни остальных файлов он не увидит.',
    // Группы подписываем, только если есть обе: одинокий заголовок
    // над единственным списком ничего не объясняет
    items: often.length && rest.length
      ? [{ head: 'Кому чаще всего' }, ...often, { head: 'Контакты' }, ...rest]
      : [...often, ...rest],
    empty: 'Пока некому: войдите в аккаунт, чтобы увидеть контакты, или попросите человека написать боту.',
    // Отдельного окна «найти в Telegram» больше нет: то же поле сначала
    // отсеивает своих, а если человека среди них нет — ищет по Telegram.
    // Человек набирает имя один раз и не думает, где оно ищется
    search: {
      placeholder: account ? 'Имя или @имя — ищу и в Telegram' : 'Имя или @имя',
      remoteLabel: 'Из Telegram',
      remote: account
        ? async (query) => (await api('/api/drive/people/search', { query })).people.map(searchItem)
        : null,
    },
  });
  if (!target) return;

  await send({ userId: target.id, username: target.username, name: target.name ?? target.label });
  toast(done(target.name ?? target.label));
}

/** Человек, найденный по всему Telegram, — строкой для того же списка. */
const searchItem = (p) => ({
  id: p.id,
  label: p.name,
  sub: [p.username ? `@${p.username}` : null, p.contact ? 'ваш контакт' : null].filter(Boolean).join(' · '),
  username: p.username,
  name: p.name,
  photo: `/api/user-photo?id=${encodeURIComponent(p.id)}`,
});

/* ── действия над файлом ─────────────────────────────────────────────────── */

const fileOps = {
  open: (r) => {
    if (!r.link) throw new Error('Сообщение ещё не отправлено');
    window.open(r.link, '_blank', 'noopener');
  },

  download: async (r) => {
    const saved = await api('/api/drive/download', { id: r.id });
    toast(`Скачано: ${saved.name} → ${saved.path}`);
  },

  // Подпись живёт в самом сообщении: её видят все, кто открыл чат,
  // и правится она в любой момент — ради этого и берут канал
  note: async (r) => {
    const text = await askText({
      title: 'Заметка к файлу',
      text: 'Подпись под файлом в Telegram. Её увидят все, у кого есть доступ к чату, и вы сможете поправить её в любой момент.',
      value: r.note ?? '',
      placeholder: 'Например: договор подписан, оригинал у Маши',
      okText: 'Сохранить',
      allowEmpty: true,
    });
    if (text === null) return;
    await api('/api/drive/note', { id: r.id, note: text });
    await loadDrive();
    toast(text ? 'Заметка сохранена' : 'Заметка убрана');
  },

  // Имя — то, по которому файл ищут и узнают. В Telegram оно записано
  // в подписи, её программа поправит сама, если сообщение её
  rename: async (r) => {
    const name = await askText({
      title: 'Переименовать файл',
      text: 'Сам файл в Telegram останется прежним — поменяется имя в списке и подпись под ним.',
      value: r.name,
      placeholder: 'Новое имя',
    });
    if (!name || name === r.name) return;

    const res = await api('/api/drive/rename', { id: r.id, name, from: drive.folder });
    await loadDrive();
    toast(res.renamed.caption
      ? `«${r.name}» → «${name}»`
      : `Переименован, но подпись в Telegram осталась прежней — это сообщение программа править не может`);
  },

  /**
   * Отдать файл человеку. Ссылки «только на этот файл» в Telegram не бывает:
   * доступ там даётся к чату целиком. Поэтому файл не «открывают», а посылают
   * копией в личную переписку — человек получает ровно его и больше ничего.
   */
  share: (r) => pickPersonAndSend({
    title: `Кому отправить «${r.name}»`,
    send: (to) => api('/api/drive/share', { id: r.id, ...to }),
    done: (who) => `«${r.name}» отправлен: ${who}`,
  }),

  move: async (r) => {
    const target = await pickFolderTree({
      title: 'Куда переложить',
      text: 'В самом Telegram сообщение останется на месте — меняется только папка на диске.',
      skip: r.folder ?? '',
    });
    if (target === null) return;
    await moveFileTo(r, target);
  },

  remove: async (r) => {
    const ok = await askConfirm({
      title: `Убрать ${r.name} с диска?`,
      text: 'Сообщение в Telegram будет удалено. Файл на компьютере, если он там есть, останется.',
      icon: 'trash',
      okText: 'Убрать',
      danger: true,
    });
    if (!ok) return;
    await api('/api/drive/remove', { id: r.id });
    await loadDrive();
    toast('Убрано с диска');
  },
};

/**
 * Подпись правит только тот, кто послал сообщение: боту Telegram отвечает
 * «message can't be edited» на всё чужое. Крупные файлы уходят аккаунтом,
 * выложенные с телефона — человеком, и такие заметку из программы не примут.
 */
const noteEditable = (r) => r.method === 'bot' || (r.method === 'mtproto' && state?.settings.sessionSet);

/** Один список действий — и для меню по правой кнопке, и для кнопки «⋯». */
function fileMenuItems(r) {
  const items = [
    { label: 'Открыть в Telegram', art: CTX_ART.open, run: () => fileOps.open(r) },
    { label: 'Скачать на компьютер', art: CTX_ART.download, run: () => fileOps.download(r) },
    { label: 'Отправить человеку…', art: CTX_ART.share, run: () => fileOps.share(r) },
    'sep',
  ];

  if (noteEditable(r)) items.push({ label: 'Заметка к файлу', art: CTX_ART.note, run: () => fileOps.note(r) });
  items.push(
    { label: 'Переименовать…', art: CTX_ART.rename, run: () => fileOps.rename(r) },
    { label: 'Переложить в папку…', art: CTX_ART.move, run: () => fileOps.move(r) },
    'sep',
    { label: 'Убрать с диска', art: CTX_ART.trash, danger: true, run: () => fileOps.remove(r) },
  );
  return items;
}

const fileActions = (r, event) => openContextMenu(event, { title: r.name, items: fileMenuItems(r) });

/* ── отметить несколько и сделать со всеми разом ─────────────────────────── */

/**
 * Что отмечено: id файлов. Отмечаются только файлы — действия пачкой
 * (скачать, переложить, отправить, убрать) все про них; папка остаётся
 * со своим меню, там и удаление другое — вместе с темой в Telegram.
 *
 * `anchor` — строка, от которой отсчитывается выделение с Shift.
 */
const selection = new Set();
let anchor = null;

/** Все файлы на экране в том порядке, в каком они видны: нужно для Shift. */
const shownFiles = () => (drive.rows ?? []);

function toggleSelected(r, range = false) {
  const rows = shownFiles();
  if (range && anchor !== null) {
    const from = rows.findIndex((x) => x.id === anchor);
    const to = rows.findIndex((x) => x.id === r.id);
    if (from >= 0 && to >= 0) {
      for (const row of rows.slice(Math.min(from, to), Math.max(from, to) + 1)) selection.add(row.id);
      return paintSelection();
    }
  }

  if (selection.has(r.id)) selection.delete(r.id);
  else selection.add(r.id);
  anchor = r.id;
  paintSelection();
}

function clearSelection() {
  if (!selection.size) return;
  selection.clear();
  anchor = null;
  paintSelection();
}

/** Перерисовывает отметки и полосу действий, не трогая сам список. */
function paintSelection() {
  // Отмеченное могло уехать со сменой папки или из-за поиска — забываем о нём
  const alive = new Set(shownFiles().map((r) => r.id));
  for (const id of selection) if (!alive.has(id)) selection.delete(id);

  for (const card of $$('#driveBody .file-row[data-id]')) {
    card.classList.toggle('selected', selection.has(Number(card.dataset.id)));
  }

  const n = selection.size;
  $('#driveBulk').hidden = !n;
  $('#driveBulkCount').textContent = `Отмечено ${n} ${plural(n, 'файл', 'файла', 'файлов')}`;
  // Сообщения всплывают там же, внизу по центру, и легли бы прямо на полосу.
  // Действия пачкой как раз ими и отчитываются — поднимаем их повыше
  document.body.classList.toggle('with-bulk', Boolean(n));
}

/** Отмеченные записи целиком — по ним и работают действия пачкой. */
const selectedRows = () => shownFiles().filter((r) => selection.has(r.id));

/**
 * Делает одно и то же со всеми отмеченными и показывает, чем кончилось.
 * По одному, а не разом: Telegram не любит очередь запросов, а так
 * человек видит, сколько прошло, даже если что-то одно не вышло.
 */
async function forEachSelected(what, run, { done }) {
  const rows = selectedRows();
  let ok = 0;
  const failed = [];

  toast(`${what}: 0 из ${rows.length}…`);
  for (const r of rows) {
    try {
      await run(r);
      ok += 1;
      toast(`${what}: ${ok} из ${rows.length}…`);
    } catch (err) {
      failed.push(`${r.name}: ${err.message}`);
    }
  }

  clearSelection();
  await loadDrive();
  if (failed.length) toast(`${done(ok)}, не вышло ${failed.length}: ${failed[0]}`, true);
  else toast(done(ok));
}

const bulkActions = (event) => openContextMenu(event, {
  title: `Отмечено ${selection.size}`,
  items: [
    { label: 'Скачать на компьютер', art: CTX_ART.download, run: bulkOps.download },
    { label: 'Отправить человеку…', art: CTX_ART.share, run: bulkOps.share },
    { label: 'Переложить в папку…', art: CTX_ART.move, run: bulkOps.move },
    'sep',
    { label: 'Убрать с диска', art: CTX_ART.trash, danger: true, run: bulkOps.remove },
  ],
});

const bulkOps = {
  download: () => forEachSelected(
    'Скачиваю',
    (r) => api('/api/drive/download', { id: r.id }),
    { done: (n) => `Скачано файлов: ${n}` },
  ),

  move: async () => {
    const n = selection.size;
    const folder = await pickFolderTree({
      title: `Куда переложить ${n} ${plural(n, 'файл', 'файла', 'файлов')}`,
      text: 'В самом Telegram сообщения останутся на месте — меняется только папка на диске.',
      // Папку, где отмеченные и так лежат, предлагать незачем. При поиске
      // они могут быть из разных мест — тогда не запрещаем ничего
      skip: drive.query ? null : drive.folder,
    });
    // Закрыли окно, ничего не выбрав, — это отказ. Корень диска приходит
    // пустой строкой, и спутать его с отказом нельзя
    if (folder === null) return;
    await forEachSelected(
      'Перекладываю',
      (r) => api('/api/drive/move', { id: r.id, folder, from: drive.folder }),
      { done: (n) => `Переложено: ${n} → ${folder ? folder.split('/').join(' / ') : 'корень диска'}` },
    );
  },

  // Одному человеку — всю пачку: спрашиваем один раз, шлём по одному
  share: async () => {
    const rows = selectedRows();
    await pickPersonAndSend({
      title: `Кому отправить ${rows.length} ${plural(rows.length, 'файл', 'файла', 'файлов')}`,
      send: async (to) => {
        for (const r of rows) await api('/api/drive/share', { id: r.id, ...to });
      },
      done: (who) => `Отправлено файлов: ${rows.length} → ${who}`,
    });
    clearSelection();
    await loadDrive();
  },

  remove: async () => {
    const n = selection.size;
    const ok = await askConfirm({
      title: `Убрать ${n} ${plural(n, 'файл', 'файла', 'файлов')} с диска?`,
      text: 'Сообщения в Telegram будут удалены. Файлы на компьютере, если они там есть, останутся.',
      icon: 'trash',
      okText: 'Убрать',
      danger: true,
    });
    if (!ok) return;
    await forEachSelected(
      'Убираю',
      (r) => api('/api/drive/remove', { id: r.id }),
      { done: (done) => `Убрано с диска: ${done}` },
    );
  },
};

$('#bulkDownload').addEventListener('click', (e) => guard(e.currentTarget, bulkOps.download));
$('#bulkMove').addEventListener('click', (e) => guard(e.currentTarget, bulkOps.move));
$('#bulkShare').addEventListener('click', (e) => guard(e.currentTarget, bulkOps.share));
$('#bulkRemove').addEventListener('click', (e) => guard(e.currentTarget, bulkOps.remove));
$('#bulkClear').addEventListener('click', clearSelection);

/**
 * Клавиши как в файловом менеджере. Только когда открыт диск и курсор
 * не в поле ввода: иначе Ctrl+A выделял бы файлы вместо текста в поиске.
 */
document.addEventListener('keydown', (e) => {
  if ($('#pane-drive')?.classList.contains('active') !== true) return;
  if (!$('#modal').hidden) return;
  const typing = /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName ?? '');

  if (e.key === 'Escape' && selection.size) {
    clearSelection();
    return;
  }
  if (typing) return;

  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
    e.preventDefault();
    for (const r of shownFiles()) selection.add(r.id);
    paintSelection();
    return;
  }
  if ((e.key === 'Delete' || e.key === 'Backspace') && selection.size) {
    e.preventDefault();
    guard(null, bulkOps.remove);
  }
});


async function moveFileTo(r, folder) {
  await api('/api/drive/move', { id: r.id, folder, from: drive.folder });
  await loadDrive();
  toast(folder ? `«${r.name}» → ${folder.split('/').join(' / ')}` : `«${r.name}» → корень диска`);
}

async function openFolder(name) {
  drive.folder = name;
  drive.query = '';
  $('#driveSearch').value = '';
  await loadDrive();
}

/* ── перетаскивание ──────────────────────────────────────────────────────── */

const dropZone = () => $('#driveDrop');
let dragDepth = 0;

// dragenter/dragleave срабатывают и на вложенных элементах, поэтому считаем глубину
dropZone().addEventListener('dragenter', (e) => {
  if (!e.dataTransfer?.types?.includes('Files')) return;
  e.preventDefault();
  dragDepth += 1;
  dropZone().classList.add('over');
});
dropZone().addEventListener('dragover', (e) => {
  if (!e.dataTransfer?.types?.includes('Files')) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'copy';
});
dropZone().addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) dropZone().classList.remove('over');
});
dropZone().addEventListener('drop', (e) => {
  // Свой файл, который тащат между папками, сюда не относится:
  // его ловят сами папки, а мимо папки — значит, передумали
  if (!e.dataTransfer?.types?.includes('Files')) return;
  e.preventDefault();
  dragDepth = 0;
  dropZone().classList.remove('over');
  const files = [...(e.dataTransfer?.files ?? [])];
  if (files.length) guard(null, () => uploadFiles(files));
});

/**
 * Шапка колонок: щелчок сортирует по ней, повторный переворачивает порядок.
 * Так это устроено в любом файловом менеджере, и объяснять ничего не надо.
 */
function renderCols() {
  for (const btn of $$('#driveCols .col')) {
    const mine = btn.dataset.sort === drive.sort;
    btn.classList.toggle('active', mine);
    btn.dataset.dir = mine ? drive.dir : '';
    btn.setAttribute('aria-sort', mine ? (drive.dir === 'asc' ? 'ascending' : 'descending') : 'none');
  }
}

$$('#driveCols .col').forEach((btn) => btn.addEventListener('click', () => guard(null, async () => {
  const by = btn.dataset.sort;
  // Та же колонка — переворачиваем; новая — начинаем с привычного порядка:
  // имя от А, размер и дата — от большего и от свежего
  if (drive.sort === by) drive.dir = drive.dir === 'asc' ? 'desc' : 'asc';
  else drive.dir = by === 'name' ? 'asc' : 'desc';
  drive.sort = by;
  renderCols();
  await loadDrive();
})));

$('#drivePickFiles').addEventListener('click', () => $('#driveFileInput').click());
$('#driveFileInput').addEventListener('change', () => {
  const files = [...($('#driveFileInput').files ?? [])];
  $('#driveFileInput').value = '';
  if (files.length) guard(null, () => uploadFiles(files));
});

/** Загружает выбранные файлы по одному, показывая полоску на каждый. */
/**
 * Куда на диске ляжет файл. Когда человек выбрал папку целиком, браузер
 * отдаёт вместе с каждым файлом его путь внутри неё (webkitRelativePath) —
 * из него и строим папку, чтобы дерево на диске совпало с деревом на
 * компьютере. Обычные перетащенные файлы такого пути не имеют и ложатся
 * туда, где человек стоит.
 */
function folderOfFile(file) {
  const rel = file.webkitRelativePath || '';
  const inside = rel.split('/').slice(0, -1).filter(Boolean).join('/');
  return [drive.folder, inside].filter(Boolean).join('/');
}

async function uploadFiles(files) {
  if (!drive.data?.chatId) throw new Error('Сначала выберите чат для диска');

  const box = $('#driveUploads');
  const list = $('#uploadsList');
  box.hidden = false;
  box.classList.remove('folded');
  $('#uploadsFold').setAttribute('aria-expanded', 'true');
  list.innerHTML = '';

  const total = files.length;
  const bytes = files.reduce((sum, f) => sum + f.size, 0);
  const into = drive.data?.chat?.title ? ` в «${drive.data.chat.title}»` : '';
  $('#uploadsTitle').textContent = total === 1
    ? `Загружаю файл${into}`
    : `Загружаю ${total} ${plural(total, 'файл', 'файла', 'файлов')}${into}`;
  $('#uploadsSub').textContent = humanSize(bytes);

  let ok = 0;
  let failed = 0;

  for (const [i, file] of files.entries()) {
    const row = uploadRow(file.name, file.size, folderOfFile(file));
    list.append(row.el);
    $('#uploadsSub').textContent = `${i + 1} из ${total} · ${humanSize(bytes)}`;

    try {
      const res = await sendOneFile(file, folderOfFile(file), row.progress);
      if (res.status === 'duplicate') { row.done('уже есть'); ok += 1; }
      else if (res.status === 'failed') { row.fail(res.error ?? 'не вышло'); failed += 1; }
      else { row.done('готово'); ok += 1; }
    } catch (err) {
      row.fail(err.message);
      failed += 1;
    }
  }

  $('#uploadsTitle').textContent = failed ? 'Загружено с ошибками' : 'Готово';
  $('#uploadsSub').textContent = failed ? `${ok} из ${total}, не вышло ${failed}` : `${ok} ${plural(ok, 'файл', 'файла', 'файлов')} · ${humanSize(bytes)}`;

  await loadDrive();
  await refresh().catch(() => {});

  // Успешное убираем само; с ошибками оставляем — их надо прочитать
  if (!failed) {
    setTimeout(() => {
      list.innerHTML = '';
      box.hidden = true;
    }, 3500);
  }
}

// Окошко загрузки можно свернуть в одну строку или закрыть совсем —
// сама загрузка при этом продолжается, закрывается только окошко
$('#uploadsFold').addEventListener('click', () => {
  const box = $('#driveUploads');
  const folded = box.classList.toggle('folded');
  $('#uploadsFold').setAttribute('aria-expanded', String(!folded));
  $('#uploadsFold').title = folded ? 'Развернуть' : 'Свернуть';
});

$('#uploadsClose').addEventListener('click', () => {
  $('#driveUploads').hidden = true;
  $('#uploadsList').innerHTML = '';
});

/**
 * Один файл — сырым телом запроса. XMLHttpRequest, а не fetch: только он
 * показывает, сколько байт уже ушло, а без прогресса большой файл выглядит
 * как зависание.
 */
function sendOneFile(file, folder, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/drive/receive');
    xhr.setRequestHeader('x-file-name', encodeURIComponent(file.name));
    xhr.setRequestHeader('x-folder', encodeURIComponent(folder || ''));
    xhr.upload.addEventListener('progress', (e) => {
      if (e.lengthComputable) onProgress(e.loaded / e.total);
    });
    xhr.addEventListener('load', () => {
      let data;
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        return reject(new Error('сервер ответил непонятно'));
      }
      if (xhr.status >= 400) return reject(new Error(data.error ?? `ошибка ${xhr.status}`));
      resolve(data);
    });
    xhr.addEventListener('error', () => reject(new Error('связь с программой оборвалась')));
    xhr.send(file);
  });
}

/**
 * Строка загрузки. Пока байты идут — растёт полоса и проценты; когда файл
 * ушёл целиком, длина расти перестаёт, а он ещё едет в Telegram, поэтому
 * дальше полоса переливается: иначе выглядит как зависание на 100 %.
 */
function uploadRow(name, size, folder = '') {
  const el = document.createElement('div');
  el.className = 'upload-row';

  const main = document.createElement('div');
  main.className = 'upload-main';

  const label = document.createElement('span');
  label.className = 'upload-name';
  label.textContent = name;
  // Когда грузят папку целиком, имена файлов повторяются — без пути
  // непонятно, какой из десяти «отчёт.pdf» сейчас едет
  if (folder) label.title = `${folder}/${name}`;
  const where = document.createElement('small');
  where.className = 'upload-where';
  where.textContent = folder ? folder.split('/').join(' / ') : '';
  if (folder) label.append(' ', where);

  const track = document.createElement('div');
  track.className = 'upload-track';
  const fill = document.createElement('div');
  fill.className = 'upload-fill';
  track.append(fill);
  main.append(label, track);

  const side = document.createElement('div');
  side.className = 'upload-side';
  const stateEl = document.createElement('span');
  stateEl.className = 'upload-state';
  stateEl.textContent = humanSize(size ?? 0);
  const mark = document.createElement('span');
  mark.className = 'upload-mark';
  side.append(stateEl, mark);

  el.append(fileGlyph(name), main, side);

  const tick = '<svg viewBox="0 0 20 20"><path stroke="currentColor" d="m4.6 10.4 3.4 3.4 7.4-7.6"/></svg>';
  const cross = '<svg viewBox="0 0 20 20"><path stroke="currentColor" d="m6 6 8 8M14 6l-8 8"/></svg>';

  return {
    el,
    progress: (ratio) => {
      fill.style.width = `${Math.round(ratio * 100)}%`;
      if (ratio >= 1) {
        el.classList.add('sending');
        stateEl.textContent = 'отправляю…';
      } else {
        stateEl.textContent = `${Math.round(ratio * 100)} %`;
      }
    },
    done: (text) => {
      el.classList.remove('sending');
      el.classList.add('done');
      fill.style.width = '100%';
      stateEl.textContent = text;
      mark.innerHTML = tick;
    },
    fail: (text) => {
      el.classList.remove('sending');
      el.classList.add('err');
      fill.style.width = '100%';
      stateEl.textContent = text;
      mark.innerHTML = cross;
    },
  };
}

/* ── папки, поиск, вид ───────────────────────────────────────────────────── */

$('#driveNewFolder').addEventListener('click', (e) => guard(e.target.closest('button'), async () => {
  // Папку заводим там, где человек сейчас стоит: зашёл в «Договоры» —
  // новая папка появится внутри «Договоров», а не в корне
  const here = drive.folder;
  const name = await askText({
    title: here ? `Новая папка в «${here.split('/').at(-1)}»` : 'Новая папка',
    text: 'Папка на диске — это тема в чате Telegram, её будет видно и там.',
    placeholder: 'Например, Договоры',
    okText: 'Создать',
  });
  if (!name) return;
  await api('/api/drive/folder', { name, parent: here });
  await loadDrive();
  toast(`Папка «${name}» создана`);
}));

let driveTimer = null;
$('#driveSearch').addEventListener('input', () => {
  $('#driveSearchClear').hidden = !$('#driveSearch').value;
  clearTimeout(driveTimer);
  driveTimer = setTimeout(() => guard(null, async () => {
    drive.query = $('#driveSearch').value.trim();
    await loadDrive();
  }), 300);
});

$('#driveSearchClear').addEventListener('click', () => guard(null, async () => {
  $('#driveSearch').value = '';
  $('#driveSearchClear').hidden = true;
  drive.query = '';
  await loadDrive();
  $('#driveSearch').focus();
}));

// Escape в поиске очищает — привычка из системных окон
$('#driveSearch').addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && $('#driveSearch').value) {
    e.stopPropagation();
    $('#driveSearchClear').click();
  }
});


$('#driveMore').addEventListener('click', (e) => guard(e.target, () => loadDrive({ append: true })));

/* ── чат диска и загрузка папки целиком ──────────────────────────────────── */

// Настоящий выбор папки: браузер отдаёт файлы вместе с их путём внутри неё,
// поэтому дерево на диске повторяет дерево на компьютере. Раньше здесь
// спрашивали путь текстом, а потом перебрасывали в чужую вкладку — и то,
// и другое сбивало с толку
$('#driveAdd').addEventListener('click', () => $('#driveDirInput').click());

$('#driveDirInput').addEventListener('change', () => {
  const files = [...($('#driveDirInput').files ?? [])];
  $('#driveDirInput').value = '';
  if (!files.length) return;

  const top = files[0].webkitRelativePath?.split('/')[0] ?? '';
  const depth = Math.max(...files.map((f) => (f.webkitRelativePath?.split('/').length ?? 1) - 1));
  toast(top
    ? `Папка «${top}»: ${files.length} ${plural(files.length, 'файл', 'файла', 'файлов')}`
      + (depth > 1 ? `, вложенность ${depth}` : '')
    : `Файлов: ${files.length}`);
  guard(null, () => uploadFiles(files));
});

$('#driveFolders').addEventListener('change', () => guard(null, async () => {
  await api('/api/settings', { DRIVE_FOLDERS: String($('#driveFolders').checked) });
  toast($('#driveFolders').checked ? 'Папки будут темами в чате' : 'Всё одной лентой');
}));

// Чат меняют прямо из шапки хранилища — у каждого свой способ его выбрать
$('#storageChat').addEventListener('click', (e) => guard(e.target.closest('button'), async () => {
  if (openStorage === 'drive') return pickDriveChat();
  show('chat');
  toast('Чат для снимков выбирается на шаге «Куда складывать»');
}));

/**
 * Один чат — одно хранилище. Оба выбора строятся здесь, поэтому список
 * и подписи в них одинаковые: раньше диск и фотоархив показывали разное
 * и называли одно и то же по-разному.
 *
 * Чат, занятый другим хранилищем, не предлагается вовсе: личные снимки
 * и рабочий диск не должны случайно оказаться в одном месте.
 */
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

async function pickDriveChat() {
  const picked = await pickStorageChat({
    title: 'Где хранить диск',
    text: 'Диску нужен свой чат, отдельный от снимков: к диску вы будете пускать посторонних, '
      + 'а личные снимки показывать им ни к чему.',
    busyChatId: state?.settings.chatId,
    currentChatId: state?.settings.driveChatId,
    createLabel: 'Создать новую группу',
    createSub: 'Приватная, с темами — программа сделает всё сама',
  });
  if (!picked) return;

  if (picked.id === '__new__') return createDriveChat();

  await api('/api/settings', { DRIVE_CHAT_ID: picked.id });
  await refresh();
  await loadDrive();
  toast(`Диск: «${picked.label}»`);
}

async function createDriveChat() {
  const title = await askText({
    title: 'Название группы для диска',
    text: 'Программа создаст приватную супергруппу с темами и сделает бота администратором.',
    value: 'Мой диск',
    okText: 'Создать',
  });
  if (!title) return;

  const created = await api('/api/create-group', { title, topics: true });
  await api('/api/settings', { DRIVE_CHAT_ID: created.chatId });
  await refresh();
  await loadDrive();
  toast(`Диск создан: «${created.title}»`);
  for (const w of created.warnings ?? []) toast(w, true);
}

$('#drivePick').addEventListener('click', (e) => guard(e.target, pickDriveChat));
$('#driveCreate').addEventListener('click', (e) => guard(e.target, createDriveChat));

/* ── доступ: ссылки со сроком и гости ────────────────────────────────────── */

/* ── общий список: чтобы у всех участников было одинаково ────────────────── */

// У каждого хранилища свой список и свой чат: диск и снимки не смешиваются
const syncStorageId = () => (openStorage === 'drive' ? 'drive' : 'photos');

async function loadSync() {
  const app = storageById(openStorage);
  const data = await api('/api/sync', { storage: syncStorageId() }).catch((err) => {
    toast(err.message, true);
    return null;
  });
  if (!data) return;

  const lead = $('#syncLead');
  lead.textContent = 'Список файлов ';
  const where = document.createElement('b');
  where.textContent = app?.title ?? 'хранилища';
  lead.append(
    where,
    ' лежит на этом компьютере. Чтобы остальные участники видели то же самое, выложите его в чат — '
    + 'и забирайте оттуда, когда кто-то другой что-то добавил.',
  );

  $('#syncNumbers').innerHTML = '';
  const stat = (value, caption) => {
    const box = document.createElement('div');
    box.className = 'stat';
    const b = document.createElement('b');
    b.textContent = value;
    const small = document.createElement('small');
    small.textContent = caption;
    box.append(b, small);
    return box;
  };
  $('#syncNumbers').append(
    stat(data.publishedAt ? timeAgo(data.publishedAt) : 'никогда', 'список выкладывали в чат'),
    stat(data.messageId ? `№ ${data.messageId}` : 'нет', 'сообщение со списком'),
  );

  $('#syncPull').disabled = !data.messageId;
  $('#syncPublishSub').textContent = data.messageId
    ? 'Прежний список останется в чате — программа читает самый свежий'
    : 'Свежий список уедет в чат хранилища отдельным сообщением';
}

// Синхронизировать можно прямо с файлов — не уходя на отдельную вкладку
$('#driveSync').addEventListener('click', (e) => guard(e.target.closest('button'), async () => {
  const r = await api('/api/sync/publish', { storage: 'drive' });
  toast(`Список обновлён: ${r.rows} ${plural(r.rows, 'запись', 'записи', 'записей')}`);
}));

$('#syncRestore').addEventListener('click', (e) => guard(e.target, async () => {
  const { storages } = await api('/api/sync/restore', {});
  const good = storages.filter((x) => !x.problem);
  const added = good.reduce((n, x) => n + (x.added ?? 0), 0);
  for (const bad of storages.filter((x) => x.problem)) toast(`${bad.title}: ${bad.problem}`, true);
  if (good.length) {
    await loadDrive().catch(() => {});
    await loadSync();
    toast(added ? `Подтянуто записей: ${added}` : 'Всё уже на месте — нового не нашлось');
  }
}));

$('#syncPublish').addEventListener('click', (e) => guard(e.target, async () => {
  const r = await api('/api/sync/publish', { storage: syncStorageId() });
  await loadSync();
  toast(`Список «${r.title}» выложен: ${r.rows} ${plural(r.rows, 'запись', 'записи', 'записей')}`);
}));

$('#syncPull').addEventListener('click', (e) => guard(e.target, async () => {
  const r = await api('/api/sync/pull', { storage: syncStorageId() });
  await loadSync();
  if (openStorage === 'drive') await loadDrive();
  toast(r.added
    ? `Добавлено записей: ${r.added} из ${r.total}`
    : 'Нового ничего не нашлось — у вас уже всё есть');
}));

let accessData = null;

async function loadAccess() {
  accessData = await api('/api/access', { chatId: activeStorageChat() }).catch((err) => {
    toast(err.message, true);
    return null;
  });
  if (!accessData) return;

  // Человек должен видеть, куда именно он сейчас кого-то пускает
  const lead = $('#accessLead');
  lead.textContent = 'Кого вы пускаете в ';
  const where = document.createElement('b');
  where.textContent = storageById(openStorage)?.title ?? 'хранилище';
  lead.append(
    where,
    '. Ссылка-приглашение со своим сроком: когда срок выходит, программа убирает человека из чата — ',
    Object.assign(document.createElement('b'), { textContent: 'убирает, а не банит' }),
    ': захотите — пустите снова по новой ссылке.',
  );

  renderAccessPresets();

  const live = accessData.guests.filter((g) => !g.expired).length;
  $('#accessNumbers').innerHTML = `
    <div class="stat"><b>${live}</b><small>гостей с открытым доступом</small></div>
    <div class="stat"><b>${accessData.invites.filter((i) => !i.dead).length}</b><small>действующих ссылок</small></div>`;

  renderAccessLinks();
  renderAccessGuests();
}

function renderAccessPresets() {
  const seg = $('#segAccess');
  if (seg.children.length) return;
  for (const [i, preset] of (accessData?.presets ?? []).entries()) {
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = 'accpreset';
    input.value = preset.id;
    if (preset.id === 'week') input.checked = true;
    const span = document.createElement('span');
    span.textContent = preset.label;
    label.append(input, span);
    seg.append(label);
    void i;
  }
}

function renderAccessLinks() {
  const box = $('#accessLinks');
  box.innerHTML = '';
  if (!accessData.invites.length) {
    box.innerHTML = '<div class="row"><div class="row-label"><b>Ссылок пока нет</b><small>Создайте выше — и отправьте тому, кого пускаете</small></div></div>';
    return;
  }

  for (const invite of accessData.invites) {
    const row = document.createElement('div');
    row.className = 'row';
    row.innerHTML = '<div class="row-label"><b></b><small></small></div>';
    row.querySelector('b').textContent = invite.name || 'Без названия';
    row.querySelector('small').textContent =
      `Доступ: ${invite.accessLabel} · ссылка ${invite.dead ? 'уже не работает' : `живёт ${invite.linkLeft}`}` +
      `${invite.used ? ` · вошли: ${invite.used}` : ''}`;

    const side = document.createElement('div');
    side.className = 'row-side';

    const copy = document.createElement('button');
    copy.className = 'btn btn-small';
    copy.textContent = 'Скопировать';
    copy.disabled = invite.dead;
    copy.addEventListener('click', () => guard(copy, async () => {
      await navigator.clipboard.writeText(invite.link);
      toast('Ссылка скопирована — отправьте её тому, кого пускаете');
    }));

    const revoke = document.createElement('button');
    revoke.className = 'btn btn-small btn-danger';
    revoke.textContent = 'Отозвать';
    revoke.addEventListener('click', () => guard(revoke, async () => {
      accessData = await api('/api/access/revoke', { link: invite.link, chatId: activeStorageChat() });
      renderAccessLinks();
      toast('Ссылка отозвана — по ней больше не войти');
    }));

    side.append(copy, revoke);
    row.append(side);
    box.append(row);
  }
}

function renderAccessGuests() {
  const box = $('#accessGuests');
  box.innerHTML = '';
  if (!accessData.guests.length) {
    box.innerHTML = '<div class="row"><div class="row-label"><b>Гостей нет</b><small>Никто ещё не вошёл по вашим ссылкам</small></div></div>';
    return;
  }

  for (const guest of accessData.guests) {
    const row = document.createElement('div');
    row.className = 'row';

    const avatar = makeAvatar({
      key: guest.user_id,
      letter: guest.username ?? guest.name,
      photo: `/api/user-photo?id=${encodeURIComponent(guest.user_id)}`,
    });

    const label = document.createElement('div');
    label.className = 'row-label';
    const title = document.createElement('b');
    title.textContent = guest.username ? `@${guest.username}` : guest.name;
    const sub = document.createElement('small');
    sub.textContent = `${guest.expired ? 'срок истёк — уберём при ближайшей проверке' : `осталось ${guest.left}`}` +
      `${guest.invite_name ? ` · по ссылке «${guest.invite_name}»` : ''}`;
    label.append(title, sub);

    const side = document.createElement('div');
    side.className = 'row-side';

    const extend = document.createElement('button');
    extend.className = 'btn btn-small';
    extend.textContent = 'Продлить';
    extend.addEventListener('click', () => guard(extend, async () => {
      const picked = await pickFromList({
        title: `Продлить доступ: ${guest.name}`,
        text: 'На сколько добавить времени.',
        items: accessData.presets.map((p) => ({ id: p.id, label: p.label })),
        empty: '',
      });
      if (!picked) return;
      accessData = await api('/api/access/extend', { userId: guest.user_id, preset: picked.id, chatId: activeStorageChat() });
      renderAccessGuests();
      toast('Доступ продлён');
    }));

    const kick = document.createElement('button');
    kick.className = 'btn btn-small btn-danger';
    kick.textContent = 'Закрыть доступ';
    kick.addEventListener('click', () => guard(kick, async () => {
      const ok = await askConfirm({
        title: `Закрыть доступ: ${guest.name}?`,
        text: 'Человека уберут из чата. Бана не будет — по новой ссылке он сможет войти снова.',
        icon: 'door',
        okText: 'Закрыть доступ',
        danger: true,
      });
      if (!ok) return;
      accessData = await api('/api/access/kick', { userId: guest.user_id, chatId: activeStorageChat() });
      renderAccessGuests();
      toast('Доступ закрыт, человек не забанен');
    }));

    side.append(extend, kick);
    row.append(avatar, label, side);
    box.append(row);
  }
}

$('#accessCreate').addEventListener('click', (e) => guard(e.target, async () => {
  const preset = $('#segAccess input:checked')?.value ?? 'week';
  const limit = Number($('#segLimit input:checked')?.value ?? 1);
  const life = Number($('#segLinkLife input:checked')?.value ?? 48);

  const res = await api('/api/access/link', {
    chatId: activeStorageChat(),
    name: $('#accessName').value.trim() || undefined,
    preset,
    memberLimit: limit || null,
    linkHours: life || null,
  });

  accessData = res;
  $('#accessName').value = '';
  renderAccessLinks();
  renderAccessGuests();

  await navigator.clipboard.writeText(res.invite.link).catch(() => {});
  toast('Ссылка создана и скопирована');
}));

$('#accessSweep').addEventListener('click', (e) => guard(e.target, async () => {
  const r = await api('/api/access/sweep', { chatId: activeStorageChat() });
  accessData = r;
  renderAccessLinks();
  renderAccessGuests();
  toast(r.removed.length ? `Убрано по сроку: ${r.removed.length}` : 'Все сроки в порядке');
}));

/* ── экран замка ─────────────────────────────────────────────────────────── */

let lockTarget = null;

let lockField = null;

function showLock({ name, method, pinLength = 4, canCode, label }) {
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
  captionSamples = null;
  archiveOffset = 0;
  profileData = null;
  await refresh();
  toast(`Профиль: ${label}`);
  show('start');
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
  captionSamples = null;
  await refresh();
  toast('Добро пожаловать');
  show('start');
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
let archiveTotal = 0;

function statusBadge(status) {
  const map = { sent: ['ok', 'в архиве'], failed: ['err', 'ошибка'], skipped: ['warn', 'пропущен'], pending: ['', 'в очереди'] };
  return map[status] ?? ['', status];
}

/**
 * Значок вида файла вместо картинки. Настоящие миниатюры программа больше
 * не тянет: на страницу их приходило до сотни разом, и Telegram за такой
 * поток запросов сажает бота на flood limit — вместе с отправкой архива.
 * Сам снимок в один щелчок открывается в Telegram по ссылке.
 *
 * Рисуем тем же fileGlyph, что и диск: один язык значков на всю программу.
 */
function thumbFor(r, big = false) {
  const glyph = fileGlyph(r.name ?? '', { kind: r.file_type ?? r.kind });
  glyph.classList.add(big ? 'glyph-lg' : 'glyph-sm');
  return glyph;
}

function appendArchiveRows(rows) {
  const box = $('#archiveRows');
  for (const r of rows) {
    const row = document.createElement('div');
    row.className = 'row';
    row.innerHTML = '<div class="row-label"><b></b><small></small></div><span class="pill"></span>';
    row.prepend(thumbFor(r));

    const title = row.querySelector('b');
    if (r.link) {
      // Ссылка строится из уже сохранённых chat_id и message_id — открывается само сообщение
      const a = document.createElement('a');
      a.href = r.link;
      a.target = '_blank';
      a.rel = 'noopener';
      a.textContent = r.rel_path || r.name;
      title.append(a);
    } else {
      title.textContent = r.rel_path || r.name;
    }
    const when = r.taken_at ? new Date(r.taken_at).toLocaleString('ru-RU', { dateStyle: 'medium', timeStyle: 'short' }) : '—';
    row.querySelector('small').textContent =
      `${when} · ${humanSize(r.size)}${r.message_id ? ` · сообщение ${r.message_id}` : ''}${r.last_error ? ` · ${r.last_error}` : ''}`;
    const [cls, text] = statusBadge(r.status);
    const badge = row.querySelector('.pill');
    badge.className = `pill ${cls}`;
    badge.textContent = text;

    if (r.link) {
      const open = document.createElement('a');
      open.className = 'tg-link';
      open.href = r.link;
      open.target = '_blank';
      open.rel = 'noopener';
      open.textContent = 'открыть ↗';
      row.append(open);
    }
    box.append(row);
  }
  archiveOffset += rows.length;
  updateArchiveFooter();
}

function updateArchiveFooter() {
  const more = archiveOffset < archiveTotal;
  $('#archiveMoreRow').hidden = archiveTotal === 0;
  $('#archiveMore').hidden = !more;
  $('#archiveCounter').textContent = archiveTotal
    ? `Показано ${archiveOffset} из ${archiveTotal}`
    : '';
}

function archiveFilter() {
  return {
    query: $('#archiveSearch')?.value.trim() ?? '',
    status: $('#segArchiveStatus input:checked')?.value ?? '',
  };
}

async function loadMoreArchive() {
  const page = await api('/api/archive/rows', { offset: archiveOffset, limit: 100, ...archiveFilter() });
  archiveTotal = page.total;
  appendArchiveRows(page.rows);
}

/** Перезапрашивает список с нуля — при поиске и смене фильтра. */
async function reloadArchiveRows() {
  const { query, status } = archiveFilter();
  const page = await api('/api/archive/rows', { offset: 0, limit: 100, query, status });

  const box = $('#archiveRows');
  box.innerHTML = '';
  archiveOffset = 0;
  archiveTotal = page.total;

  if (!page.rows.length) {
    box.innerHTML = '<div class="row"><div class="row-label"><b>Ничего не нашлось</b><small>Попробуйте другое слово или уберите фильтр</small></div></div>';
    updateArchiveFooter();
  } else {
    appendArchiveRows(page.rows);
  }

  $('#archiveRowsTitle').textContent = query || status
    ? `Найдено записей: ${archiveTotal}`
    : `Что внутри · всего записей ${archiveTotal}`;
}

let searchTimer = null;
$('#archiveSearch').addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => guard(null, reloadArchiveRows), 300);
});
$$('#segArchiveStatus input').forEach((i) =>
  i.addEventListener('change', () => guard(null, reloadArchiveRows)));

async function loadArchive() {
  const a = await api('/api/archive').catch((err) => {
    toast(err.message, true);
    return null;
  });
  if (!a) return;

  restoreArchiveCount = a.restoreCount;
  renderRestore(lastJob ?? {});
  const sent = a.byStatus.find((r) => r.status === 'sent');
  const failed = a.byStatus.find((r) => r.status === 'failed');
  const empty = !a.total.n;

  $('#archiveNumbers').innerHTML = empty
    ? '<div class="stat wide"><b>Пусто</b><small>Ещё ничего не отправлено — база создана, но записей в ней нет</small></div>'
    : `
      <div class="stat"><b>${sent?.n ?? 0}</b><small>файлов в архиве</small></div>
      <div class="stat"><b>${humanSize(sent?.bytes ?? 0)}</b><small>общий объём</small></div>
      <div class="stat"><b>${a.fileIds?.with_file_id ?? 0}</b><small>можно переслать мгновенно</small></div>
      <div class="stat"><b>${a.byYear.length}</b><small>${a.byYear.length ? `лет: ${a.byYear.map((y) => y.year).join(', ')}` : 'лет в архиве'}</small></div>`;

  const rows = $('#archiveRows');
  rows.innerHTML = '';
  archiveOffset = 0;
  archiveTotal = a.page?.total ?? 0;

  if (empty) {
    rows.innerHTML = '<div class="row"><div class="row-label"><b>Записей нет</b><small>Как только отправите первый файл, он появится здесь</small></div></div>';
    $('#archiveRowsTitle').textContent = 'Что внутри';
    updateArchiveFooter();
  } else {
    $('#archiveRowsTitle').textContent = `Что внутри · всего записей ${archiveTotal}`;
    if (failed?.n) {
      const row = document.createElement('div');
      row.className = 'row';
      row.innerHTML = '<div class="row-label"><b></b><small>Можно попробовать ещё раз кнопкой «Повторить отправку»</small></div>';
      row.querySelector('b').textContent = `С ошибкой: ${failed.n}`;
      rows.append(row);
    }
    // Первая сотня приехала вместе со сводкой, остальное — по кнопке
    appendArchiveRows(a.page?.rows ?? []);
  }

  $('#dbPath').textContent = a.path;
  $('#dbMeta').textContent = `${humanSize(a.fileSize)} · ${a.driver}${a.topics.length ? ` · топиков: ${a.topics.length}` : ''}`;
}

$('#archiveMore').addEventListener('click', (e) => guard(e.target, loadMoreArchive));

$('#refreshArchive').addEventListener('click', (e) => guard(e.target, loadArchive));

/* ── загрузка с телефона или диска ───────────────────────────────────────── */

let restoreArchiveCount = null;
let connectingRestoreBot = false;

function renderRestore(job) {
  const settings = state?.settings ?? {};
  const configured = Boolean(settings.chatId);
  const hasFiles = restoreArchiveCount > 0;
  const needsBot = !settings.botTokenSet && (!configured || !hasFiles);
  const active = job.mode === 'restore' || job.finished === 'restore';
  const result = active ? job.result : null;
  const step = !configured || needsBot ? 'restoreStepChat' : hasFiles ? 'restoreStepDownload' : 'restoreStepFind';
  for (const item of $$('.workflow-steps li')) {
    if (item.id === step) item.setAttribute('aria-current', 'step');
    else item.removeAttribute('aria-current');
  }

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

async function runChecks() {
  try {
    await refresh();
    const c = await api('/api/checks', {});
    const s = state?.settings ?? {};

    if (c.bot?.ok) { pill($('#sumBot'), 'ok', 'готов'); $('#sumBotText').textContent = `@${c.bot.username}`; }
    else { pill($('#sumBot'), 'err', 'нет'); $('#sumBotText').textContent = c.bot?.problem ?? 'токен не задан'; }

    if (c.chat?.ok) { pill($('#sumChat'), 'ok', 'готов'); $('#sumChatText').textContent = `${c.chat.title}${c.chat.isForum ? ' · с темами' : ''}`; }
    else {
      pill($('#sumChat'), s.chatId ? 'warn' : 'err', s.chatId ? 'не проверен' : 'нет');
      const title = s.chats?.[String(s.chatId)]?.title || s.chatTitle || s.chatId;
      $('#sumChatText').textContent = s.chatId ? [title, c.chat?.problem].filter(Boolean).join(' · ') : 'Чат не выбран';
    }

    if (c.account?.ok) { pill($('#sumAcc'), 'ok', 'готов'); $('#sumAccText').textContent = c.account.name || c.account.username || 'подключён'; }
    else { pill($('#sumAcc'), 'warn', 'нет'); $('#sumAccText').textContent = 'файлы больше 50 МБ отправляться не будут'; }

    if (s.scanPaths?.length) { pill($('#sumPath'), 'ok', `${s.scanPaths.length}`); $('#sumPathText').textContent = s.scanPaths.join(', '); }
    else { pill($('#sumPath'), 'err', 'нет'); $('#sumPathText').textContent = 'папки не выбраны'; }
  } catch (err) {
    toast(err.message, true);
  }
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
  const originals = !$('#usePhotoSettings').checked;
  const hasScan = job.finished === 'scan' && !job.problem && job.summary?.count > 0;
  const scanReady = originals ? Boolean(job.preview && (hasScan || job.finished === 'send')) : hasScan;
  const sendResult = job.finished === 'send' ? job.result : null;
  const canSend = Boolean(state?.settings.chatId && (state.settings.botTokenSet || state.settings.sessionSet));
  const repeat = Boolean(sendResult && (sendResult.failed || sendResult.skipped || sendResult.processed < sendResult.total));
  const showSend = !running && canSend && (scanReady || (!originals && repeat));
  $('#usePhotoSettings').disabled = Boolean(running);
  $('#backupBot').hidden = Boolean(running || state?.settings.botTokenSet || state?.settings.sessionSet);
  $('#backupChat').hidden = Boolean(running || state?.settings.chatId || !$('#backupBot').hidden);
  $('#doScan').classList.toggle('btn-primary', !showSend || !repeat);
  $('#doScan').hidden = Boolean(showSend && !sendResult);
  $('#doScan').disabled = Boolean(running || !paths.length);
  $('#doSend').hidden = !showSend || Boolean(sendResult && !repeat);
  $('#doSend').textContent = repeat ? 'Повторить отправку' : originals ? 'Сохранить оригиналы' : 'Отправить в Telegram';
  $('#goRestore').hidden = !sendResult || !(sendResult.sent || sendResult.duplicates);
  $('#backupIndex').hidden = $('#goRestore').hidden || !state?.settings.botTokenSet;
  let instructions = 'Проверьте папки, чтобы увидеть количество файлов и общий объём.';
  if (running && job.mode !== 'restore') {
    instructions = 'Идёт обработка файлов. Ниже появится результат.';
  } else if (!paths.length) {
    instructions = 'Добавьте папку с фото и видео.';
  } else if (sendResult) {
    instructions = 'После первой отправки сохраните список для восстановления на другом компьютере.';
  } else if (job.finished === 'scan' && !job.problem && job.summary?.count === 0) {
    instructions = 'В выбранных папках нет фото и видео. Выберите другие папки или проверьте диск.';
  } else if (!canSend) {
    instructions = 'Для отправки подключите Telegram и выберите чат для копии.';
  } else if (showSend) {
    instructions = originals
      ? 'Оригиналы будут загружены в указанный чат без сжатия.'
      : 'Проверьте сводку и начните отправку.';
  }
  $('#backupNext').textContent = instructions;
  $('#backupResult').hidden = !sendResult;
  if (sendResult) {
    const remaining = sendResult.total - sendResult.processed;
    const counts = `Сохранено: ${sendResult.sent}. Уже были в архиве: ${sendResult.duplicates}. Пропущено: ${sendResult.skipped ?? 0}. Ошибки: ${sendResult.failed}. Не обработано: ${remaining}.`;
    $('#backupResult').textContent = sendResult.stopped ? `Отправка остановлена. ${counts}` : counts;
  }
  renderRestore(job);
  $('#doStop').hidden = !(running && job.mode === 'send');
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
  await api('/api/scan', { originals: !$('#usePhotoSettings').checked });
  toast('Считаю файлы — это может занять пару минут');
  startPolling();
}));

$('#doSend').addEventListener('click', (e) => guard(e.target, async () => {
  await api('/api/send', { originals: !$('#usePhotoSettings').checked, preview: lastJob?.preview });
  toast('Отправка началась. Можно закрыть вкладку — программа продолжит');
  startPolling();
}));

$('#usePhotoSettings').addEventListener('change', () => {
  lastJob = null;
  renderJob({});
});

$('#saveBackupIndex').addEventListener('click', (e) => guard(e.currentTarget, async () => {
  const { rows, pinned, messageId } = await api('/api/sync/publish', { storage: 'photos' });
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
    await loadArchive();
    status.textContent = total ? `В копии файлов: ${total}.` : 'В списке нет файлов для восстановления.';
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
  await loadArchive();
}

$('#restoreBot').addEventListener('click', () => {
  connectingRestoreBot = true;
  show('bot');
});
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

$('#doCleanup').addEventListener('click', (e) => guard(e.target, async () => {
  const r = await api('/api/cleanup', { apply: false });
  if (!r.found) {
    $('#cleanupText').textContent = 'Лишних видео нет — всё аккуратно';
    toast('Дублей не нашлось');
    return;
  }
  $('#cleanupText').textContent = `Нашлось лишних видео: ${r.found}. ${r.items.slice(0, 2).join('; ')}`;
  const ok = await askConfirm({
    title: 'Убрать лишние видео?',
    text: `Найдено ${r.found} видео Live Photo, которые ушли отдельными сообщениями. Их сообщения будут удалены из группы, сами файлы на диске останутся.`,
    icon: 'videoX',
    okText: 'Удалить',
    danger: true,
  });
  if (ok) {
    const applied = await api('/api/cleanup', { apply: true });
    $('#cleanupText').textContent = `Удалено: ${applied.deleted}`;
    toast(`Удалено сообщений: ${applied.deleted}`);
  }
}));

/* ── старт ───────────────────────────────────────────────────────────────── */

renderAppNav();

refresh()
  .then(async () => {
    if (state.locked) {
      const me = state.profiles.find((p) => p.active);
      showLock({ name: state.profile, method: me?.lock ?? 'pin', pinLength: me?.pinLength ?? 4, canCode: true, label: me?.displayName });
      return null;
    }
    // Не настроенное облако открываем сразу на настройке, готовое — на главной
    const ready = state.settings.botTokenSet && state.settings.chatId;
    if (!ready) {
      show('start');
    } else {
      await loadHome();
    }
    return api('/api/job').then((j) => { lastJob = j; renderJob(j); if (j.running) startPolling(); }).catch(() => {});
  })
  .catch((err) => toast(err.message, true));
