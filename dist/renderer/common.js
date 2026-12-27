/* Общий слой для всех окон: конфиг, обои, «жидкое стекло», эффекты */
const GD = {
  cfg: null, state: null, winPos: { x: 0, y: 0 }, display: { x: 0, y: 0, width: 1920, height: 1080 },
  img: null, editMode: false, glassEls: [], _h: {}, _n: 0, _maps: {},
  on(ev, fn) { (this._h[ev] = this._h[ev] || []).push(fn); },
  off(ev, fn) { this._h[ev] = (this._h[ev] || []).filter((f) => f !== fn); },
  emit(ev, ...a) { (this._h[ev] || []).forEach((f) => { try { f(...a); } catch (e) { console.error(e); } }); },
};

GD.init = async function () {
  const s = await api.getState();
  GD.state = s; GD.cfg = s.config; GD.winPos = s.winPos; GD.editMode = s.editMode;
  GD.display = s.wallpaper.display || GD.display;
  GD.applyVars();
  document.documentElement.classList.toggle('editing', GD.editMode);
  GD.loadWall(s.wallpaper);
  api.on('config', (c) => { GD.cfg = c; GD.applyVars(); GD.emit('config', c); GD.updateGlass(); });
  api.on('wallpaper', (w) => { GD.state.wallpaper = w; GD.display = w.display || GD.display; GD.loadWall(w); GD.emit('wallpaper', w); });
  api.on('win:pos', (p) => { GD.winPos = p; GD.updateGlass(); });
  api.on('edit', (v) => { GD.editMode = v; document.documentElement.classList.toggle('editing', v); GD.emit('edit', v); });
  window.addEventListener('resize', () => GD.updateGlass());
  return s;
};

/* Один цвет на всю программу: виджеты, панель, настройки */
GD.ACCENTS = { sage: ['Шалфей', '197, 211, 172'], ice: ['Лёд', '186, 220, 245'], white: ['Белый', '255, 255, 255'], violet: ['Фиалка', '196, 170, 255'], mint: ['Мята', '160, 232, 200'], peach: ['Персик', '255, 196, 160'], rose: ['Роза', '255, 172, 190'] };

