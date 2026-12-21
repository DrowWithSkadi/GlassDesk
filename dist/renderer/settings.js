/* Окно настроек в стиле iOS */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

const NI = {
  welcome: ['#ff9f0a', '<path d="M12 3l2.4 5.3 5.6.6-4.2 3.8 1.2 5.6L12 15.4 7 18.3l1.2-5.6L4 8.9l5.6-.6z" fill="#fff"/>'],
  widgets: ['#0a84ff', '<rect x="3" y="3" width="8" height="8" rx="2.4" fill="#fff"/><rect x="13" y="3" width="8" height="8" rx="2.4" fill="#fff" opacity=".8"/><rect x="3" y="13" width="18" height="8" rx="2.4" fill="#fff"/>'],
  glass: ['#32ade6', '<path d="M12 3c3.6 4.4 6 7.7 6 10.6A6 6 0 0 1 6 13.6C6 10.7 8.4 7.4 12 3z" fill="#fff"/><path d="M9.3 14.2a2.8 2.8 0 0 0 2.4 2.6" stroke="#32ade6" stroke-width="1.6" stroke-linecap="round" fill="none"/>'],
  wallpaper: ['#af52de', '<rect x="3" y="4" width="18" height="16" rx="3.5" fill="none" stroke="#fff" stroke-width="2"/><path d="M5 18l5-6 3.5 4 2.5-3 3 5z" fill="#fff"/><circle cx="16" cy="8.6" r="1.8" fill="#fff"/>'],
  dock: ['#5e5ce6', '<rect x="2.5" y="13" width="19" height="7" rx="3.5" fill="#fff"/><rect x="5" y="9" width="4" height="4" rx="1.2" fill="#fff" opacity=".85"/><rect x="10" y="7" width="4" height="6" rx="1.2" fill="#fff"/><rect x="15" y="9" width="4" height="4" rx="1.2" fill="#fff" opacity=".85"/>'],
  effects: ['#ff375f', '<path d="M12 2.5l1.8 5.2 5.2 1.8-5.2 1.8L12 16.5l-1.8-5.2L5 9.5l5.2-1.8z" fill="#fff"/><path d="M18.5 14.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z" fill="#fff"/>'],
  system: ['#8e8e93', '<circle cx="12" cy="12" r="3.2" fill="none" stroke="#fff" stroke-width="2"/><path d="M12 2.8v3M12 18.2v3M2.8 12h3M18.2 12h3M5.5 5.5l2.1 2.1M16.4 16.4l2.1 2.1M5.5 18.5l2.1-2.1M16.4 7.6l2.1-2.1" stroke="#fff" stroke-width="2" stroke-linecap="round"/>'],
  about: ['#30d158', '<circle cx="12" cy="12" r="9" fill="none" stroke="#fff" stroke-width="2"/><path d="M12 11v6" stroke="#fff" stroke-width="2.2" stroke-linecap="round"/><circle cx="12" cy="7.6" r="1.4" fill="#fff"/>'],
};
const SECTIONS = [
  ['welcome', 'Добро пожаловать'], ['widgets', 'Виджеты'], ['glass', 'Жидкое стекло'], ['wallpaper', 'Обои'],
  ['dock', 'Док'], ['effects', 'Эффекты'], ['system', 'Система'], ['about', 'О программе'],
];
const WMETA = {
  clock: ['🕐', '#ff9f0a', 'Крупное время и дата, как на экране блокировки.'],
  analog: ['🕰️', '#ff6b6b', 'Классический циферблат с плавной секундной стрелкой.'],
  calendar: ['📅', '#ff453a', 'Месяц и твои планы. Нажми на день — добавь план с напоминанием.'],
  weather: ['⛅', '#0a84ff', 'Температура, прогноз по часам и на неделю.'],
  system: ['📊', '#30d158', 'Загрузка процессора, памяти и диска.'],
  notes: ['📝', '#ffd60a', 'Несколько заметок, листаются стрелками.'],
  photo: ['🖼️', '#af52de', 'Слайд-шоу из твоих фоток с плавной сменой.'],
  todo: ['✅', '#0a84ff', 'Список дел с галочками, как в «Напоминаниях».'],
  countdown: ['⏳', '#ff375f', 'Сколько осталось до твоих событий. Двойной клик по виджету — добавить события.'],
  music: ['🎵', '#fa2d48', 'Обложка и управление музыкой: Spotify, YouTube, Яндекс Музыка.'],
  text: ['🔤', '#636366', 'Крупная надпись, как «peace of mind» на Pinterest.'],
  pomodoro: ['⏱️', '#ff9f0a', 'Два последних таймера, двойной клик — 5 сохранённых.'],
  ringclock: ['⏲️', '#5e5ce6', 'Секундомер и таймер в кольце из точек.'],
  dayname: ['🗓️', '#8e8e93', 'День недели широкими буквами, как в видео.'],
  folder: ['🗂️', '#ff9f0a', 'Иконки недавних программ. Нажми — откроется библиотека приложений.'],
};
const SIZE_RU = { small: 'Маленький', medium: 'Средний', large: 'Большой', xl: 'Широкий' };
const SZ = (s) => (s === 'small' ? 'S' : s === 'medium' ? 'M' : s === 'xl' ? 'XL' : 'L');

