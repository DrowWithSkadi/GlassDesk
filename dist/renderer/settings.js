/* Окно настроек GlassDesk */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const ln = Icons.line, esc = GD.esc;

const SECTIONS = [
  ['home','Главная','home'],['themes','Темы','layers'],['wallpaper','Обои','wallpaper'],['packs','Иконки','packs'],
  ['pointer','Курсоры','cursor'],['glass','Стекло и цвет','palette'],['widgets','Виджеты','widgets'],
  ['topbar','Верхняя панель','top'],['dock','Нижняя панель','dock'],['effects','Эффекты','stars'],['system','Система','system']
];
const ALIAS = { welcome: 'home', about: 'system' };
const WDESC = {
  clock: 'Крупное время и дата', analog: 'Циферблат с плавной стрелкой', calendar: 'Месяц, планы и расписание по ссылке', weather: 'Сейчас, по часам и на неделю',
  notes: 'Быстрые заметки с датами', todo: 'Список дел с галочками', photo: 'Твои фото, сменяют друг друга', countdown: 'Сколько осталось до события',
  music: 'Обложка, перемотка, полоски в такт', text: 'Крупная надпись на столе', pomodoro: 'Два таймера и ещё пять в запасе', ringclock: 'Секундомер или таймер в кольце', dayname: 'День недели крупными буквами', folder: 'Недавние программы и поиск',
};
const SIZE_RU = { small: 'Маленький', medium: 'Средний', large: 'Большой', xl: 'Широкий' };
const SZ = (s) => ({ small: 'S', medium: 'M', xl: 'XL' }[s] || 'L');

let cur = new URLSearchParams(location.search).get('s') || window.__GD_SECTION || 'home', editMode = false;
let upd = { status: 'idle' };

const get = (p) => p.split('.').reduce((o, k) => (o ? o[k] : undefined), GD.cfg);
const tSet = {};
function setK(path, v, delay = 0) {
  const keys = path.split('.'), patch = {}; let a = patch, b = GD.cfg;
  keys.forEach((k, i) => { if (i === keys.length - 1) { a[k] = v; b[k] = v; } else { a = a[k] = {}; b = b[k] || (b[k] = {}); } });
  GD.applyVars(); GD.updateGlass();
  if(path.startsWith('bar.') && $('.barScene'))$('.barScene').innerHTML=topPreview();
  clearTimeout(tSet[path]);
  if (delay) tSet[path] = setTimeout(() => api.setConfig(patch), delay); else api.setConfig(patch);
}

/* ---------- Кирпичики ---------- */
const FMT = { pct: (v) => v + '%', px: (v) => v + ' px', mag: (v) => Math.round(v * 100) + '%' };
const sw = (k, label = '') => `<label class="sw"><input type="checkbox" data-k="${k}" aria-label="${esc(label)}" ${get(k) ? 'checked' : ''}><span></span></label>`;
const range = (k, min, max, step, f) => `<input type="range" data-k="${k}" min="${min}" max="${max}" step="${step}" value="${get(k)}" data-f="${f}"><span class="val" data-for="${k}">${FMT[f](get(k))}</span>`;
const seg = (attr, val, opts) => `<div class="seg" ${attr}>${opts.map(([v, l]) => `<button data-v="${v}" class="${val === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
const row = (t, ctl, note) => `<div class="row" data-t="${esc(t)}"><div class="g">${t}${note ? `<small>${note}</small>` : ''}</div>${ctl}</div>`;
const more = (t, body) => `<details class="box"><summary>${t}${ln('chev', 16)}</summary><div class="in">${body}</div></details>`;
const keys = (...k) => `<span>${k.map((x) => `<kbd>${x}</kbd>`).join(' ')}</span>`;
const iconOf = (it) => GD.dockIcon(it);

const View = {themes:()=>Themes.view()};

/* ---------- Главная ---------- */
function miniDesk() {
  const D = GD.display, S = GD.state.sizes, pc = (v, t) => (v / t * 100).toFixed(2) + '%';
  const widgets = GD.widgetsFor(GD.state.wallpaper?.slots?.[0] ?? 0);
  const positions = GD.widgetLayout(widgets,S,D.width,D.height-1);
  const ws = widgets.map((w) => { const pos = positions.get(w.id); const [a, b] = S[w.size] || S.small; return `<div class="mw${w.opts && w.opts.bare ? ' bare' : ''}" title="${esc((GD.state.types[w.type] || {}).name || '')}" style="left:${pc(pos.x, D.width)};top:${pc(pos.y, D.height)};width:${pc(a, D.width)};height:${pc(b, D.height)}">${ln(w.type, 18)}</div>`; }).join('');
  const dk = GD.cfg.dock.enabled ? `<div class="md">${GD.cfg.dock.items.slice(0, 12).map((i) => `<i>${iconOf(i)}</i>`).join('')}</div>` : '';
  return `<div class="stage desk${GD.cfg.effects.snow && GD.cfg.effects.snowSettle ? ' snow' : ''}" style="aspect-ratio:${D.width}/${D.height}"><div class="w"></div>${ws}${dk}</div>`;
}
View.home = () => {
  const q = (k, t, ic) => `<div class="box qk" data-t="${t}"><div class="t">${ln(ic, 20)}${sw(k, t)}</div>${t}</div>`;
  return `<h2>Твой рабочий стол</h2>${miniDesk()}
  <div class="quick"><button id="winterShortcut" class="box qk"><span class="t">${ln('snow',20)}${ln('chev',16)}</span>Зимняя тема</button>${q('bar.enabled', 'Верхняя панель', 'top')}${q('dock.enabled', 'Нижняя панель', 'dock')}${q('system.autostart', 'Запуск с Windows', 'power')}</div>
  <h3>Обновления</h3><div class="box">${updRow()}</div>
  <h3>Быстрые действия</h3><div class="box">
    ${row('Меню виджета', '<span class="val">правый клик</span>', 'Размер, открыть, убрать. Всё в одном месте')}
    ${row('Открыть виджет', '<span class="val">двойной клик</span>', 'Заметки, календарь, таймеры и фото разворачиваются в окно')}
    ${row('Все программы', keys('Ctrl', 'Alt', 'A'), 'Или прокрути колёсико над панелью')}
    ${row('Переставить виджеты', keys('Ctrl', 'Alt', 'W'))}
  </div>`;
};