GD.actions = {
  search:['Поиск Windows','search'], tasks:['Все окна','widgets'],lib:['Приложения','packs'],
  explore:['Проводник','folder'],desktop:['Рабочий стол','home'],start:['Пуск','sidebar']
};
GD.quick = () => [...new Set((GD.cfg.bar?.quick || []).filter(id=>Object.hasOwn(GD.actions,id)))];
GD.pointers = {
  frost:['Льдина','#defaff','#174463','M3 2L8 27 13 18 25 15Z','M3 2L13 18'],
  plum:['Слива','#312844','#f3e7ff','M3 2L4 25 10 19 15 29 20 26 15 17 25 16Z'],
  lime:['Оригами','#dcff8c','#203428','M3 2L9 27 14 15 29 11Z','M3 2L14 15'],
  ink:['Тушь','#15161c','#fff','M3 2Q5 18 2 26Q12 15 26 15Q13 11 3 2Z'],
  pearl:['Жемчуг','#fff','#596276','M3 2L6 21Q8 25 11 21L15 16 22 15Q26 14 22 11Z','M18 23a4 4 0 1 0 8 0a4 4 0 1 0-8 0'],
  ember:['Искра','#ffbc80','#542732','M3 2L10 24 13 16 23 14Z','M23 18V28M18 23H28'],
  pastel:['Лепесток','#ffa6cd','#602a51','M3 2Q29 4 22 17Q9 30 3 2Z','M4 3L24 25'],
  pixel:['Пиксель','#fff','#222541','M3 2H7V6H11V10H15V14H19V18H12V22H8V26H3Z'],
  halo:['Орбита','#151c30','#90f4fa','M3 2L5 17 16 7Z','M8 16A9 9 0 1 0 16 8'],
  aqua:['Манта','#65eddd','#123842','M3 2Q8 19 5 26L14 15 26 12Q18 7 3 2Z','M13 14Q16 21 24 24'],
  quill:['Перо','#d7caff','#423568','M3 2Q4 19 17 19L13 13 21 16Q20 4 3 2Z','M4 3L25 25'],
  bolt:['Молния','#ffe274','#432728','M3 2L6 20 11 16 16 29 17 13 23 14Z'],
  enamel:['Эмаль','#0663bd','#f2faff','M3 2L6 26 12 20 19 27 24 22 17 15 26 12Z','M7 8L10 15'],
  moss:['Росток','#c1ef94','#1f402d','M3 2Q26 3 18 17Q6 24 3 2Z','M4 3L23 25M18 19Q28 20 27 13Q21 12 18 19'],
  coral:['Стрела','#ff806f','#4d2536','M3 2L9 24 12 14 22 10Z','M12 14L23 26M18 14L26 22']
};
GD.zen = {
  zen:['Zen','default',11,8], mirror:['Зеркало','right_ptr',21,8],
  hand:['Указатель','pointer',13,9], write:['Карандаш','pencil',6,25],
  palm:['Ладонь','openhand',16,16], focus:['Прицел','crosshair',16,16]
};
GD.pointerURL = name => {
  if(Object.hasOwn(GD.zen,name)) return '../assets/zen/'+GD.zen[name][1]+'.svg';
  const p=GD.pointers[name]; if (!p) return '';
  const [,fill,line,shape,detail='']=p;
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><g stroke="'+line+'" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path fill="'+fill+'" d="'+shape+'"/><path fill="none" stroke-width="1.4" d="'+detail+'"/></g></svg>';
  return 'data:image/svg+xml,'+encodeURIComponent(svg);
};
// Each entry has a filled silhouette, internal cuts, and its own accent.
const dockArt = {
  files:['M3 9Q3 6 6 6H13L16 10H26Q29 10 29 13V24Q29 27 26 27H6Q3 27 3 24Z','M4 13H28','#ffca68'],
  library:['M4 4H13V13H4ZM19 4H28V13H19ZM4 19H13V28H4ZM19 19H28V28H19Z','','#bdaaff'],
  wsettings:['M4 7H28V11H4ZM4 21H28V25H4ZM8 4H13V14H8ZM19 18H24V28H19Z','M10 8V10M21 22V24','#b2c7d9'],
  settings:['M2 25L12 6 17 15 21 9 30 25Z','M8 24L13 16 17 22 21 18 25 24','#81cbff'],
  trash:['M7 10H25L23 28H9ZM5 6H27V7H5ZM13 3H19V5H13Z','M13 14V23M19 14V23','#b6c1ce'],
  browser:['M16 3A13 13 0 1 1 15.99 3Z','M16 3C7 8 7 24 16 29C25 24 25 8 16 3M4 16H28M6 9H26M6 23H26','#78baff'],
  telegram:['M2 15L29 4 24 28 15 21 10 25 10 18Z','M10 18L23 10 15 21','#74d6ff'],
  steam:['M4 14L10 17 16 11A7 7 0 1 1 23 18L15 25Q9 30 6 22L3 20Z','M19 11A4 4 0 1 0 27 11A4 4 0 1 0 19 11M5 18L12 21','#84a4ff'],
  discord:['M3 23Q3 14 8 7L13 6 14 9H18L19 6 24 7Q29 14 29 23L23 26 20 23H12L9 26Z','M11 16V18M21 16V18M11 22Q16 24 21 22','#a99dff'],
  spotify:['M3 16A13 13 0 1 0 29 16A13 13 0 1 0 3 16Z','M7 11Q16 8 25 13M8 16Q16 13 24 18M10 21Q16 19 22 23','#77e8a4'],
  code:['M3 9L6 6 14 12 23 3 29 6V26L23 29 14 20 6 26 3 23 10 16Z','M21 12L17 16 21 20Z','#5fbfff'],
  ai:['M16 2Q17 15 30 16Q17 17 16 30Q15 17 2 16Q15 15 16 2Z','M23 5H29M26 2V8','#f4bdff'],
  music:['M11 7L27 4V22A5 4 0 1 1 24 18V10L14 12V25A5 4 0 1 1 11 21Z','','#ff858f']
};
GD.sprite = (pack,i) => {
  const metal=pack==='graphite', d=metal?964:954;
  const x=(metal?[22,325,634,942]:[16,322,628,937])[i%4];
  const y=(metal?[35,337,643,940]:[29,332,629,927])[Math.floor(i/4)];
  return '<span class="crystal-icon '+pack+'" style="background-position:'+x/d*100+'% '+y/d*100+'%"></span>';
};
GD.art = (it,pack) => {
  const match=Object.keys(dockArt).find(k=>k===it.builtin) ||
    [['telegram','telegram'],['discord','discord'],['steam','steam'],['spotify','spotify'],['code|studio','code'],['chrome|edge|firefox|opera|браузер','browser'],['chatgpt|claude|copilot|gemini','ai'],['music|музык','music']].find(([pattern])=>new RegExp(pattern,'i').test(it.name||''))?.[1];
  if (pack==='graphite'||pack==='crystal') {
    const extra = [['clock','clock|часы'],['camera','camera|камера'],['heart','favorites|избранное']]
      .find(([id,re])=>it.builtin===id || new RegExp(re,'i').test(it.name||''))?.[0];
    const index=['library','files','wsettings','settings','trash','browser','telegram','steam','discord','spotify','code','ai','music','clock','camera','heart'].indexOf(match||extra);
    return index<0 ? null : GD.sprite(pack,index);
  }
  if (!match) return null;
  const [outline,cut,color]=dockArt[match];
  const wire=pack==='ice', paper=pack==='pop';
  const ink=wire?'#ecfaff':paper?color:'#f9f8ee';
  return `<svg data-theme="${pack}" viewBox="0 0 32 32" stroke-linecap="round" stroke-linejoin="round" fill="none">
    ${paper?'<path d="'+outline+'" fill="#131628" transform="translate(0 1.7)"/>':''}
    <path d="${outline}" stroke="${ink}" stroke-width="${wire?1.8:1}" fill="${wire?'#12273e99':ink}"/>
    <path d="${cut}" stroke="${wire?color:'#212432'}" stroke-width="${wire?1.5:2.1}"/>
  </svg>`;
};
GD.dockIcon = (it, pack = GD.cfg.iconPack) => {
  const custom = GD.cfg.customIcons?.[it.id];
  if (custom) return '<img draggable="false" alt="" src="' + GD.esc(custom) + '">';
  const original = it.icon ? '<img draggable="false" alt="" src="' + GD.esc(it.icon) + '">' : it.builtin ? Icons.app(it.builtin) : Icons.letterTile(it.name);
  if (!['graphite','crystal','ice','noir','pop'].includes(pack)) return original;
  return GD.art(it,pack) || original;
};
GD.applyVars = function () {
  const g = GD.cfg.glass, r = document.documentElement;
  r.style.setProperty('--widget-opacity', (GD.cfg.widgetOpacity ?? 100) / 100);
  r.style.setProperty('--dock-opacity', (GD.cfg.dockOpacity ?? 100) / 100);
  const st = g.style || 'clear';
  r.classList.remove('st-clear', 'st-light', 'st-dark');
  r.classList.add('st-' + st);
  const extra = st === 'light' ? 0.42 : st === 'dark' ? 0.2 : 0;
  r.style.setProperty('--blur', (g.blur || 0) + 'px');
  r.style.setProperty('--tint', Math.min(0.92, (g.tint || 0) / 100 + extra).toFixed(3));
  r.style.setProperty('--shine', ((g.shine ?? 75) / 100).toFixed(3));
  r.style.setProperty('--sat', ((g.saturation || 100) / 100).toFixed(2));
  r.style.setProperty('--radius', (g.radius || 28) + 'px');
  r.style.setProperty('--light', 1);
  r.style.setProperty('--glare', ((g.glare ?? 40) / 100).toFixed(2));
  r.style.setProperty('--shade', ((g.shade ?? 8) / 100).toFixed(2));
  r.style.setProperty('--noise', ((g.noise || 0) / 100).toFixed(2));
  const ac = GD.ACCENTS[(GD.cfg.look || {}).accent] || GD.ACCENTS.ice;
  r.style.setProperty('--ac', st === 'light' ? '32, 92, 140' : ac[1]);
  r.classList.toggle('lens-edge', g.lens === 'edge');
  r.classList.add('fx-appear', 'fx-jiggle');
};