let cur = new URLSearchParams(location.search).get('s') || window.__GD_SECTION || 'widgets';
let editMode = false;

function get(path) { return path.split('.').reduce((o, k) => (o ? o[k] : undefined), GD.cfg); }
function patchOf(path, v) { const keys = path.split('.'); const root = {}; let o = root; keys.forEach((k, i) => { if (i === keys.length - 1) o[k] = v; else o = o[k] = {}; }); return root; }
let tSet = {};
function setK(path, v, delay = 0) {
  const p = patchOf(path, v);
  // мгновенно обновляем локально, чтобы превью реагировало без задержки
  const keys = path.split('.'); let o = GD.cfg; keys.slice(0, -1).forEach((k) => { o = o[k]; }); o[keys[keys.length - 1]] = v;
  GD.applyVars(); GD.updateGlass();
  clearTimeout(tSet[path]);
  if (delay) tSet[path] = setTimeout(() => api.setConfig(p), delay); else api.setConfig(p);
}

const sw = (k) => `<label class="sw"><input type="checkbox" data-k="${k}" ${get(k) ? 'checked' : ''}><span></span></label>`;
const range = (k, min, max, step = 1, fmt = (v) => v) => `<input type="range" data-k="${k}" min="${min}" max="${max}" step="${step}" value="${get(k)}" data-fmt="${encodeURIComponent(fmt.toString())}"><span class="val" data-for="${k}">${fmt(get(k))}</span>`;
const seg = (k, opts) => `<div class="seg" data-k="${k}">${opts.map(([v, l]) => `<button data-v="${v}" class="${get(k) === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
const row = (title, ctrl, note) => `<div class="row"><div class="grow">${title}${note ? `<small>${note}</small>` : ''}</div>${ctrl}</div>`;

/* ---------------- Разделы ---------------- */
const View = {};

View.welcome = () => `<div class="sec">
  <div class="hero"><img src="../assets/icon.png"><div><h2>GlassDesk</h2><p class="sub" style="margin:0">Рабочий стол Windows в стиле iOS: виджеты из жидкого стекла, док и эффекты.</p></div></div>
  <div class="gtitle">Как пользоваться</div>
  <div class="group">
    <div class="row"><div class="tip"><span class="n">1</span><div>Нажми <b>«Изменить рабочий стол»</b> (или <span class="kbd">Ctrl</span> + <span class="kbd">Alt</span> + <span class="kbd">W</span>) и перетаскивай виджеты куда хочешь.</div></div></div>
    <div class="row"><div class="tip"><span class="n">2</span><div>Добавляй новые виджеты в разделе <span class="link" data-go="widgets">Виджеты</span>, а программы в док — правым кликом по доку или в разделе <span class="link" data-go="dock">Док</span>.</div></div></div>
    <div class="row"><div class="tip"><span class="n">3</span><div>Крути силу стекла, размытие и блики в разделе <span class="link" data-go="glass">Жидкое стекло</span>. Для красоты можно поставить обои из раздела <span class="link" data-go="wallpaper">Обои</span>.</div></div></div>
    <div class="row"><div class="tip"><span class="n">4</span><div>Покрути колёсико над доком — откроется <b>библиотека приложений</b> со всеми программами по папкам.</div></div></div>
    <div class="row"><div class="tip"><span class="n">5</span><div>GlassDesk уже установлен и сам запускается вместе с Windows — работает тихо в фоне, в трее у часов. Настройки — клик по значку или <span class="kbd">Ctrl</span> + <span class="kbd">Alt</span> + <span class="kbd">G</span>.</div></div></div>
  </div>
  <div style="display:flex;gap:10px;margin-top:18px"><button class="btn blue" data-act="edit">Изменить рабочий стол</button><button class="btn" data-go="wallpaper">Выбрать обои</button></div>
</div>`;