/* ---------- Виджеты ---------- */
const T_ = (x, y, s, t, o = 1, w = 600, a = 'start') => `<text x="${x}" y="${y}" font-size="${s}" font-weight="${w}" text-anchor="${a}" fill="#fff" fill-opacity="${o}" font-family="Inter">${t}</text>`;
const bars = (x, y, w, n, g = 9) => Array.from({ length: n }, (_, i) => `<rect x="${x}" y="${y + i * g}" width="${w * [1, .72, .86][i % 3]}" height="3" rx="1.5" fill="#fff" fill-opacity="${i ? .45 : .85}"/>`).join('');
const AC = 'rgb(186,220,245)';
const THUMB = {
  clock: T_(0, 26, 28, '20:42', 1, 300) + T_(1, 40, 8, 'Вторник, 22 декабря', .7), text: T_(0, 20, 20, 'peace', 1, 700) + T_(0, 39, 20, 'of mind', .55, 700),
  analog: `<circle cx="28" cy="26" r="24" fill="none" stroke="#fff" stroke-opacity=".5"/><path d="M28 26V11M28 26l10 6" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/><path d="M28 26 16 40" stroke="${AC}" stroke-linecap="round"/>`,
  calendar: T_(0, 9, 9, 'Декабрь') + Array.from({ length: 21 }, (_, i) => i === 9 ? `<circle cx="${4 + (i % 7) * 12}" cy="${21 + Math.floor(i / 7) * 12}" r="5" fill="${AC}"/>` : `<circle cx="${4 + (i % 7) * 12}" cy="${21 + Math.floor(i / 7) * 12}" r="1.900" fill="#fff" fill-opacity=".7"/>`).join(''),
  weather: T_(0, 26, 28, '−4°', 1, 300) + `<g transform="translate(56 2) scale(1.150)" fill="none" stroke="${AC}" stroke-width="1.600">${ln('weather').replace(/<\/?svg[^>]*>/g, '')}</g>` + T_(1, 42, 8, 'Снег', .7),
  notes: bars(0, 2, 82, 5), todo: [0, 1, 2].map((i) => `<circle cx="5" cy="${7 + i * 16}" r="4.500" fill="${i ? 'none' : AC}" stroke="${i ? '#fff' : AC}" stroke-opacity=".7"/><rect x="16" y="${5.5 + i * 16}" width="${[58, 66, 46][i]}" height="3" rx="1.500" fill="#fff" fill-opacity="${i ? .8 : .4}"/>`).join(''),
  photo: `<rect width="84" height="46" rx="6" fill="#7fa3c2"/><circle cx="62" cy="13" r="6" fill="#fff" fill-opacity=".85"/><path d="M0 40 24 18l16 15 12-9 32 22H6a6 6 0 0 1-6-6z" fill="#2f4a63"/>`,
  countdown: ['09', '03', '17'].map((t, i) => `<rect x="${i * 30}" y="4" width="26" height="28" rx="5" fill="#0b0f16" fill-opacity=".6"/>` + T_(13 + i * 30, 23, 15, t, 1, 700, 'middle')).join('') + T_(0, 44, 8, 'до Нового года', .7),
  music: `<rect width="42" height="42" rx="7" fill="#7fa3c2"/><path d="M0 34 14 20l10 9 8-6 10 9v3a7 7 0 0 1-7 7H7a7 7 0 0 1-7-7z" fill="#2f4a63"/>` + bars(52, 8, 34, 2) + [9, 15, 11, 6].map((h, i) => `<rect x="${52 + i * 7}" y="${40 - h}" width="4" height="${h}" rx="2" fill="${AC}"/>`).join(''),
  pomodoro: `<circle cx="28" cy="26" r="22" fill="none" stroke="#fff" stroke-opacity=".2" stroke-width="4"/><path d="M28 4a22 22 0 1 1-20.900 15.200" fill="none" stroke="${AC}" stroke-width="4" stroke-linecap="round"/>` + T_(28, 30, 11, '25:00', 1, 500, 'middle'),
  ringclock: `<circle cx="28" cy="26" r="22" fill="none" stroke="#fff" stroke-opacity=".75" stroke-width="3" stroke-dasharray="1 5.900" stroke-linecap="round"/>` + T_(28, 30, 12, '00:42', 1, 300, 'middle'),
  dayname: T_(45, 24, 12, 'В Т О Р Н И К', 1, 400, 'middle') + T_(44, 38, 7, '22 ДЕКАБРЯ', .75, 600, 'middle'),
  folder: [0, 1, 2, 3].map((i) => `<rect x="${(i % 2) * 26}" y="${Math.floor(i / 2) * 25}" width="21" height="21" rx="6" fill="${i ? '#fff' : AC}" fill-opacity="${[1, .85, .85, .45][i]}"/>`).join(''),
};
const THW = { analog: 56, pomodoro: 56, ringclock: 56, folder: 47, text: 74 };
const thumb = (t) => `<div class="th"><div class="cardlet"${t === 'dayname' || t === 'text' ? ' style="background:none;box-shadow:none;backdrop-filter:none"' : ''}><svg width="${(THW[t] || 90) * 1.25}" height="60" viewBox="0 0 ${THW[t] || 90} 50">${THUMB[t] || ''}</svg></div></div>`;
let openW = null, widgetScreen = null;
View.widgets = () => {
  const wall = GD.state.wallpaper || {};
  const slots = wall.slots?.length ? wall.slots : Array.from({length:wall.screens || 1}, (_,i)=>i);
  if (!slots.includes(widgetScreen)) { widgetScreen = slots[0]; openW = null; }
  const choices = slots.map((slot,i)=>[String(slot),i ? 'Экран '+(i+1) : 'Основной']);
  const target = slots.length > 3
    ? `<select id="widgetMonitor" class="btn" aria-label="Экран для виджетов">${choices.map(([slot,title])=>`<option value="${slot}" ${Number(slot)===widgetScreen?'selected':''}>${title}</option>`).join('')}</select>`
    : slots.length > 1 ? seg('data-screenpicker',String(widgetScreen),choices) : '';
  const T = GD.state.types, wx = GD.cfg.weather || {};
  const list = GD.widgetsFor(widgetScreen).map((w) => {
    const t = T[w.type]; if (!t) return '';
    const o = w.opts || {}, x = [];
    if (w.type === 'photo') { const n = (o.files || []).length; x.push(`<button class="btn sm" data-photo="${w.id}">${ln('plus', 15)}Добавить фото</button>${n ? `<span>${n} фото</span><button class="btn sm red" data-photoclr="${w.id}">Очистить</button>` : ''}`, `<label>Менять каждые ${seg(`data-opt="${w.id}" data-f="interval" data-num="1"`, o.interval || 8, [5, 8, 15, 30].map((v) => [v, v + ' с']))}</label>`); }
    if (w.type === 'text') x.push(`<input type="text" data-wopt="${w.id}" value="${esc((o.text || '').replace(/\n/g, ' / '))}" placeholder="Текст, косая черта переносит строку" style="width:300px">`);
    if (w.type === 'music') x.push(`<label>Вид ${seg(`data-opt="${w.id}" data-f="style"`, o.style === 'vinyl' ? 'vinyl' : 'cover', [['cover', 'Обложка'], ['vinyl', 'Винил']])}</label>`);
    if (w.type === 'countdown' && w.size !== 'small') x.push(`<label>Цифры ${seg(`data-opt="${w.id}" data-f="style"`, o.style || 'flip', [['flip', 'Перекидные'], ['plain', 'Обычные']])}</label>`);
    if (w.type === 'dayname') x.push(`<label>Язык ${seg(`data-opt="${w.id}" data-f="lang"`, o.lang || 'ru', [['ru', 'Русский'], ['en', 'English']])}</label>`);
    if (['clock', 'analog', 'calendar', 'text', 'countdown', 'weather', 'dayname', 'ringclock'].includes(w.type)) x.push(`<label><span class="sw"><input type="checkbox" data-bare="${w.id}" ${o.bare ? 'checked' : ''}><span></span></span>Без стекла, только текст</label>`);
    const op = openW === w.id;
    return `<div class="row" data-t="${esc(t.name)}"><div class="wi">${ln(w.type, 19)}</div><div class="g">${esc(t.name)}<small>${SIZE_RU[w.size]}</small></div>
      ${t.sizes.length > 1 ? seg(`data-wsize="${w.id}"`, w.size, t.sizes.map((s) => [s, SZ(s)])) : ''}
      ${x.length ? `<button class="btn sm" data-more="${w.id}">${op ? 'Свернуть' : 'Вид'}</button>` : ''}<button class="btn ic" data-del="${w.id}" title="Убрать">${ln('trash', 17)}</button></div>${op && x.length ? `<div class="ext">${x.join('')}</div>` : ''}`;
  }).join('') || '<div class="row"><div class="g" style="color:var(--fg3)">Пока пусто. Добавь первый виджет ниже.</div></div>';
  return `<div class="pageHeading"><h2>Виджеты</h2>${target}</div><h3 style="margin-top:0">На рабочем столе</h3><div class="box">${list}</div>
    <h3>Добавить</h3><div class="gal">${Object.entries(T).map(([k, t]) => `<div class="box gw" data-t="${esc(t.name)}">${thumb(k)}<b>${esc(t.name)}</b><p>${WDESC[k] || ''}</p><div class="sz">${t.sizes.map((s) => `<button data-add="${k}" data-size="${s}" title="Добавить: ${SIZE_RU[s].toLowerCase()}">${SZ(s)}</button>`).join('')}</div></div>`).join('')}</div>
    <h3>Город для погоды</h3><div class="box">${row('Город', `<input type="text" id="city" value="${esc(wx.name || wx.city || '')}" placeholder="Например, Таллин"><button class="btn" id="cityBtn">Найти</button>`, '<span id="cityNote">Погода берётся из Open-Meteo</span>')}</div>`;
};