GD.loadWall = function (w) {
  if (!w || !w.url) return;
  const img = new Image();
  img.onload = () => {
    GD.img = { w: img.naturalWidth, h: img.naturalHeight, url: w.url };
    document.documentElement.style.setProperty('--wall', `url("${w.url}")`);
    GD.updateGlass();
    GD.emit('wallready');
  };
  img.src = w.url;
  GD.sampleWall(w.url);
};

/* Положение обоев на экране — как Windows рисует их в режиме «Заполнение» */
GD.wallRect = function () {
  if (!GD.img) return null;
  const D = GD.display, iw = GD.img.w, ih = GD.img.h;
  const s = Math.max(D.width / iw, D.height / ih);
  const dw = iw * s, dh = ih * s;
  return { dw, dh, ox: (D.width - dw) / 2, oy: (D.height - dh) / 2 };
};

/* Выравнивает картинку обоев так, чтобы элемент «видел» то, что под ним на рабочем столе */
GD.alignWall = function (node, rect, pad) {
  const w = GD.wallRect();
  if (!w) return;
  const sx = GD.winPos.x - GD.display.x + rect.left - pad;
  const sy = GD.winPos.y - GD.display.y + rect.top - pad;
  node.style.backgroundSize = `${w.dw}px ${w.dh}px`;
  node.style.backgroundPosition = `${w.ox - sx}px ${w.oy - sy}px`;
};