View.widgets = () => {
  const T = GD.state.types;
  const gal = Object.entries(T).map(([type, t]) => {
    const [em, col, desc] = WMETA[type];
    return `<div class="gw"><div class="gi" style="background:${col}">${em}</div><b>${t.name}</b><p>${desc}</p>
      <div class="sizes">${t.sizes.map((s) => `<button class="btn small" data-add="${type}" data-size="${s}" title="${SIZE_RU[s]}">＋ ${SZ(s)}</button>`).join('')}</div></div>`;
  }).join('');
  const list = GD.cfg.widgets.map((w) => {
    const t = T[w.type]; const [em, col] = WMETA[w.type];
    let extra = '';
    if (['countdown', 'notes', 'todo', 'calendar', 'pomodoro', 'ringclock', 'photo'].includes(w.type)) extra = `<div class="opt-line" style="font-size:12px;color:rgba(255,255,255,.55)">Двойной клик по виджету на рабочем столе — открыть его окно</div>`;
    if (w.type === 'photo') { const n = (w.opts.files || []).length || (w.opts.file ? 1 : 0); extra = `<div class="opt-line"><button class="btn small blue" data-photo="${w.id}">＋ Добавить фото</button>${n ? `<span style="font-size:12.5px;color:rgba(255,255,255,.6)">${n} шт.</span><button class="btn small red" data-photoclr="${w.id}">Очистить</button>` : ''}<span style="font-size:12.5px;color:rgba(255,255,255,.6);margin-left:6px">Смена каждые</span><div class="seg" data-pint="${w.id}">${[5, 8, 15, 30].map((v) => `<button data-v="${v}" class="${(w.opts.interval || 8) === v ? 'on' : ''}">${v} с</button>`).join('')}</div></div>`; }
    if (w.type === 'text') extra = `<div class="opt-line"><input type="text" data-wopt="${w.id}" data-f="text" data-nl="1" value="${GD.esc((w.opts.text || '').replace(/\n/g, ' / '))}" placeholder="Текст (/ — новая строка)" style="width:260px"></div>`;
    if (w.type === 'music') extra += `<div class="opt-line"><span style="font-size:12.5px;color:rgba(255,255,255,.6)">Вид</span><div class="seg" data-wstyle="${w.id}">${[['cover', 'Обложка'], ['vinyl', 'Винил']].map(([v, l]) => `<button data-v="${v}" class="${((w.opts.style === 'vinyl') ? 'vinyl' : 'cover') === v ? 'on' : ''}">${l}</button>`).join('')}</div></div>`;
    if (w.type === 'countdown' && w.size !== 'small') extra += `<div class="opt-line"><span style="font-size:12.5px;color:rgba(255,255,255,.6)">Вид</span><div class="seg" data-wstyle="${w.id}">${[['flip', 'Перекидной'], ['plain', 'Обычный']].map(([v, l]) => `<button data-v="${v}" class="${(w.opts.style || 'flip') === v ? 'on' : ''}">${l}</button>`).join('')}</div></div>`;
    if (w.type === 'dayname') extra += `<div class="opt-line"><span style="font-size:12.5px;color:rgba(255,255,255,.6)">Язык</span><div class="seg" data-wlang="${w.id}">${[['ru', 'Русский'], ['en', 'English']].map(([v, l]) => `<button data-v="${v}" class="${(w.opts.lang || 'ru') === v ? 'on' : ''}">${l}</button>`).join('')}</div></div>`;
    if (['clock', 'analog', 'calendar', 'text', 'countdown', 'weather', 'dayname', 'ringclock'].includes(w.type)) extra += `<div class="opt-line"><label style="display:flex;align-items:center;gap:8px;font-size:12.5px;color:rgba(255,255,255,.7);cursor:pointer"><input type="checkbox" data-bare="${w.id}" ${w.opts.bare ? 'checked' : ''}> Без фона (только текст)</label></div>`;
    const sizes = t.sizes.length > 1 ? `<div class="seg" data-wsize="${w.id}">${t.sizes.map((s) => `<button data-v="${s}" class="${w.size === s ? 'on' : ''}">${SZ(s)}</button>`).join('')}</div>` : '';
    return `<div class="row"><div class="wl-ic" style="background:${col}">${em}</div><div class="grow"><b style="font-weight:600">${t.name}</b><small>${SIZE_RU[w.size]}</small>${extra}</div>${sizes}<button class="btn small red" data-del="${w.id}">Удалить</button></div>`;
  }).join('') || `<div class="row"><div class="grow" style="color:rgba(255,255,255,.5)">Пока пусто — добавь виджет из галереи выше.</div></div>`;
  const wx = GD.cfg.weather || {};
  return `<div class="sec"><h2>Виджеты</h2><p class="sub">Нажми «＋», чтобы добавить виджет нужного размера. Перемещать их можно в режиме правки.</p>
    <div class="gallery">${gal}</div>
    <div class="gtitle">На рабочем столе</div><div class="group">${list}</div>
    <div class="gtitle">Погода</div>
    <div class="group"><div class="row"><div class="grow">Город<small>Сейчас: ${GD.esc(wx.name || wx.city || '—')}</small></div>
      <input type="text" id="city" value="${GD.esc(wx.city || '')}" placeholder="Например, Таллин" style="width:190px"><button class="btn blue" id="cityBtn">Найти</button></div></div>
    <div class="gnote" id="cityNote"></div>
  </div>`;
};