/* ---------- Стекло и цвет ---------- */
function glassThumb(p) {
  const bg = p.style === 'light' ? `rgba(255,255,255,${Math.min(.8, .42 + p.tint / 100)})` : p.style === 'dark' ? `rgba(18,18,22,${Math.min(.85, .2 + p.tint / 100 + (p.shade || 0) / 200)})` : `linear-gradient(rgba(0,0,0,${(p.shade ?? 8) / 100}),rgba(0,0,0,${(p.shade ?? 8) / 100})),rgba(255,255,255,${p.tint / 100})`;
  return `<div class="th"><div class="gl" style="--r:${Math.round(p.radius / 2.200)}px;--sh:${(p.shine / 130).toFixed(2)};background:${bg};backdrop-filter:blur(${(p.blur / 3.500).toFixed(1)}px) saturate(${p.saturation}%);color:${p.style === 'light' ? '#14181e' : '#fff'}"><em>20:42</em></div></div>`;
}
View.glass = () => `<h2>Стекло и цвет</h2>
  <div class="stage pv"><div class="w wall-align" style="background-size:auto"></div><div class="pv-c" id="pv"><div class="pv-t" id="pvT"></div><div class="pv-d" id="pvD"></div></div></div>
  <h3>Готовые виды</h3><div class="picks">${Object.entries(GD.state.presets).map(([k, p]) => `<button class="pick ${GD.cfg.glass.preset === k ? 'on' : ''}" data-preset="${k}">${glassThumb(p)}<b>${esc(p.name)}</b></button>`).join('')}</div>
  <h3>Цвет акцента</h3><div class="box">${row('Акцент', `<div class="acc">${Object.entries(GD.ACCENTS).map(([k, [n, c]]) => `<button data-acc="${k}" style="--c:${c}" title="${n}" aria-label="${n}" class="${((GD.cfg.look || {}).accent || 'ice') === k ? 'on' : ''}"></button>`).join('')}</div>`, 'Один цвет на виджеты, панель и настройки')}</div>
  <h3>Настроить под себя</h3><div class="box">
    ${row('Непрозрачность фона виджетов', range('widgetOpacity', 0, 100, 1, 'pct'))}
    ${row('Непрозрачность фона дока', range('dockOpacity', 0, 100, 1, 'pct'))}
    ${row('Затемнение', range('glass.shade', 0, 50, 1, 'pct'), 'На светлых обоях стекло само темнеет ещё немного, чтобы текст читался')}
    ${row('Размытие', range('glass.blur', 0, 40, 1, 'px'))}
    ${row('Скругление углов', range('glass.radius', 8, 44, 1, 'px'))}
    ${row('Преломление по краю', range('glass.refraction', 0, 100, 1, 'pct'))}</div>
  <div style="height:10px"></div>${more('Тонкая настройка', `
    ${row('Тон', seg('data-k="glass.style"', get('glass.style'), [['clear', 'Прозрачный'], ['light', 'Светлый'], ['dark', 'Тёмный']]))}
    ${row('Кромка', range('glass.shine', 0, 100, 1, 'pct'), 'Яркость светлой линии по краю')}
    ${row('Молочность', range('glass.tint', 0, 60, 1, 'pct'))}
    ${row('Насыщенность фона', range('glass.saturation', 100, 250, 5, 'pct'))}
    ${row('Отражения', range('glass.glare', 0, 100, 1, 'pct'))}
    ${row('Зернистость', range('glass.noise', 0, 100, 1, 'pct'))}`)}`;

/* ---------- Обои ---------- */
View.pointer = () => {
  const size=GD.cfg.pointerSize||40;
  const current=GD.cfg.globalPointer&&GD.cursors[GD.cfg.pointerPack]?GD.cfg.pointerPack:'ice';
  return `<h2>Курсоры</h2>
    <div class="pinnedActions pointerLab">
      <div id="pointerStage" aria-label="Примерка курсора">
        <div><img alt=""></div><div><img alt=""></div>
      </div>
      <div class="pointerInfo">
        <div class="pointerName"><b id="pointerName"></b><span role="status" id="pointerStatus"></span></div>
        <label for="pointerSize">Размер <output id="pointerValue">${size} px</output></label>
        <input id="pointerSize" type="range" min="24" max="80" step="4" value="${size}">
        <div><button id="pointerReset" class="btn">Вернуть Windows</button><button class="btn pri" id="pointerApply">Применить</button></div>
      </div>
    </div>
    <p class="note">Проведи указателем по образцу для примерки. В Windows изменится основная стрелка на время работы GlassDesk. Указатели для текста и ссылок сохранятся.</p>
    ${[['Стрелки',0,12],['Жесты и инструменты',12,16],['Прицелы и символы',16,20]].map(([label,start,end])=>
      `<h3>${label}</h3><div class="choice-grid">${Object.entries(GD.cursors).slice(start,end).map(([id,[name]])=>
        `<button class="choice" data-pointer="${id}" aria-pressed="${current===id}"><img width="52" height="52" alt="" src="${GD.pointerURL(id)}">${name}</button>`).join('')}</div>`).join('')}
    <p class="note">Bibata · BreezeX · macOS · Fuchsia · GoogleDot · Rosé Pine</p>`;
};
View.packs = () => `<h2>Иконки</h2>${Themes.packs()}
  <p class="note">Для приложений без рисунка в наборе сохраняется их родной значок.</p><h3>Свои иконки в доке</h3><div class="box">${GD.cfg.dock.items.map((it,i) => row(esc(it.name),
    `<div style="display:flex;gap:8px"><div class="im" style="width:36px;height:36px">${GD.dockIcon(it)}</div><button class="btn" data-browse="${i}">Галерея</button><button class="btn" data-icon="${i}">Файл</button>${GD.cfg.customIcons?.[it.id] ? '<button class="btn" data-original="'+i+'">Сбросить</button>' : ''}</div>`)).join('')}</div><p class="note" id="iconError"></p>`;
function chooseIcon(id) {
  const file = document.createElement('input');
  file.type = 'file'; file.accept = 'image/png,image/jpeg,image/webp,image/x-icon';
  file.onchange = async () => {
    const f = file.files[0]; if (!f) return;
    try {
      if (f.size > 8388608) throw Error();
      const img = await createImageBitmap(f, {resizeWidth:128});
      const c = document.createElement('canvas'); c.width = c.height = 128;
      const scale = 128 / Math.max(img.width,img.height), w = img.width*scale, h = img.height*scale;
      c.getContext('2d').drawImage(img,(128-w)/2,(128-h)/2,w,h); img.close();
      await api.setConfig({customIcons:{[id]:c.toDataURL('image/png')}});
    } catch { const error = $('#iconError'); if (error) error.textContent = 'Не удалось прочитать файл. Выбери PNG, JPEG или WebP до 8 МБ.'; }
  };
  file.click();
}
View.wallpaper = () => {
  const w = GD.state.wallpaper || {};
  return `<h2>Обои</h2><div class="stage cur"><div class="w"></div><div class="btns"><button class="btn pri" data-act="wallFile">Выбрать картинку</button><button class="btn" data-act="wallSystem">Взять из Windows</button></div></div>
  <p class="note">Сейчас: ${w.mode === 'file' ? 'своя картинка' : 'обои Windows'}.</p>
<h3>Wallhaven · от Full HD</h3><form id="wallSearch" class="topic-list"><input type="text" aria-label="Поиск обоев" placeholder="Например, dark ocean" maxlength="48" style="flex:1"><button class="btn">Найти</button></form><div id="wallTopics" class="topic-list"></div><div id="walls" class="walls"></div><div class="row"><button id="prevWalls" class="btn">Назад</button><span class="g" id="wallInfo" aria-live="polite"></span><input type="number" id="wallPage" min="1" aria-label="Страница" style="width:76px"><button class="btn" id="jumpWalls">Перейти</button><button id="nextWalls" class="btn">Ещё варианты</button></div>
  <h3>Если картинка в стекле не совпадает с обоями</h3><div class="box">${row('Выровнять обои', '<button class="btn" data-act="wallFit">Выровнять</button>', 'Поставит обои Windows в режим «Заполнение»')}</div>`;
};

/* ---------- Панель ---------- */
const panelHeading=(key,name)=>`<div class="pageHeading"><h2>${name}</h2>${sw(key+'.enabled','Показывать · '+name)}</div>`;
const panelStyle = key=>`<h3>Стиль панели</h3><div class="seg styleSet" data-k="${key}.style">
  ${GD.panelStyles.map(([id,label])=>`<button data-v="${id}" class="${(GD.cfg[key].style||'glass')===id?'on':''}">
    <span class="stylePhoto ${key}"><span>${key==='bar'?ln('up',14)+ln('search',14)+'<i></i>'+ln('wifi',14)+ln('vol2',14):['files','library','settings','trash'].map(builtin=>'<i>'+iconOf({builtin})+'</i>').join('')}</span></span>
    <span class="optionName">${label}${ln('chosen',17)}</span></button>`).join('')}</div>`;