/* Геометрия стекла. Карта линзы и маска кромки собраны из трёх кусков (левый край, середина, правый край)
   и считаются в двойном разрешении: край гладкий, а при изменении ширины ничего не пересчитывается. */
GD.LS = 2;
GD.capOf = (R, bezel) => Math.ceil(Math.max(R, bezel)) + 4;
function edgeDist(px, py, hw, hh, r) {
  const qx = Math.abs(px) - (hw - r), qy = Math.abs(py) - (hh - r);
  return [-(Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r), qx, qy];
}
/* кусок [x0, x0+w) стекла размером W×H; paint(d, i, dist, nx, ny) */
function slice(W, H, R, x0, w, base, paint) {
  const S = GD.LS, c = document.createElement('canvas');
  c.width = Math.round(w * S); c.height = Math.round(H * S);
  const x = c.getContext('2d'), im = x.createImageData(c.width, c.height), d = im.data;
  new Uint32Array(d.buffer).fill(base);
  const hw = W / 2, hh = H / 2, r = Math.min(R, hw, hh);
  for (let j = 0; j < c.height; j++) for (let i = 0; i < c.width; i++) {
    const px = x0 + (i + 0.5) / S - hw, py = (j + 0.5) / S - hh;
    const [dist, qx, qy] = edgeDist(px, py, hw, hh, r);
    let nx = 0, ny = 0;
    if (qx > 0 && qy > 0) { const l = Math.hypot(qx, qy) || 1; nx = qx / l; ny = qy / l; }
    else if (qx > qy) nx = 1; else ny = 1;
    paint(d, (j * c.width + i) * 4, dist, px < 0 ? -nx : nx, py < 0 ? -ny : ny);
  }
  x.putImageData(im, 0, 0);
  return c.toDataURL();
}
GD.lensParts = function (W, H, R, bezel) {
  const cap = GD.capOf(R, bezel), whole = W < cap * 2 + 4;
  const key = whole ? ['w', W, H, R, bezel].join('x') : ['s', H, R, bezel].join('x');
  if (GD._maps[key]) return GD._maps[key];
  const lens = (d, i, dist, nx, ny) => {
    if (dist >= bezel) return;
    const t = 1 - Math.max(0, dist) / bezel, mag = 1 - Math.sqrt(Math.max(0, 1 - t * t)); // профиль скруглённой линзы
    d[i] = 128 - nx * mag * 127; d[i + 1] = 128 - ny * mag * 127;
  };
  const rim = (d, i, dist) => { const t = Math.max(0, Math.min(1, 1 - dist / bezel)); d[i + 3] = Math.round(235 * t * t); };
  const V = cap * 2 + 8, G = 0xFF808080;
  return (GD._maps[key] = whole
    ? { whole, cap, map: slice(W, H, R, 0, W, G, lens), rim: slice(W, H, R, 0, W, 0, rim) }
    : { whole, cap, l: slice(V, H, R, 0, cap, G, lens), r: slice(V, H, R, V - cap, cap, G, lens), m: slice(V, H, R, cap, 4, G, lens),
        rl: slice(V, H, R, 0, cap, 0, rim), rr: slice(V, H, R, V - cap, cap, 0, rim), rm: slice(V, H, R, cap, 4, 0, rim) });
};