View.glass = () => `<div class="sec"><h2>Жидкое стекло</h2><p class="sub">Настрой, как виджеты и док преломляют обои. Изменения видны сразу — и здесь, и на рабочем столе.</p>
  <div class="preview"><div class="wall-align"></div><div class="pv-card" id="pv"><div class="pv-time" id="pvT">21:10</div><div class="pv-date" id="pvD"></div><div class="pv-chip" id="pvC"></div></div><div class="pv-hint">Наведи курсор на карточку</div></div>
  <div class="gtitle">Готовые стили</div>
  <div class="presets">${Object.entries(GD.state.presets).map(([k, p]) => `<button class="pr ${GD.cfg.glass.preset === k ? 'on' : ''}" data-preset="${k}"><span class="pr-sw pr-${k}"></span>${p.name}</button>`).join('')}</div>
  <div class="gtitle">Стиль</div>
  <div class="group">${row('Оформление', seg('glass.style', [['clear', 'Прозрачное'], ['light', 'Светлое'], ['dark', 'Тёмное']]))}</div>
  <div class="gtitle">Материал</div>
  <div class="group">
    ${row('Преломление', range('glass.refraction', 0, 100, 1, (v) => v + '%'), 'Насколько края линзы изгибают фон')}
    ${row('Размытие', range('glass.blur', 0, 40, 1, (v) => v + ' px'))}
    ${row('Тонировка', range('glass.tint', 0, 60, 1, (v) => v + '%'), 'Сколько «молочности» добавить стеклу')}
    ${row('Затемнение под текстом', range('glass.shade', 0, 40, 1, (v) => v + '%'), 'Для прозрачного стекла: больше — текст читается лучше на светлых обоях')}
    ${row('Блики', range('glass.shine', 0, 100, 1, (v) => v + '%'), 'Яркость светящейся кромки')}
    ${row('Насыщенность', range('glass.saturation', 100, 250, 5, (v) => v + '%'))}
    ${row('Скругление углов', range('glass.radius', 8, 44, 1, (v) => v + ' px'), 'Меньше — как в Windows 11, больше — как в iOS')}
    ${row('Отражения', range('glass.glare', 0, 100, 1, (v) => v + '%'), 'Блики на стекле, как на шторке iPhone — двигаются за курсором')}
    ${row('Зернистость', range('glass.noise', 0, 100, 1, (v) => v + '%'), 'Текстура «акрила» из Windows')}
  </div>
  
</div>`;

View.wallpaper = () => {
  const w = GD.state.wallpaper || {};
  return `<div class="sec"><h2>Обои</h2><p class="sub">Стекло показывает настоящие обои под виджетом. GlassDesk ставит обои в режим «Заполнение», чтобы всё совпадало пиксель в пиксель.</p>
  <div class="group"><div class="cur-wall" style="background-image:url('${w.url || ''}')"></div>
    <div class="row"><div class="grow">Источник<small>${w.mode === 'file' ? 'Свой файл' : 'Обои Windows'}</small></div><button class="btn blue" data-act="wallFile">Выбрать файл…</button><button class="btn" data-act="wallSystem">Обои Windows</button></div>
    <div class="row"><div class="grow">Стекло не совпадает с обоями?<small>Переставит обои Windows в режим «Заполнение»</small></div><button class="btn" data-act="wallFit">Выровнять</button></div>
  </div>
  <div class="gtitle">Обои GlassDesk</div>
  <div class="group"><div class="walls">${(w.builtins || []).map((b) => `<div class="wt" title="${GD.esc(b.name)}" data-wall="${GD.esc(b.path)}" style="background-image:url('${b.url}')"></div>`).join('')}</div></div>
  </div>`;
};