function topPreview(){
  const c=GD.cfg.bar;
  const left=GD.quick().map(id=>GD.actions[id][1]);
  const right=['wifi','bt','bri','vol','bat','bell','prefs'].filter(k=>c[k]===true)
    .map(k=>({bri:'sun',vol:'vol2',bat:'power',prefs:'menuSettings'}[k]||k));
  return `<div class="exampleBar" style="--opacity:${(c.opacity??92)/100}">
    ${c.pw?ln('power',16):''}${left.map(k=>ln(k,16)).join('')}${c.app?'<b>GlassDesk</b>':''}<i></i>
    ${c.lang?'RU':''}${right.map(k=>ln(k,16)+(c.percent&&k==='vol2'?' 62%':'')).join('')}${c.clock?' 15:42':''}</div>`;
}
View.topbar = () => {
  const active=GD.quick(), available=Object.keys(GD.actions).filter(k=>!active.includes(k));
  return `${panelHeading('bar','Верхняя панель')}
    <div class="barScene" aria-hidden="true">${topPreview()}</div>
    <div class="box">
    ${row('Когда показывать',seg('data-k="bar.mode"',GD.cfg.bar.mode||'auto',[['auto','У края экрана'],['always','Всегда']]),'Скрывается в полноэкранных приложениях')}
    ${row('Непрозрачность фона', range('bar.opacity', 0, 100, 1, 'pct'))}</div>
    ${panelStyle('bar')}
    <h3>Быстрые действия <small class="actionCount">${active.length} из ${Object.keys(GD.actions).length}</small></h3>
    ${active.length?'':'<p class="note">Выбери действия ниже, чтобы они появились слева на панели.</p>'}
    <div class="box actionsList">${active.map((id,i)=>row('<span class="orderNum">'+(i+1)+'</span>'+ln(GD.actions[id][1],18)+' '+GD.actions[id][0],
      `<button class="btn" data-quick="${id}" data-shift="-1" aria-label="Левее · ${GD.actions[id][0]}" ${i===0?'disabled':''}>${ln('previous',17)}</button>
       <button class="btn" data-quick="${id}" data-shift="1" aria-label="Правее · ${GD.actions[id][0]}" ${i===active.length-1?'disabled':''}>${ln('next',17)}</button>
       <button class="btn" data-quick="${id}" aria-label="Убрать · ${GD.actions[id][0]}">Убрать</button>`)).join('')}</div>
    ${available.length?'<h3>Добавить на панель</h3>':''}
    <div class="addActions">${available.map(k=>`<button class="btn" data-quick="${k}" aria-label="Добавить · ${GD.actions[k][0]}">${ln(GD.actions[k][1],18)}<span>${GD.actions[k][0]}</span>${ln('plus',16)}</button>`).join('')}</div>
    <h3>Системные элементы</h3><div class="box">
    ${row('Проценты рядом со значками', sw('bar.percent', 'Проценты рядом со значками'))}
    ${row('Название открытой программы', sw('bar.app', 'Название открытой программы'))}
    ${row('Язык клавиатуры', sw('bar.lang', 'Язык клавиатуры'))}
    ${row('Питание', sw('bar.pw', 'Питание'))}
    ${row('Wi-Fi', sw('bar.wifi', 'Wi-Fi'))}
    ${row('Bluetooth', sw('bar.bt', 'Bluetooth'))}
    ${row('Яркость', sw('bar.bri', 'Яркость'))}
    ${row('Звук и микшер', sw('bar.vol', 'Звук и микшер'))}
    ${row('Аккумулятор', sw('bar.bat', 'Аккумулятор'))}
    ${row('Уведомления', sw('bar.bell', 'Уведомления'))}
    ${row('Настройки GlassDesk', sw('bar.prefs', 'Настройки GlassDesk'))}
    ${row('Дата и время', sw('bar.clock', 'Дата и время'))}</div>
`;
};
View.dock = () => {
  const d = GD.cfg.dock, md = d.mode || 'smart';
  const pick = (v, t, n, th) => `<button class="pick ${md === v ? 'on' : ''}" data-mode="${v}"><div class="th">${th}</div><b>${t}</b><small>${n}</small></button>`;
  return `${panelHeading('dock','Нижняя панель')}<div class="stage dk"><div class="w" style="background-position:center 85%"></div><div class="hint">Проведи мышкой по значкам</div><div class="bar2" id="bar2">${d.items.slice(0, 11).map((i) => `<i>${iconOf(i)}</i>`).join('')}</div></div>
  <h3>Когда показывать</h3><div class="picks c3">${pick('smart', 'Умно', 'Уходит, если мешает окну', '<div class="win"></div><div class="bar dn anim"></div>')}${pick('always', 'Всегда', 'Стоит поверх окон', '<div class="win"></div><div class="bar"></div>')}${pick('autohide', 'Прятать', 'Только у нижнего края', '<div class="bar dn anim"></div>')}</div>
  <p class="note">Спрятанная панель выезжает, если подвести мышку к нижнему краю экрана. В играх на весь экран она не мешает.</p>
  ${panelStyle('dock')}
  <h3>Значки</h3><div class="box">
    ${row('Размер значков', range('dock.size', 36, 84, 1, 'px'))}
    ${row('Увеличение под мышкой', range('dock.magnify', 1, 2.2, 0.05, 'mag'))}
    ${row('Сворачивание в значок', sw('dockAnimation', 'Сворачивание в значок'), 'При нажатии на активную программу в доке. Учитывает системное ограничение анимации')}
    ${row('Картинки окон при наведении', sw('dockPreview', 'Картинки окон при наведении'), 'Наведи на открытую программу, и над панелью появится её окно')}
    ${row('Корзина', sw('dock.showTrash', 'Корзина'))}
    ${row('Спрятать панель задач Windows', sw('system.hideTaskbar', 'Спрятать панель задач Windows'), 'На всех экранах. Вернётся при выключении этой настройки или выходе из GlassDesk.')}</div>
  <h3>Закреплённые программы</h3><div class="box apps">${d.items.map((it, i) => `<div class="ap" draggable="true" data-id="${esc(it.id)}" data-i="${i}" title="${esc(it.path || it.name)}"><div class="im">${iconOf(it)}</div><span>${esc(it.name)}</span>${it.builtin === 'settings' ? '' : `<button class="rm" data-rm="${esc(it.id)}" title="Убрать">${ln('close', 13)}</button>`}</div>`).join('')}<button class="ap add" data-act="dockPick"><div class="im">${ln('plus', 20)}</div><span>Добавить</span></button></div>
  <p class="note">Открытые программы сами появляются на панели справа от черты. Чтобы закрепить, нажми на значок правой кнопкой или перетащи его к остальным. Точка под значком значит, что программа открыта: клик покажет её окно, ещё один клик свернёт.</p>`;
};

/* ---------- Эффекты ---------- */
const FXS = [['Погода', [['rain', 'Дождь', 'rain', 'Сила'], ['fog', 'Туман', 'fog', 'Густота']]],
  ['Небо и свет', [['stars', 'Звёзды', 'stars', 'Сколько'], ['aurora', 'Северное сияние', 'aurora', 'Яркость'], ['shooting', 'Падающие звёзды', 'comet', 'Как часто'], ['rays', 'Солнечные лучи', 'sun', 'Яркость'], ['dust', 'Пыль в луче света', 'dust', 'Сколько']]]];
View.effects = () => {
  const fx = ([k, t, ic, a]) => `<div class="box fx" data-t="${t}"><div class="t">${ln(ic, 20)}<div class="g">${t}</div>${sw('effects.' + k, t)}</div><div class="more"><div><span class="lab">${a}</span>${range(`effects.${k}Amount`, 10, 100, 1, 'pct')}</div></div></div>`;
  return `<h2>Эффекты</h2>` + FXS.map(([h, l]) => `<h3>${h}</h3><div class="fxs">${l.map(fx).join('')}</div>`).join('');
};