/* Яркость обоев под стеклом: на светлом фоне стекло само становится темнее, чтобы белый текст всегда читался */
GD.sampleWall = function (url) {
  GD.lum = null;
  const im = new Image(); im.crossOrigin = 'anonymous';
  im.onload = () => {
    try {
      const c = document.createElement('canvas'); c.width = 96; c.height = Math.max(8, Math.round(96 * im.naturalHeight / im.naturalWidth));
      const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0, c.width, c.height);
      const d = x.getImageData(0, 0, c.width, c.height).data, L = new Float32Array(c.width * c.height);
      for (let i = 0; i < L.length; i++) L[i] = (d[i * 4] * 0.2126 + d[i * 4 + 1] * 0.7152 + d[i * 4 + 2] * 0.0722) / 255;
      GD.lum = { L, w: c.width, h: c.height };
      GD.updateGlass();
    } catch (e) { /* картинка с другого источника — остаётся обычное затемнение */ }
  };
  im.src = url;
};
GD.lumAt = function (rect) {
  const w = GD.wallRect(), m = GD.lum;
  if (!w || !m) return null;
  const k = m.w / w.dw, X = GD.winPos.x - GD.display.x + rect.left - w.ox, Y = GD.winPos.y - GD.display.y + rect.top - w.oy;
  const x0 = Math.max(0, Math.floor(X * k)), x1 = Math.min(m.w - 1, Math.floor((X + rect.width) * k));
  const y0 = Math.max(0, Math.floor(Y * k)), y1 = Math.min(m.h - 1, Math.floor((Y + rect.height) * k));
  let s = 0, n = 0, mx = 0;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const v = m.L[y * m.w + x]; s += v; n++; if (v > mx) mx = v; }
  return n ? (s / n) * 0.6 + mx * 0.4 : null;
};

/* Плавная перестановка списка (FLIP): запоминаем, где были строки с data-id, перерисовываем и «доезжаем» на новые места.
   Новые строки появляются с анимацией, остальные плавно сдвигаются */
GD.flip = function (box, render, { sel = '[data-id]', enter = true } = {}) {
  if (!box) { render(); return; }
  const old = new Map();
  box.querySelectorAll(sel).forEach((n) => old.set(n.dataset.id, n.getBoundingClientRect().top));
  const first = old.size === 0;
  render();
  box.querySelectorAll(sel).forEach((n) => {
    const top = old.get(n.dataset.id);
    if (top == null) { if (enter && !first) n.classList.add('a-enter'); return; }
    const dy = top - n.getBoundingClientRect().top;
    if (Math.abs(dy) < 1) return;
    n.style.transition = 'none'; n.style.transform = `translateY(${dy}px)`;
    requestAnimationFrame(() => requestAnimationFrame(() => { n.style.transition = 'transform .42s cubic-bezier(.2, 1, .3, 1)'; n.style.transform = ''; }));
    setTimeout(() => { n.style.transition = ''; }, 520);
  });
};
/* Строка красиво «схлопывается», потом удаляется из данных */
GD.leave = function (node, done) {
  if (!node) { done(); return; }
  node.style.height = node.offsetHeight + 'px';
  node.classList.add('a-leave');
  requestAnimationFrame(() => { node.style.height = '0px'; });
  setTimeout(done, 260);
};
/* Перезапустить анимацию-класс */
GD.anim = function (el, cls, ms = 600) {
  if (!el) return;
  el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls);
  clearTimeout(el['_a' + cls]); el['_a' + cls] = setTimeout(() => el.classList.remove(cls), ms);
};