View.dock = () => {
  const items = GD.cfg.dock.items.map((it, i) => {
    const ic = it.icon ? `<img src="${GD.esc(it.icon)}">` : it.builtin ? Icons.app(it.builtin) : Icons.letterTile(it.name);
    return `<div class="row"><div class="app-ic">${ic}</div><div class="grow">${GD.esc(it.name)}<small>${GD.esc(it.path || (it.builtin === 'settings' ? 'Настройки GlassDesk' : it.builtin === 'files' ? 'Проводник Windows' : ''))}</small></div>
      <button class="btn small" data-up="${it.id}" data-i="${i}" ${i === 0 ? 'disabled' : ''}>↑</button><button class="btn small" data-down="${it.id}" data-i="${i}">↓</button>${it.builtin === 'settings' ? '' : `<button class="btn small red" data-rm="${it.id}">Убрать</button>`}</div>`;
  }).join('');
  return `<div class="sec"><h2>Док</h2><p class="sub">Панель приложений внизу экрана с эффектом увеличения, как на Mac и iPad.</p>
  <div class="group">
    ${row('Показывать док', sw('dock.enabled'))}
    ${row('Размер иконок', range('dock.size', 40, 84, 1, (v) => v + ' px'))}
    ${row('Увеличение при наведении', range('dock.magnify', 1, 2.2, 0.05, (v) => '×' + Number(v).toFixed(2)))}
    ${row('Когда показывать', seg('dock.mode', [['always', 'Всегда'], ['smart', 'Умно'], ['autohide', 'Прятать']]), '«Умно» — прячется, когда окно залезает на док. В играх на весь экран док скрывается сам')}
    ${row('Корзина в доке', sw('dock.showTrash'))}
  </div>
  <div class="gtitle">Приложения</div>
  <div class="group">${items}<div class="row click" data-act="dockPick"><div class="grow link">＋ Добавить приложение…</div></div></div>
  <div class="gnote"><b>Библиотека приложений:</b> покрути колёсико или проведи двумя пальцами по тачпаду над доком, нажми на иконку с цветными квадратами или <span class="kbd">Ctrl</span> + <span class="kbd">Alt</span> + <span class="kbd">A</span>. Правый клик по приложению в библиотеке — «Добавить в док».</div>
  <div class="gnote">Можно добавить .exe или ярлык (.lnk) — например, из меню «Пуск» или с рабочего стола. Перетаскивай иконки в самом доке, чтобы поменять порядок, правый клик — меню.</div>
  </div>`;
};

View.effects = () => `<div class="sec"><h2>Эффекты</h2><p class="sub">Живые обои и анимации. Работают на видеокарте и сами засыпают, когда рабочий стол не виден.</p>
  <div class="gtitle">Живые обои</div>
  <div class="group">
    ${row('❄️ Снег', sw('effects.snow'))}
    ${row('Сколько снега', range('effects.snowAmount', 10, 100, 1, (v) => v + '%'))}
    ${row('Снег оседает на виджетах', sw('effects.snowSettle'), 'На верхних краях виджетов собираются маленькие сугробы')}
    ${row('Снежок убирает снег ❄️', sw('effects.snowman'), 'Пушистый снежный комочек ходит по виджетам и счищает сугробы лопаткой. Его можно тыкнуть или взять мышкой и бросить')}
  </div>
  <div class="group" style="margin-top:10px">
    ${row('🌧️ Дождь', sw('effects.rain'))}
    ${row('Сила дождя', range('effects.rainAmount', 10, 100, 1, (v) => v + '%'))}
  </div>
  <div class="group" style="margin-top:10px">
    ${row('🌫️ Туман', sw('effects.fog'), 'Медленно плывущие облака тумана')}
    ${row('Густота', range('effects.fogAmount', 10, 100, 1, (v) => v + '%'))}
  </div>
  <div class="group" style="margin-top:10px">
    ${row('✨ Звёздное небо', sw('effects.stars'), 'Мерцающие звёзды')}
    ${row('Сколько звёзд', range('effects.starsAmount', 10, 100, 1, (v) => v + '%'))}
    ${row('🌠 Падающие звёзды', sw('effects.shooting'))}
  </div>
  <div class="group" style="margin-top:10px">
    ${row('🌌 Северное сияние', sw('effects.aurora'))}
    ${row('Яркость сияния', range('effects.auroraAmount', 10, 100, 1, (v) => v + '%'))}
  </div>
  <div class="group" style="margin-top:10px">
    ${row('☀️ Солнечные лучи', sw('effects.rays'))}
    ${row('Яркость лучей', range('effects.raysAmount', 10, 100, 1, (v) => v + '%'))}
    ${row('🌟 Пыль в луче света', sw('effects.dust'), 'Медленно парящие светящиеся пылинки')}
    ${row('Сколько пыли', range('effects.dustAmount', 10, 100, 1, (v) => v + '%'))}
  </div>
  <div class="gtitle">Анимации</div>
  <div class="group">
    ${row('Наклон при наведении', sw('effects.tilt'), 'Виджет слегка поворачивается за курсором')}
    ${row('Свет за курсором', sw('effects.light'), 'Блик на стекле следует за мышкой')}
    ${row('Анимация появления', sw('effects.appear'))}
    ${row('Покачивание в режиме правки', sw('effects.jiggle'), 'Как иконки на iPhone')}
  </div></div>`;