/* ---------- Система ---------- */
function updRow() {
  const v = esc(GD.state.version), s = upd.status, b = (a, t, p) => `<button class="btn ${p ? 'pri' : ''}" data-act="${a}">${t}</button>`;
  if (GD.state.preview) {
    const number = GD.state.previewNumber;
    const current = number ? 'GlassDesk Preview ' + esc(String(number)) : 'Локальная сборка';
    const version = esc(upd.version || '');
    const size = upd.size ? Math.ceil(upd.size/1048576)+' МБ' : '';
    const clock = upd.checked ? new Date(upd.checked).toLocaleTimeString('ru',{hour:'2-digit',minute:'2-digit'}) : '';
    const check = b('updCheck','Проверить обновления');
    const states = {
      idle: [current,'Канал Preview',check],
      checking: [current,'Проверяю новые сборки…'],
      latest: [current,'Установлена последняя Preview' + (clock?' · Проверено в '+clock:''),check],
      available: ['Доступна '+version,current+' · '+size,b('updPreview','Обновить и перезапустить',true)],
      downloading: ['Скачиваю '+version+(size?' · '+size:''),'Можно продолжать работу. После проверки GlassDesk перезапустится.'],
      installing: ['Устанавливаю '+version,'Сохраняю настройки и проверяю файл.'],
      restarting: ['Перезапускаю GlassDesk…','Настройки откроются в новой версии.'],
      offline: [current,'Не удалось получить список версий с GitHub.',b('updCheck','Повторить')],
      error: ['Обновление не установлено',esc(upd.error || 'Проверь обновления ещё раз.'),b('updCheck','Повторить проверку')]
    };
    const [title,note,action] = number ? (states[s] || states.idle) : [current,'Обновления доступны в сборках Preview с GitHub.'];
    const pending = ['checking','downloading','installing','restarting'].includes(s);
    return `<div class="row previewUpdate${pending?' pending':''}" data-upd data-t="Обновления">
      <div class="wi">${ln('refresh',19)}</div>
      <div class="g" role="status">${title}<small>${note}</small></div>${action || ''}</div>`;
  }
  const M = {
    checking: ['Проверяю обновления', '', ''], latest: ['Установлена последняя версия', `Версия ${v}${upd.checked ? ', проверено в ' + new Date(upd.checked).toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' }) : ''}`, b('updCheck', 'Проверить ещё раз')],
    available: [`Вышла версия ${esc(upd.version || '')}`, esc(upd.notes || ''), b('updDownload', 'Скачать', 1)], downloading: [`Скачиваю версию ${esc(upd.version || '')}`, 'Это около 10 МБ', ''],
    ready: [`Версия ${esc(upd.version || '')} скачана`, 'GlassDesk перезапустится за пару секунд', b('updApply', 'Обновить сейчас', 1)],
    offline: ['Не получилось проверить', 'Похоже, нет интернета', b('updCheck', 'Повторить')], error: ['Не получилось обновить', esc(upd.error || ''), b('updCheck', 'Повторить')],
  };
  const [t, n, c] = M[s] || [`Версия ${v}`, upd.checked ? `Проверено ${new Date(upd.checked).toLocaleString('ru', { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' })}` : 'Ещё не проверялась', b('updCheck', 'Проверить обновления')];
  return `<div class="row" data-upd data-t="Обновления"><div class="wi">${ln('refresh', 19)}</div><div class="g">${t}${n ? `<small>${n}</small>` : ''}</div>${c}</div>`;
}
let restoring = false, restoreTimer;
let screenStatus = 'Если после сна остался белый фон или пропали панели. Раскладка виджетов сохранится.';
function screenProgress(busy, text) {
  restoring = busy;
  screenStatus = text;
  const btn = $('[data-act="restoreScreens"]'), label = $('#screenStatus');
  if (btn) { btn.disabled = busy; btn.textContent = busy ? 'Восстанавливаю…' : 'Восстановить'; }
  if (label) label.textContent = text;
}
View.system = () => `<h2>Система</h2><h3 style="margin-top:0">Обновления</h3><div class="box">${updRow()}${GD.state.preview ?
    (GD.state.previewNumber ? row('Проверять автоматически', sw('system.previewAutoUpdate','Проверять автоматически'), 'При запуске и каждые две минуты. Установка только по нажатию кнопки.') : '') :
    row('Проверять автоматически', sw('system.autoUpdate', 'Проверять автоматически'), 'При запуске и каждые полчаса. Когда выйдет новая версия, придёт уведомление')}</div>
  <h3>Экраны</h3><div class="box">
    ${row('Панели и эффекты',seg('data-k="system.displayMode"',get('system.displayMode') || 'auto',[['auto','Авто'],['all','На всех'],['focus','За курсором']]),'В режиме «Авто» панели и эффекты видны на всех экранах, если их не больше восьми. Если экранов больше, они следуют за курсором. Обои и виджеты остаются на своих экранах.')}
    ${row('Восстановить экраны',`<button class="btn" data-act="restoreScreens" ${restoring?'disabled':''}>${restoring?'Восстанавливаю…':'Восстановить'}</button>`,`<span role="status" id="screenStatus">${screenStatus}</span>`)}
  </div>
  <h3>Запуск</h3><div class="box">${row('Запускать вместе с Windows', sw('system.autostart', 'Запускать вместе с Windows'), 'Работает в фоне, значок в трее у часов')}${row('Спрятать панель задач Windows', sw('system.hideTaskbar', 'Спрятать панель задач Windows'))}</div>
  <h3>Прокрутка</h3><div class="box">${row('Скорость на тачпаде',seg('data-k="scrollSpeed"',String(GD.cfg.scrollSpeed||200),[['100','1×'],['150','1,5×'],['200','2×'],['300','3×'],['400','4×']]),'Для плавных жестов внутри GlassDesk. 1× — системная скорость.')}</div>
  <h3>Горячие клавиши</h3><div class="box">${row('Переставить виджеты', keys('Ctrl', 'Alt', 'W'))}${row('Все программы', keys('Ctrl', 'Alt', 'A'))}${row('Скрыть или показать виджеты', keys('Ctrl', 'Alt', 'H'))}${row('Открыть настройки', keys('Ctrl', 'Alt', 'G'))}</div>
  <h3>Сброс и удаление</h3><div class="box">${row('Сбросить настройки', '<button class="btn red" data-act="reset">Сбросить</button>', 'Виджеты и панель станут как в первый день')}${row('Закрыть GlassDesk', '<button class="btn" data-act="quit">Закрыть</button>')}${row('Удалить с компьютера', '<button class="btn red" data-act="uninstall">Удалить</button>')}</div>
  <p class="note">GlassDesk ${esc(GD.state.version)}. Интернет нужен для онлайн-каталога обоев, прогноза погоды и обновлений.</p>`;

/* ---------- Показ ---------- */
function renderNav() {
  const nav = $('#nav');
  if (!nav.children.length) {
    nav.innerHTML = SECTIONS.map(([id, n, ic]) => `<a role="button" aria-label="${n}" data-s="${id}" tabindex="0" title="${n}">${ln(ic, 20)}<span>${n}</span></a>`).join('');
    $$('a', nav).forEach((a) => { a.onclick = () => go(a.dataset.s); a.onkeydown = (e) => { if (e.key === 'Enter'||e.key===' '){e.preventDefault();go(a.dataset.s)} }; });
  }
  $$('a', nav).forEach((a) => {
    a.classList.toggle('on', a.dataset.s === cur);
    if(a.dataset.s===cur)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');
    const need = a.dataset.s === 'system' && ['available', 'ready'].includes(upd.status), b = $('.bdg', a);
    if (need && !b) a.insertAdjacentHTML('beforeend', '<i class="bdg"></i>'); if (!need && b) b.remove();
  });
}
function go(s, find) {
  s = ALIAS[s] || s; if (!View[s]) s = 'home';
  if (s === 'themes' && find) Themes.search(find);
  cur = s; renderNav(); render(true); $('#main').scrollTop = 0;
  if (find) {
    const n = $$('[data-t]', $('#main')).find((x) => x.dataset.t === find);
    if (n) { const d = n.closest('details'); if (d) d.open = true; n.scrollIntoView({ block: 'center' }); n.classList.add('hit'); setTimeout(() => n.classList.remove('hit'), 1700); }
  }
}
// страница перерисовывается, только если поменялся состав (виджеты, программы, обои), а не от каждого ползунка
const shape = () => JSON.stringify([GD.cfg.widgets.map((w) => [w.id, w.size, w.x, w.y, w.screen, { ...w.opts, notes: 0, items: 0, timers: 0 }]), GD.cfg.dock.items, GD.cfg.bar.quick, GD.cfg.wallpaper, GD.cfg.iconTint, GD.cfg.iconPack, GD.cfg.customIcons, GD.cfg.pointerPack, GD.cfg.pointerSize, GD.cfg.dock.enabled, GD.cfg.glass.preset, (GD.state.wallpaper || {}).url]);
let shown = '';
function render(anim) {
  const openingWinter = anim || !$('.winterSettings');
  setupSnowball.stop?.();
  setupSnowball.stop = null;
  const focused=document.activeElement?.dataset;
  const main = $('#main'), open = !!$('details[open]', main);
  GD.glassEls = GD.glassEls.filter((g) => !main.contains(g.el));
  main.innerHTML = `<div class="sec${anim ? ' in' : ''}">${View[cur]()}</div>`;
  if (!anim && open && $('details', main)) $('details', main).open = true;
  if (GD.state.preview) {
    for(const input of main.querySelectorAll('[data-k="system.autostart"],[data-act="uninstall"]')) {
      input.disabled=true; input.title='Недоступно в тестовой версии';
    }
  }
  shown = shape(); bind(main);
  if (openingWinter && $('.winterSettings', main)) $('#atelier', main).classList.add('enterWinter');
  if(!anim && focused?.quick && cur==='topbar'){
    const targets=$$('[data-quick]:enabled',main).filter(b=>b.dataset.quick===focused.quick);
    const next=targets.find(b=>b.dataset.shift===focused.shift)||targets[0];
    next?.focus({preventScroll:true});
    if(next?.matches(':focus-visible'))next.scrollIntoView({block:'nearest'});
  }
  if (cur === 'glass') setupPreview(); if (cur === 'dock') setupBar();
  requestAnimationFrame(() => GD.updateGlass());
}
const fill = (r) => r.style.setProperty('--p', ((r.value - r.min) / (r.max - r.min) * 100) + '%');