/* Короткое нажатие отдельно от двойного: одиночное срабатывает чуть позже, если второго клика не было */
GD.tap = function (el, fn, delay = 230) {
  let t = 0;
  el.addEventListener('click', (e) => {
    if (GD.editMode) return;
    if (e.detail > 1) { clearTimeout(t); return; }
    clearTimeout(t); t = setTimeout(() => fn(e), delay);
  });
  el.addEventListener('dblclick', () => clearTimeout(t));
};

/* o.rect — где элемент стоит на самом деле (без анимаций), o.still — положение не зависит от transform */
GD.glass = function (el, o = {}) {
  el.classList.add('glass');
  const id = 'lg' + (++GD._n) + Math.random().toString(36).slice(2, 6);
  el.insertAdjacentHTML('afterbegin',
    `<div class="g-lens"><div class="g-filt"><div class="g-bg"></div></div><div class="g-rimbox" style="filter:url(#${id}) blur(.9px)"><div class="g-rim"></div></div></div><div class="g-tint"></div><div class="g-shine"></div>` +
    `<svg class="g-svg" aria-hidden="true"><filter id="${id}" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB" primitiveUnits="userSpaceOnUse"></filter></svg>`);
  const q = (s) => el.querySelector(':scope > ' + s);
  const rec = { el, o, id, bg: q('.g-lens .g-bg'), rim: q('.g-lens .g-rim'), filt: q('.g-lens .g-filt'), rimbox: q('.g-lens .g-rimbox'), filter: q('.g-svg filter'), key: '', wh: '', mode: '', t: 0 };
  GD.glassEls.push(rec);
  GD.updateGlass();
  return rec;
};

const fe = (res, href) => `<feImage preserveAspectRatio="none" result="${res}" y="0" href="${href}"/>`;
function buildLens(g, W, H, R, bezel, edge) {
  const p = GD.lensParts(W, H, R, bezel); g.parts = p;
  g.filter.innerHTML = (p.whole ? fe('map', p.map)
    : fe('m', p.m) + fe('l', p.l) + fe('r', p.r) + '<feMerge result="map"><feMergeNode in="m"/><feMergeNode in="l"/><feMergeNode in="r"/></feMerge>') +
    '<feDisplacementMap in="SourceGraphic" in2="map" xChannelSelector="R" yChannelSelector="G"/>';
  g.imgs = [...g.filter.querySelectorAll('feImage')]; g.disp = g.filter.querySelector('feDisplacementMap');
  if (edge) {
    const s = g.rimbox.style, u = (x) => `url(${x})`;
    s.webkitMaskRepeat = 'no-repeat';
    if (p.whole) { s.webkitMaskImage = u(p.rim); s.webkitMaskSize = '100% 100%'; s.webkitMaskPosition = '0 0'; }
    else {
      s.webkitMaskImage = [p.rl, p.rr, p.rm].map(u).join(',');
      s.webkitMaskSize = `${p.cap}px 100%, ${p.cap}px 100%, calc(100% - ${p.cap * 2 - 0.5}px) 100%`;
      s.webkitMaskPosition = `0 0, 100% 0, ${p.cap - 0.25}px 0`;
    }
  }
}
function sizeLens(g, W, H) {
  const p = g.parts, set = (n, x, w) => { n.setAttribute('x', x); n.setAttribute('width', w); n.setAttribute('height', H); };
  if (p.whole) set(g.imgs[0], 0, W);
  else { set(g.imgs[0], 0, W); set(g.imgs[1], 0, p.cap); set(g.imgs[2], W - p.cap, p.cap); }
}