View.system = () => `<div class="sec"><h2>Система</h2><p class="sub">Поведение GlassDesk в Windows.</p>
  <div class="gtitle">Обновления</div>
  <div class="group">
    ${updRow()}
    ${row('Проверять автоматически', sw('system.autoUpdate'), 'Раз в несколько часов, тихо. Скачивается только новый код — без переустановки')}
  </div>
  <div class="gnote">GlassDesk работает без интернета. Интернет нужен только для погоды (без него показывается последний сохранённый прогноз) и для обновлений.</div>
  <div class="gtitle">Запуск</div>
  <div class="group">
    ${row('Запускать вместе с Windows', sw('system.autostart'), 'GlassDesk тихо стартует в фоне и живёт в трее у часов')}
    ${row('Скрыть панель задач Windows', sw('system.hideTaskbar'), 'Останется только док. Панель вернётся, когда выключишь опцию или закроешь GlassDesk')}
  </div>
  <div class="gtitle">Горячие клавиши</div>
  <div class="group">
    ${row('Режим правки виджетов', '<span><span class="kbd">Ctrl</span> + <span class="kbd">Alt</span> + <span class="kbd">W</span></span>')}
    ${row('Открыть настройки', '<span><span class="kbd">Ctrl</span> + <span class="kbd">Alt</span> + <span class="kbd">G</span></span>')}
    ${row('Скрыть / показать виджеты', '<span><span class="kbd">Ctrl</span> + <span class="kbd">Alt</span> + <span class="kbd">H</span></span>')}
    ${row('Библиотека приложений', '<span><span class="kbd">Ctrl</span> + <span class="kbd">Alt</span> + <span class="kbd">A</span></span>')}
  </div>
  <div class="gtitle">Сброс</div>
  <div class="group">
    <div class="row click" data-act="reset"><div class="grow link red">Сбросить все настройки</div></div>
    <div class="row click" data-act="quit"><div class="grow link red">Выйти из GlassDesk</div></div>
    <div class="row click" data-act="uninstall"><div class="grow link red">Удалить GlassDesk с компьютера</div></div>
  </div></div>`;

View.about = () => `<div class="sec"><div class="hero"><img src="../assets/icon.png"><div><h2>GlassDesk</h2><p class="sub" style="margin:0">Версия ${GD.esc(GD.state.version)}</p></div></div>
  <div class="group">
    ${row('Погода', '<span class="val">Open-Meteo</span>')}
    ${row('Шрифт', '<span class="val">Inter</span>')}
    ${row('Движок', '<span class="val">Rust + Tauri</span>')}
  </div>
  <div class="gnote">Сделано с любовью к стеклу. Иконки, виджеты и обои нарисованы специально для GlassDesk.</div></div>`;

/* ---------------- Рендер и обработчики ---------------- */
function renderNav() {
  $('#nav').innerHTML = SECTIONS.map(([id, name]) => `<a data-s="${id}" class="${cur === id ? 'on' : ''}"><span class="ni" style="background:${NI[id][0]}"><svg viewBox="0 0 24 24">${NI[id][1]}</svg></span>${name}</a>`).join('');
  $$('#nav a').forEach((a) => a.onclick = () => go(a.dataset.s));
}