function bind(root) {
  const on = (s, f) => $$(s, root).forEach((n) => { n.onclick = () => f(n); });
  $$('input[type=checkbox][data-k]', root).forEach((n) => n.onchange = () => {
    setK(n.dataset.k, n.checked); $$(`input[data-k="${n.dataset.k}"]`, root).forEach((m) => { m.checked = n.checked; });
  });
  $$('input[type=range][data-k]', root).forEach((n) => {
    fill(n);
    n.oninput = () => { const v = +n.value; fill(n); const l = $(`[data-for="${n.dataset.k}"]`, root); if (l) l.textContent = FMT[n.dataset.f](v); setK(n.dataset.k, v, 60); if (cur === 'dock') setupBar(); };
  });
  const segs = (s, f) => $$(s, root).forEach((g) => $$('button', g).forEach((b) => b.onclick = (e) => { e.preventDefault(); $$('button', g).forEach((x) => x.classList.toggle('on', x === b)); f(g, b.dataset.v); }));
  const announce=group=>group.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.classList.contains('on'))));
  root.querySelectorAll('.seg[data-k],.seg[data-screenpicker]').forEach(announce);
  segs('.seg[data-k]', (g,v)=>{announce(g);setK(g.dataset.k,v)});
  root.querySelectorAll('.row input[type=range]').forEach(n=>n.setAttribute('aria-label',n.closest('.row').dataset.t));
  segs('.seg[data-wsize]', (g, v) => api.updateWidget(g.dataset.wsize, { size: v }));
  segs('.seg[data-opt]', (g, v) => api.updateWidget(g.dataset.opt, { opts: { [g.dataset.f]: g.dataset.num ? +v : v } }));
  segs('.seg[data-screenpicker]', (_,v) => {
    widgetScreen = Number(v); openW = null; render();
    $('#main [data-screenpicker] .on')?.focus({preventScroll:true});
  });
  const monitor = $('#widgetMonitor',root);
  if (monitor) monitor.onchange = () => {
    widgetScreen = Number(monitor.value); openW = null; render();
    $('#widgetMonitor')?.focus({preventScroll:true});
  };
  on('[data-add]', async (b) => { b.classList.add('ok'); b.innerHTML = ln('check', 15); b.style.display = 'grid'; b.style.placeItems = 'center'; await api.addWidget(b.dataset.add, b.dataset.size, null, widgetScreen); });
  on('[data-more]', (b) => { openW = openW === b.dataset.more ? null : b.dataset.more; render(); });
  on('[data-del]', (b) => { const r = b.closest('.row'); r.style.transition = 'opacity .2s'; r.style.opacity = 0; setTimeout(() => api.removeWidget(b.dataset.del), 160); });
  $$('[data-wopt]', root).forEach((i) => i.onchange = () => api.updateWidget(i.dataset.wopt, { opts: { text: i.value.split(/\s*\/\s*/).join('\n') } }));
  $$('[data-bare]', root).forEach((i) => i.onchange = () => api.updateWidget(i.dataset.bare, { opts: { bare: i.checked } }));
  on('[data-photo]', (b) => api.pickPhoto(b.dataset.photo)); on('[data-photoclr]', (b) => api.clearPhotos(b.dataset.photoclr));
  on('[data-preset]', async (b) => { const p = { ...GD.state.presets[b.dataset.preset], preset: b.dataset.preset }; delete p.name; Object.assign(GD.cfg.glass, p); GD.applyVars(); render(); await api.setConfig({ glass: p }); });
  on('[data-acc]', (b) => { setK('look.accent', b.dataset.acc); $$('[data-acc]', root).forEach((x) => x.classList.toggle('on', x === b)); });
  on('[data-mode]', (b) => { setK('dock.mode', b.dataset.mode); $$('[data-mode]', root).forEach((x) => x.classList.toggle('on', x === b)); });
  on('[data-quick]', b => {
    const ids=GD.quick(), id=b.dataset.quick, i=ids.indexOf(id);
    if(i<0) ids.push(id);
    else if(b.dataset.shift) {
      const j=i+Number(b.dataset.shift);
      if (j<0 || j>=ids.length) return;
      [ids[i],ids[j]]=[ids[j],ids[i]];
    } else ids.splice(i,1);
    api.setConfig({bar:{quick:ids}});
  });
  on('#winterShortcut',()=>go('themes','Зимняя тема'));
  on('.qk:has(input)',b=>{
    const input=b.querySelector('input');
    if(!input.disabled)input.click();
  });
  for(const label of root.querySelectorAll('.qk label'))label.onclick=e=>e.stopPropagation();
  const slider=$('#pointerSize',root);
  if(slider){
    let choice=$('[data-pointer][aria-pressed=true]',root).dataset.pointer;
    const stage=$('#pointerStage',root),status=$('#pointerStatus',root);
    const apply=$('#pointerApply',root),reset=$('#pointerReset',root);
    const cards=[...root.querySelectorAll('[data-pointer]')];
    const buffers=new Map();
    function raster(id,size){
      const key=id+size;
      if(buffers.has(key))return buffers.get(key);
      const img=cards.find(el=>el.dataset.pointer===id).querySelector('img');
      if(!img.naturalWidth)return null;
      const canvas=document.createElement('canvas');
      canvas.width=canvas.height=size;
      canvas.getContext('2d').drawImage(img,0,0,size,size);
      const [x,y]=GD.hotspot(id,size);
      const entry={canvas,cursor:'url("'+canvas.toDataURL()+'") '+x+' '+y+',auto'};
      buffers.set(key,entry);
      return entry;
    }
    function preview(){
      const size=+slider.value;
      fill(slider);
      $('#pointerName',root).textContent=GD.cursors[choice][0];
      $('#pointerValue',root).textContent=size+' px';
      const same=GD.cfg.globalPointer&&choice===GD.cfg.pointerPack&&size===GD.cfg.pointerSize;
      status.textContent=same?'Применён':'Примерка';
      apply.disabled=!!same;
      for(const img of stage.querySelectorAll('img')){
        img.src=GD.pointerURL(choice);img.width=img.height=size;
      }
      stage.style.cursor=raster(choice,size)?.cursor||'auto';
      for(const b of cards)b.setAttribute('aria-pressed',String(b.dataset.pointer===choice));
    }
    for(const card of cards){
      const id=card.dataset.pointer;
      card.onclick=()=>{choice=id;preview()};
      card.onpointerenter=()=>{card.style.cursor=raster(id,+slider.value)?.cursor||'pointer'};
      card.querySelector('img').onload=()=>{if(id===choice)preview()};
    }
    slider.oninput=preview;
    preview();
    async function commit(name){
      const size=+slider.value;
      const buttons=[apply,reset,slider,...cards];
      buttons.forEach(b=>b.disabled=true);
      status.textContent='Применение…';
      try{
        let pixels=[],spot=[0,0];
        if(name!=='system'){
          const {canvas}=raster(name,size);
          pixels=Array.from(canvas.getContext('2d').getImageData(0,0,size,size).data);
          spot=GD.hotspot(name,size);
        }
        await api.pointerSet(name,pixels,spot,size);
        if(cur==='pointer'){
          render();
          $('#pointerStatus').textContent=name==='system'?'Курсор Windows':'Применён';
        }
      }catch{
        buttons.forEach(b=>b.disabled=false);
        status.textContent='Ошибка. Повтори попытку.';
      }
    }
    apply.onclick=()=>commit(choice);
    reset.onclick=()=>commit('system');
  }
  on('[data-pack]', b => api.setConfig({iconPack:b.dataset.pack}));
  on('[data-browse]', b=>Themes.choose(root,GD.cfg.dock.items[b.dataset.browse].id));
  on('#toneOff',()=>{GD.tint('');api.setConfig({iconTint:''})});
  const tint=root.querySelector('#iconTint');
  if(tint){
    tint.oninput=()=>GD.tint(tint.value);
    tint.onchange=()=>api.setConfig({iconTint:tint.value});
    on('#toneOn',()=>api.setConfig({iconTint:tint.value}));
  }
  on('[data-icon]', b => chooseIcon(GD.cfg.dock.items[b.dataset.icon].id));
  on('[data-original]', b => api.setConfig({customIcons:{[GD.cfg.dock.items[b.dataset.original].id]:null}}));
  Themes.bind(root);
  Walls.bind(root);
  on('[data-act]', (b) => act(b.dataset.act));
  $$('[data-rm]', root).forEach((b) => b.onclick = (e) => { e.stopPropagation(); api.dockRemove(b.dataset.rm); });
  let from = null;
  $$('.ap[draggable]', root).forEach((n) => {
    n.ondragstart = (e) => { from = n; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', n.dataset.id); n.classList.add('drag'); };
    n.ondragend = () => { n.classList.remove('drag'); $$('.over', root).forEach((x) => x.classList.remove('over')); from = null; };
    n.ondragover = (e) => { if (from && from !== n) { e.preventDefault(); n.classList.add('over'); } }; n.ondragleave = () => n.classList.remove('over');
    n.ondrop = (e) => { e.preventDefault(); if (!from || from === n) return; const a = +from.dataset.i, b = +n.dataset.i; api.dockMove(from.dataset.id, b > a ? b - 1 : b); };
  });
  const cb = $('#cityBtn', root); if (cb) { cb.onclick = findCity; $('#city', root).onkeydown = (e) => { if (e.key === 'Enter') findCity(); }; }
}