GD.updateGlass = function (only) {
  if (!only) document.querySelectorAll('.wall-align').forEach((n) => GD.alignWall(n, n.getBoundingClientRect(), 0));
  const cg = GD.cfg.glass, edge = cg.lens === 'edge';
  for (const g of only ? [only] : GD.glassEls) {
    if (!g.el.isConnected) continue;
    const W = Math.round(g.el.offsetWidth), H = Math.round(g.el.offsetHeight);
    if (!W || !H) continue;
    const rect = g.o.rect ? g.o.rect() : g.el.getBoundingClientRect();
    if (!g.live) { GD.alignWall(g.bg, rect, 60); if (edge) GD.alignWall(g.rim, rect, 60); }
    if (!only || g.radius == null) {
      g.radius = Math.round(parseFloat(getComputedStyle(g.el).borderTopLeftRadius) || 0);
      if (g.o.auto !== false) {
        // 0.35 — тёмный фон, дальше чем светлее, тем сильнее затемнение
        const L = GD.lumAt({ left: rect.left, top: rect.top, width: W, height: H });
        const base = (cg.shade ?? 8) / 100;
        if (L != null && cg.style !== 'light') g.el.style.setProperty('--shade', Math.min(0.62, base + Math.max(0, L - 0.35) * 0.4).toFixed(3)); else g.el.style.removeProperty('--shade');
      }
    }
    const mode = edge ? 'edge' : 'full';
    if (g.mode !== mode) { g.mode = mode; g.filt.style.filter = edge ? 'none' : `url(#${g.id}) blur(.5px)`; g.key = ''; }
    // у стекла Apple линза — только тонкая полоса по краю, середина чистая
    const bezel = edge ? 12 : Math.round(Math.max(10, Math.min(40, g.radius * 0.95, Math.min(W, H) * 0.3)));
    const small = W < GD.capOf(g.radius, bezel) * 2 + 4;
    const key = [small ? W : 's', H, g.radius, bezel].join('x');
    if (key !== g.key) {
      clearTimeout(g.t);
      const gen = () => { g.key = key; buildLens(g, W, H, g.radius, bezel, edge); g.wh = ''; sizeLens(g, W, H); g.disp.setAttribute('scale', g.sc); };
      g.sc = ((cg.refraction ?? 55) * 0.9).toFixed(1);
      if (!g.key) gen(); else g.t = setTimeout(gen, 120);
      continue;
    }
    const wh = W + 'x' + H;
    if (wh !== g.wh) { g.wh = wh; sizeLens(g, W, H); }
    const sc = ((cg.refraction ?? 55) * 0.9).toFixed(1);
    if (sc !== g.sc || !g.disp.hasAttribute('scale')) { g.sc = sc; g.disp.setAttribute('scale', sc); }
  }
};

/* Блик на стекле идёт за курсором */
GD.interactive = function (el) {
  el.addEventListener('mousemove', (e) => {
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    el.style.setProperty('--mx', (x * 100).toFixed(1) + '%');
    el.style.setProperty('--my', (y * 100 - 30).toFixed(1) + '%');
    el.style.setProperty('--gx', (14 + x * 40).toFixed(1) + '%');
  });
  el.addEventListener('mouseleave', () => {
    el.style.removeProperty('--mx'); el.style.removeProperty('--my'); el.style.removeProperty('--gx');
  });
};

GD.esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
GD.cap = (s) => s ? s[0].toUpperCase() + s.slice(1) : s;
GD.plural = (n, a, b, c) => { n = Math.abs(n) % 100; const n1 = n % 10; if (n > 10 && n < 20) return c; if (n1 > 1 && n1 < 5) return b; if (n1 === 1) return a; return c; };