function go(s) { cur = s; renderNav(); render(); $('#main').scrollTop = 0; }

function render() {
  const main = $('#main');
  GD.glassEls = GD.glassEls.filter((g) => g.el.isConnected && !main.contains(g.el));
  main.innerHTML = (View[cur] || View.widgets)();
  bind(main);
  if (cur === 'glass') setupPreview();
  requestAnimationFrame(() => GD.updateGlass());
}

function setFill(r) { const p = (r.value - r.min) / (r.max - r.min) * 100; r.style.setProperty('--p', p + '%'); }

function bind(root) {
  $$('[data-go]', root).forEach((n) => n.onclick = () => go(n.dataset.go));
  $$('input[type=checkbox][data-k]', root).forEach((n) => n.onchange = () => setK(n.dataset.k, n.checked));
  $$('input[type=range][data-k]', root).forEach((n) => {
    const fmt = new Function('return ' + decodeURIComponent(n.dataset.fmt))();
    setFill(n);
    n.oninput = () => {
      const v = Number(n.value); setFill(n);
      const lab = root.querySelector(`[data-for="${n.dataset.k}"]`); if (lab) lab.textContent = fmt(v);
      setK(n.dataset.k, v, 60);
    };
  });
  $$('.seg[data-k]', root).forEach((s) => $$('button', s).forEach((b) => b.onclick = () => {
    $$('button', s).forEach((x) => x.classList.toggle('on', x === b)); setK(s.dataset.k, b.dataset.v);
  }));
  $$('[data-add]', root).forEach((b) => b.onclick = async () => { await api.addWidget(b.dataset.add, b.dataset.size); b.textContent = '✓'; setTimeout(render, 500); });
  $$('[data-del]', root).forEach((b) => b.onclick = async () => { await api.removeWidget(b.dataset.del); });
  $$('.seg[data-wsize]', root).forEach((s) => $$('button', s).forEach((b) => b.onclick = () => api.updateWidget(s.dataset.wsize, { size: b.dataset.v })));
  $$('[data-wopt]', root).forEach((i) => i.onchange = () => api.updateWidget(i.dataset.wopt, { opts: { [i.dataset.f]: i.dataset.nl ? i.value.split(/\s*\/\s*/).join('\n') : i.value } }));
  const segW = (attr, field, num) => $$(`.seg[${attr}]`, root).forEach((sg) => $$('button', sg).forEach((b) => b.onclick = () => api.updateWidget(sg.getAttribute(attr), { opts: { [field]: num ? +b.dataset.v : b.dataset.v } })));
  segW('data-wstyle', 'style'); segW('data-wlang', 'lang'); segW('data-wfocus', 'focus', 1); segW('data-wbrk', 'brk', 1);
  $$('[data-bare]', root).forEach((i) => i.onchange = () => api.updateWidget(i.dataset.bare, { opts: { bare: i.checked } }));
  $$('[data-preset]', root).forEach((b) => b.onclick = async () => { const pr = Object.assign({}, GD.state.presets[b.dataset.preset]); delete pr.name; await api.setConfig({ glass: Object.assign(pr, { preset: b.dataset.preset }) }); render(); });
  $$('[data-photo]', root).forEach((b) => b.onclick = () => api.pickPhoto(b.dataset.photo));
  $$('[data-photoclr]', root).forEach((b) => b.onclick = () => api.clearPhotos(b.dataset.photoclr));
  $$('.seg[data-pint]', root).forEach((sg) => $$('button', sg).forEach((b) => b.onclick = () => api.updateWidget(sg.dataset.pint, { opts: { interval: +b.dataset.v } })));
  $$('[data-wall]', root).forEach((n) => n.onclick = () => api.wallFile(n.dataset.wall));
  $$('[data-rm]', root).forEach((b) => b.onclick = () => api.dockRemove(b.dataset.rm));
  $$('[data-up]', root).forEach((b) => b.onclick = () => api.dockMove(b.dataset.up, Number(b.dataset.i) - 1));
  $$('[data-down]', root).forEach((b) => b.onclick = () => api.dockMove(b.dataset.down, Number(b.dataset.i) + 1));
  $$('[data-act]', root).forEach((b) => b.onclick = () => act(b.dataset.act));
  const cb = $('#cityBtn', root);
  if (cb) { cb.onclick = findCity; $('#city', root).onkeydown = (e) => { if (e.key === 'Enter') findCity(); }; }
}