function ask(title, text, yes) {
  return new Promise((res) => {
    const a = $('#ask'); a.innerHTML = `<div role="dialog"><b>${title}</b><p>${text}</p><div class="btns"><button class="btn" data-n>Отмена</button><button class="btn red" data-y>${yes}</button></div></div>`; a.classList.add('on');
    const end = (v) => { a.classList.remove('on'); res(v); };
    $('[data-n]', a).onclick = () => end(false); $('[data-y]', a).onclick = () => end(true); a.onclick = (e) => { if (e.target === a) end(false); }; $('[data-n]', a).focus();
  });
}
async function act(a) {
  if (a === 'wallFile') return api.wallFile(); if (a === 'wallSystem') return api.wallSystem(); if (a === 'wallFit') return api.wallFit(); if (a === 'dockPick') return api.dockPick(); if (a === 'quit') return api.quit();
  if (a === 'reset') { if (await ask('Сбросить настройки?', 'Виджеты, заметки, задачи и панель вернутся к начальным. Отменить это нельзя.', 'Сбросить')) await api.reset(); return; }
  if (a === 'uninstall') { if (await ask('Удалить GlassDesk?', 'Удалятся программа, ярлыки, автозапуск и все настройки вместе с заметками.', 'Удалить')) await api.uninstall(); return; }
  if (a === 'restoreScreens') {
    if (restoring) return;
    screenProgress(true,'Жду, пока Windows определит экраны и масштаб.');
    clearTimeout(restoreTimer);
    restoreTimer = setTimeout(()=>screenProgress(false,'Экраны ещё не готовы. Попробуй снова.'),20000);
    try { await api.restoreScreens(); }
    catch { clearTimeout(restoreTimer); screenProgress(false,'Не удалось запустить восстановление.'); }
    return;
  }
  if (a === 'updCheck') {
    setUpd({status:'checking'});
    try { setUpd(await api.updateCheck()); } catch { setUpd({status:'offline'}); }
    return;
  }
  if (a === 'updPreview' && GD.state.preview && upd.status === 'available') {
    const number = upd.number;
    setUpd({...upd,status:'downloading'});
    try { setUpd(await api.installPreview(number)); }
    catch { setUpd({status:'error',error:'Не удалось запустить обновление.'}); }
    return;
  }
  if (a === 'updDownload') return setUpd(await api.updateDownload());
  if (a === 'updApply') return api.updateApply();
}
function setUpd(v) {
  upd = v || { status: 'idle' }; renderNav();
  $$('[data-upd]').forEach((r) => { r.outerHTML = updRow(); });
  $$('[data-upd] [data-act]').forEach((b) => { b.onclick = () => act(b.dataset.act); });
}

/* ---------- Живые превью ---------- */
function setupPreview() {
  const pv = $('#pv'); GD.glass(pv); GD.interactive(pv, { tilt: false });
  const n = new Date(); $('#pvT').textContent = n.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  $('#pvD').textContent = GD.cap(n.toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' }));
}
function setupBar() {
  const bar = $('#bar2'); if (!bar) return;
  const its = $$('i', bar), S = Math.min(GD.cfg.dock.size, 62) * 0.86, F = GD.cfg.dock.magnify;
  let h = 0, to = 0, mx = 0, raf = 0;
  const base = its.map((_, i) => (i - (its.length - 1) / 2) * (S + 7));
  const draw = () => { its.forEach((n, i) => { const q = Math.abs(mx - base[i]) / (S * 2.700), s = S * (1 + (F - 1) * h * (q < 1 ? Math.cos(q * Math.PI / 2) ** 2 : 0)); n.style.width = n.style.height = s.toFixed(1) + 'px'; n.style.marginTop = (S - s).toFixed(1) + 'px'; }); };
  const step = () => { h += (to - h) * 0.18; draw(); raf = Math.abs(to - h) > 0.004 ? requestAnimationFrame(step) : 0; };
  const st = bar.closest('.stage');
  st.onmousemove = (e) => { const r = st.getBoundingClientRect(); mx = e.clientX - r.left - r.width / 2; to = e.clientY > r.bottom - S * F - 40 ? 1 : 0; if (!raf) raf = requestAnimationFrame(step); };
  st.onmouseleave = () => { to = 0; if (!raf) raf = requestAnimationFrame(step); };
  draw();
}
function setupSnowball(draft) {
  const c = $('#snz'); if (!c) return;
  const x = c.getContext('2d'), t0 = performance.now();
  const s = { x: 0, y: 300, dir: 1, st: 'idle', t: 0, A: 1.33, look: 0, lookY: 0, happy: 0, blink: 0, z: 0, sq: 0, spin: 0, lean: 0, ph: 0, carry: 0, wave: 0, sayT: 0, hop: 0, vx: 0, dizzy: 0 };
  let last = 0, over = false;
  c.onmouseenter = () => { over = true; }; c.onmouseleave = () => { over = false; };
  const snow = $('#snowSample').getContext('2d');
  const flakes = Array.from({length:140}, () => ({
    x: Math.random()*960, y: Math.random()*540, r: 0.9+Math.random()*2.2, phase: Math.random()*6.28
  }));
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  let visible = true, frame, lastSample = '';
  const fr = (t) => {
    if (!c.isConnected) { observer.disconnect(); return; }
    if (!visible) return;
    frame = requestAnimationFrame(fr);
    if (t - last < 33) return;
    const sample = [draft.snow, draft.snowAmount, reduced.matches].join();
    if (reduced.matches && sample === lastSample && last) return;
    lastSample = sample;
    last = t;
    snow.clearRect(0,0,960,540);
    if (draft.snow) {
      const time = reduced.matches ? 0 : (t-t0)/1000;
      snow.fillStyle='#fffd';
      for(let i=0;i<Math.round(draft.snowAmount*1.4);i++){
        const f=flakes[i];
        snow.beginPath();
        snow.arc(f.x+12*Math.sin(time+f.phase), (f.y+time*(28+f.r*20))%548-4, f.r, 0, Math.PI*2);
        snow.fill();
      }
    }
    const k = (t - t0) / 1000 % 14; s.st = over ? 'pet' : 'idle'; s.happy = over || (k > 5 && k < 8) ? 1 : 0; s.wave = !over && k > 5.5 && k < 8 ? 2 : 0; s.sq *= 0.82; s.look = Math.sin(t / 1700) * 0.6;
    if (s.blink > 0) s.blink--; else if (Math.random() < 0.012) s.blink = 4;
    x.clearRect(0, 0, 472, 352); x.fillStyle = '#eef4fd'; x.beginPath(); x.moveTo(0, 352); x.lineTo(0, 306); x.bezierCurveTo(120, 286, 300, 312, 472, 294); x.lineTo(472, 352); x.fill();
    x.save(); x.translate(226, 306); x.scale(4.700, 4.700); x.translate(0, -300); FX._drawMan(x, s, t); x.restore();
  };
  const observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    cancelAnimationFrame(frame);
    if (visible) frame = requestAnimationFrame(fr);
  });
  observer.observe($('#snowSample'));
  setupSnowball.stop = () => { observer.disconnect(); cancelAnimationFrame(frame); };
}

/* ---------- Поиск по настройкам ---------- */
function setupFind() {
  const q = $('#findQ'), box = $('#findList'); let idx = null, sel = 0, res = [];
  const build = () => {
    idx = [];
    const seen = new Set();
    for (const [id, name] of SECTIONS) {
      idx.push([name, id, null]);
      if (id === 'themes') {
        // Winter settings are searchable even when another theme is selected.
        for (const term of Themes.winterTerms) idx.push([term, id, term]);
        continue;
      }
      const d = document.createElement('div');
      d.innerHTML = View[id]();
      for (const n of $$('[data-t]',d)) {
        const k = id+n.dataset.t;
        if (seen.has(k)) continue;
        seen.add(k);
        idx.push([n.dataset.t,id,n.dataset.t,n.querySelector('small')?.textContent || '']);
      }
    }
  };
  const draw = () => {
    const v = q.value.trim().toLowerCase().replace(/ё/g, 'е'); if (!v) { box.classList.remove('on'); return; }
    if (!idx) build();
    const nm = (s) => (s || '').toLowerCase().replace(/ё/g, 'е');
    res = idx.filter((r) => nm(r[0]).includes(v) || nm(r[3]).includes(v)).sort((a, b) => (nm(a[0]).startsWith(v) ? 0 : 1) - (nm(b[0]).startsWith(v) ? 0 : 1)).slice(0, 9); sel = Math.min(sel, Math.max(0, res.length - 1));
    box.innerHTML = res.length ? res.map((r, i) => `<a class="${i === sel ? 'sel' : ''}" data-i="${i}">${esc(r[0])}<small>${SECTIONS.find((s) => s[0] === r[1])[1]}</small></a>`).join('') : '<p>Такой настройки нет. Попробуй другое слово.</p>';
    box.classList.add('on'); $$('a', box).forEach((a) => a.onmousedown = (e) => { e.preventDefault(); pick(+a.dataset.i); });
  };
  const pick = (i) => { const r = res[i]; if (!r) return; q.value = ''; q.blur(); box.classList.remove('on'); go(r[1], r[2]); };
  q.oninput = () => { sel = 0; draw(); }; q.onfocus = () => { idx = null; draw(); }; q.onblur = () => box.classList.remove('on');
  q.onkeydown = (e) => { if (e.key === 'ArrowDown') { sel = Math.min(res.length - 1, sel + 1); draw(); e.preventDefault(); } if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); draw(); e.preventDefault(); } if (e.key === 'Enter') pick(sel); if (e.key === 'Escape') { q.value = ''; q.blur(); } };
  addEventListener('keydown', (e) => { if (e.ctrlKey && e.code === 'KeyK') { e.preventDefault(); q.focus(); } });
}

/* Города для поиска без интернета */
const CITIES = [
  ['Йыхви', 'Jõhvi', 59.3592, 27.4211], ['Таллин', 'Tallinn', 59.437, 24.7536], ['Тарту', 'Tartu', 58.378, 26.729], ['Нарва', 'Narva', 59.3797, 28.1791],
  ['Кохтла-Ярве', 'Kohtla-Järve', 59.3986, 27.2731], ['Силламяэ', 'Sillamäe', 59.3997, 27.7631], ['Пярну', 'Pärnu', 58.3859, 24.4971], ['Раквере', 'Rakvere', 59.3464, 26.3558],
  ['Йыгева', 'Jõgeva', 58.7469, 26.3939], ['Вильянди', 'Viljandi', 58.3639, 25.59], ['Хаапсалу', 'Haapsalu', 58.943, 23.541], ['Курессааре', 'Kuressaare', 58.2528, 22.4869],
  ['Валга', 'Valga', 57.7769, 26.0472], ['Выру', 'Võru', 57.8339, 27.0194], ['Пайде', 'Paide', 58.8856, 25.5572], ['Кейла', 'Keila', 59.3036, 24.4131],
  ['Маарду', 'Maardu', 59.4769, 25.0258], ['Тюри', 'Türi', 58.8086, 25.4325], ['Рапла', 'Rapla', 59.0072, 24.7928], ['Кярдла', 'Kärdla', 58.9978, 22.7492],
  ['Рига', 'Riga', 56.9496, 24.1052], ['Вильнюс', 'Vilnius', 54.6872, 25.2797], ['Хельсинки', 'Helsinki', 60.1699, 24.9384], ['Стокгольм', 'Stockholm', 59.3293, 18.0686],
  ['Санкт-Петербург', 'Saint Petersburg', 59.9343, 30.3351], ['Москва', 'Moscow', 55.7558, 37.6173], ['Минск', 'Minsk', 53.9006, 27.559], ['Киев', 'Kyiv', 50.4501, 30.5234],
  ['Варшава', 'Warsaw', 52.2297, 21.0122], ['Берлин', 'Berlin', 52.52, 13.405], ['Лондон', 'London', 51.5072, -0.1276], ['Париж', 'Paris', 48.8566, 2.3522],
  ['Осло', 'Oslo', 59.9139, 10.7522], ['Копенгаген', 'Copenhagen', 55.6761, 12.5683], ['Амстердам', 'Amsterdam', 52.3676, 4.9041], ['Прага', 'Prague', 50.0755, 14.4378],
  ['Рим', 'Rome', 41.9028, 12.4964], ['Мадрид', 'Madrid', 40.4168, -3.7038], ['Стамбул', 'Istanbul', 41.0082, 28.9784], ['Дубай', 'Dubai', 25.2048, 55.2708],
  ['Нью-Йорк', 'New York', 40.7128, -74.006], ['Токио', 'Tokyo', 35.6762, 139.6503], ['Сеул', 'Seoul', 37.5665, 126.978], ['Сидней', 'Sydney', -33.8688, 151.2093],
];
function localCity(q) {
  q = q.toLowerCase().replace(/ё/g, 'е');
  const norm = (s) => s.toLowerCase().replace(/ё/g, 'е').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const qn = norm(q);
  return CITIES.find((c) => norm(c[0]).startsWith(qn) || norm(c[1]).startsWith(qn));
}


async function findCity() {
  const q = $('#city').value.trim(), note = $('#cityNote'); if (!q) return;
  const save = async (name, lat, lon, t) => { await api.setConfig({ weather: { city: q, name, lat, lon } }); const n = $('#cityNote'); if (n) n.textContent = t; };
  note.textContent = 'Ищу…';
  try {
    const d = await (await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=1&language=ru&format=json`)).json(), p = d.results && d.results[0];
    if (!p) { note.textContent = 'Такого города не нашлось. Попробуй написать по-английски.'; return; }
    await save(p.name, p.latitude, p.longitude, `Готово: ${p.name}${p.country ? ', ' + p.country : ''}`);
  } catch (e) {
    const c = localCity(q);
    if (c) await save(c[0], c[2], c[3], `Готово: ${c[0]}`); else note.textContent = 'Нет интернета. Попробуй позже.';
  }
}

(async () => {
  await GD.init();
  editMode = GD.editMode; cur = ALIAS[cur] || cur; if (!View[cur]) cur = 'home';
  $('#bSide').innerHTML = ln('sidebar', 19); $('#findIc').innerHTML = ln('search', 16);
  const mini = (v, save) => { document.body.classList.toggle('mini', v); if (save) { try { localStorage.setItem('gd-mini', v ? 1 : ''); } catch (e) {} } };
  let want = false; try { want = !!localStorage.getItem('gd-mini'); } catch (e) {}
  const fit = () => mini(want || innerWidth < 860); fit(); addEventListener('resize', fit);
  $('#bSide').onclick = () => { want = !document.body.classList.contains('mini'); mini(want, true); };
  api.on('update', setUpd);
  api.on('screens:restored', () => {
    if (!restoring) return;
    clearTimeout(restoreTimer);
    screenProgress(false,'Окна GlassDesk обновлены. Проверь обои и панели на каждом экране.');
  });
  const initial = upd;
  try { const state = await api.updateState(); if (upd===initial && state) upd = state; } catch (e) {}
  renderNav(); render(true); setupFind();
  $('#bMin').onclick = () => api.minimize(); $('#bMax').onclick = () => api.maximize(); $('#bClose').onclick = () => api.close();
  const eb = $('#editBtn'), label = () => { eb.innerHTML = `${ln(editMode ? 'check' : 'widgets', 17)}<span>${editMode ? 'Готово' : 'Переставить виджеты'}</span>`; };
  label(); eb.onclick = () => api.setEditMode(!editMode);
  GD.on('edit', (v) => { editMode = v; label(); });
  GD.on('config', () => { const a = document.activeElement; if (shape() !== shown && !(a && a.tagName === 'INPUT' && a.type === 'text')) render(); });
  GD.on('wallpaper', () => render());
  api.on('settings:section', (s) => go(s));
})();