async function act(a) {
  if (a === 'edit') return api.setEditMode(!editMode);
  if (a === 'glassReset') { await api.setConfig({ glass: { style: 'clear', blur: 14, refraction: 55, tint: 14, shine: 75, saturation: 170, radius: 28 } }); return render(); }
  if (a === 'wallFile') return api.wallFile();
  if (a === 'wallSystem') return api.wallSystem();
  if (a === 'wallFit') return api.wallFit();
  if (a === 'dockPick') return api.dockPick();
  if (a === 'reset') { if (confirm('Сбросить все настройки GlassDesk? Виджеты и док вернутся к начальным.')) { await api.reset(); } return; }
  if (a === 'quit') return api.quit();
  if (a === 'updCheck') { upd = { status: 'checking' }; refreshUpd(); upd = await api.updateCheck(); return refreshUpd(); }
  if (a === 'updDownload') { upd = await api.updateDownload(); return refreshUpd(); }
  if (a === 'updApply') return api.updateApply();
  if (a === 'updFull') return api.openUrl ? api.openUrl(upd.full) : window.open(upd.full);
  if (a === 'uninstall') { if (confirm('Удалить GlassDesk? Программа, ярлыки, автозапуск и настройки будут удалены.')) await api.uninstall(); return; }
}

function refreshUpd() {
  const r = document.getElementById('updRow');
  if (!r) return;
  r.outerHTML = updRow();
  const n = document.getElementById('updRow');
  n.querySelectorAll('[data-act]').forEach((b) => b.onclick = () => act(b.dataset.act));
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
  const q = $('#city').value.trim(); const note = $('#cityNote');
  if (!q) return;
  note.textContent = 'Ищу…';
  try {
    const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=1&language=ru&format=json`);
    const d = await r.json();
    const p = d.results && d.results[0];
    if (!p) { note.textContent = 'Город не найден. Попробуй написать иначе (можно по-английски).'; return; }
    await api.setConfig({ weather: { city: q, name: p.name, lat: p.latitude, lon: p.longitude } });
    note.innerHTML = `<span class="found">✓ ${GD.esc(p.name)}${p.country ? ', ' + GD.esc(p.country) : ''}</span>`;
  } catch (e) {
    const c = localCity(q);
    if (c) {
      await api.setConfig({ weather: { city: q, name: c[0], lat: c[2], lon: c[3] } });
      note.innerHTML = `<span class="found">✓ ${GD.esc(c[0])} (нашёл без интернета)</span>`;
    } else note.textContent = 'Нет интернета, а этого города нет во встроенном списке. Попробуй позже.';
  }
}

function setupPreview() {
  const pv = $('#pv');
  GD.glass(pv);
  GD.interactive(pv);
  const chip = $('#pvC');
  GD.glass(chip);
  const t = () => {
    const n = new Date();
    const T = $('#pvT'), D = $('#pvD'); if (!T) return;
    T.textContent = n.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    D.textContent = GD.cap(n.toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' }));
  };
  t();
}

(async () => {
  await GD.init();
  editMode = GD.editMode;
  if (cur === 'welcome' || !View[cur]) cur = View[cur] ? cur : 'widgets';
  renderNav(); render();
  $('#bMin').onclick = () => api.minimize();
  $('#bMax').onclick = () => api.maximize();
  $('#bClose').onclick = () => api.close();
  const eb = $('#editBtn');
  const upd = () => { eb.classList.toggle('on', editMode); eb.textContent = editMode ? 'Готово' : 'Изменить рабочий стол'; };
  upd();
  eb.onclick = () => api.setEditMode(!editMode);
  GD.on('edit', (v) => { editMode = v; upd(); });
  GD.on('config', () => {
    const a = document.activeElement;
    const typing = a && (a.tagName === 'INPUT' && (a.type === 'text' || a.type === 'datetime-local' || a.type === 'range'));
    if (!typing && cur !== 'glass') render();
  });
  GD.on('wallpaper', () => { if (cur === 'wallpaper') render(); });
  api.on('settings:section', (s) => go(s));
  upd = await api.updateState();
  api.on('update', (st) => { upd = st; refreshUpd(); });
  setInterval(() => { if (cur === 'glass') { const T = $('#pvT'); if (T) T.textContent = new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }); } }, 5000);
})();
