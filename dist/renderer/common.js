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

GD.applyVars = function () {
  const g = GD.cfg.glass, e = GD.cfg.effects, r = document.documentElement;
  const st = g.style || 'clear';
  r.classList.remove('st-clear', 'st-light', 'st-dark');
  r.classList.add('st-' + st);
  const extra = st === 'light' ? 0.42 : st === 'dark' ? 0.2 : 0;
  r.style.setProperty('--blur', (g.blur || 0) + 'px');
  r.style.setProperty('--tint', Math.min(0.92, (g.tint || 0) / 100 + extra).toFixed(3));
  r.style.setProperty('--shine', ((g.shine ?? 75) / 100).toFixed(3));
  r.style.setProperty('--sat', ((g.saturation || 100) / 100).toFixed(2));
  r.style.setProperty('--radius', (g.radius || 28) + 'px');
  r.style.setProperty('--light', e.light ? 1 : 0.35);
  r.style.setProperty('--glare', ((g.glare ?? 40) / 100).toFixed(2));
  r.style.setProperty('--shade', ((g.shade ?? 8) / 100).toFixed(2));
  r.style.setProperty('--noise', ((g.noise || 0) / 100).toFixed(2));
  r.classList.toggle('lens-edge', g.lens === 'edge');
  r.classList.toggle('fx-appear', !!e.appear);
  r.classList.toggle('fx-jiggle', !!e.jiggle);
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

/* Карта смещения для эффекта линзы: края стекла преломляют фон внутрь */
GD.makeMap = function (W, H, R, bezel) {
  const key = [W, H, R, bezel].join('x');
  if (GD._maps[key]) return GD._maps[key];
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  const im = ctx.createImageData(W, H), d = im.data;
  new Uint32Array(d.buffer).fill(0xFF808080); // середина: «без смещения»
  const hw = W / 2, hh = H / 2, r = Math.min(R, hw, hh);
  // считаем только полосу у края — внутри всё равно ничего не смещается (так в разы быстрее)
  const m = Math.ceil(Math.max(bezel, r)) + 2;
  for (let y = 0; y < H; y++) {
    const band = y < m || y >= H - m;
    for (let x = 0; x < W; x++) {
      if (!band && x === m && W - m > m) x = W - m;
      const px = x + 0.5 - hw, py = y + 0.5 - hh;
      const qx = Math.abs(px) - (hw - r), qy = Math.abs(py) - (hh - r);
      const out = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
      const inn = Math.min(Math.max(qx, qy), 0);
      const dist = -(out + inn - r); // >0 внутри
      if (dist >= bezel) continue;
      let nx = 0, ny = 0;
      if (qx > 0 && qy > 0) { const l = Math.hypot(qx, qy) || 1; nx = qx / l; ny = qy / l; }
      else if (qx > qy) { nx = 1; } else { ny = 1; }
      nx *= px < 0 ? -1 : 1; ny *= py < 0 ? -1 : 1;
      const t = 1 - Math.max(0, dist) / bezel;
      const mag = 1 - Math.sqrt(Math.max(0, 1 - t * t)); // профиль скруглённой линзы
      const i = (y * W + x) * 4;
      d[i] = 128 - nx * mag * 127;
      d[i + 1] = 128 - ny * mag * 127;
    }
  }
  ctx.putImageData(im, 0, 0);
  const url = c.toDataURL();
  GD._maps[key] = url;
  return url;
};

/* Маска «кромки» для стекла Apple: непрозрачна у самого края и плавно исчезает к середине */
GD.rimMask = function (W, H, R, bz) {
  const key = ['rim', W, H, R, bz].join('x');
  if (GD._maps[key]) return GD._maps[key];
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d'), im = x.createImageData(W, H), d = im.data;
  const hw = W / 2, hh = H / 2, r = Math.min(R, hw, hh), m = Math.ceil(Math.max(bz, r)) + 2;
  for (let j = 0; j < H; j++) {
    const band = j < m || j >= H - m;
    for (let i = 0; i < W; i++) {
      if (!band && i === m && W - m > m) i = W - m;
      const px = i + 0.5 - hw, py = j + 0.5 - hh, qx = Math.abs(px) - (hw - r), qy = Math.abs(py) - (hh - r);
      const dist = -(Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r);
      const t = Math.max(0, Math.min(1, 1 - dist / bz));
      d[(j * W + i) * 4 + 3] = Math.round(200 * t * t);
    }
  }
  x.putImageData(im, 0, 0);
  return (GD._maps[key] = c.toDataURL());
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

GD.glass = function (el, o = {}) {
  el.classList.add('glass');
  const id = 'lg' + (++GD._n) + Math.random().toString(36).slice(2, 6);
  el.insertAdjacentHTML('afterbegin',
    `<div class="g-lens"><div class="g-filt" style="filter:url(#${id})"><div class="g-bg"></div></div><div class="g-rimbox" style="filter:url(#${id}) blur(1.5px) saturate(1.2) brightness(1.06)"><div class="g-rim"></div></div></div><div class="g-tint"></div><div class="g-shine"></div>` +
    `<svg class="g-svg" aria-hidden="true"><filter id="${id}" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB" primitiveUnits="userSpaceOnUse">` +
    `<feImage preserveAspectRatio="none" x="0" y="0" result="map"/>` +
    `<feDisplacementMap in="SourceGraphic" in2="map" scale="0" xChannelSelector="R" yChannelSelector="G"/></filter></svg>`);
  const rec = {
    el, o, id,
    bg: el.querySelector(':scope > .g-lens .g-bg'),
    rim: el.querySelector(':scope > .g-lens .g-rim'),
    rimbox: el.querySelector(':scope > .g-lens .g-rimbox'),
    feImage: el.querySelector(':scope > .g-svg feImage'),
    disp: el.querySelector(':scope > .g-svg feDisplacementMap'),
    key: '', t: 0,
  };
  GD.glassEls.push(rec);
  GD.updateGlass();
  return rec;
};

GD.updateGlass = function () {
  document.querySelectorAll('.wall-align').forEach((n) => GD.alignWall(n, n.getBoundingClientRect(), 0));
  for (const g of GD.glassEls) {
    if (!g.el.isConnected) continue;
    const rect = g.el.getBoundingClientRect();
    const W = Math.round(g.el.offsetWidth), H = Math.round(g.el.offsetHeight);
    if (!W || !H) continue;
    GD.alignWall(g.bg, rect, 60);
    const edge = GD.cfg.glass.lens === 'edge';
    if (edge) GD.alignWall(g.rim, rect, 60);
    const radius = parseFloat(getComputedStyle(g.el).borderTopLeftRadius) || 0;
    const refr = (GD.cfg.glass.refraction ?? 55);
    g.feImage.setAttribute('width', W);
    g.feImage.setAttribute('height', H);
    g.disp.setAttribute('scale', (refr * (edge ? 0.9 : 0.9)).toFixed(1));
    // у стекла Apple линза — только тонкая полоса по краю, середина чистая
    const bezel = edge ? 14 : Math.round(Math.max(10, Math.min(40, radius * 0.95, Math.min(W, H) * 0.3)));
    const key = [W, H, Math.round(radius), bezel, edge].join('x');
    if (key !== g.key) {
      // во время анимаций размеров карта растягивается, а пересчитывается, когда размер устоялся
      clearTimeout(g.t);
      const gen = () => {
        g.key = key; g.feImage.setAttribute('href', GD.makeMap(W, H, Math.round(radius), bezel));
        if (edge) { g.rimbox.style.webkitMaskImage = `url(${GD.rimMask(W, H, Math.round(radius), bezel)})`; g.rimbox.style.webkitMaskSize = `${W}px ${H}px`; }
      };
      if (!g.key) gen(); else g.t = setTimeout(gen, 140);
    }
  }
};

/* Свет за курсором и наклон */
GD.interactive = function (el, { tilt = true, max = 6 } = {}) {
  el.addEventListener('mousemove', (e) => {
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    el.style.setProperty('--mx', (x * 100).toFixed(1) + '%');
    el.style.setProperty('--my', (y * 100 - 30).toFixed(1) + '%');
    el.style.setProperty('--gx', (14 + x * 40).toFixed(1) + '%');
    if (tilt && GD.cfg.effects.tilt && !GD.editMode) {
      el.style.transform = `perspective(700px) rotateX(${((0.5 - y) * max).toFixed(2)}deg) rotateY(${((x - 0.5) * max).toFixed(2)}deg) scale(1.015)`;
    }
  });
  el.addEventListener('mouseleave', () => {
    el.style.removeProperty('--mx'); el.style.removeProperty('--my'); el.style.removeProperty('--gx');
    el.style.transform = '';
  });
};

GD.esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
GD.cap = (s) => s ? s[0].toUpperCase() + s.slice(1) : s;
GD.plural = (n, a, b, c) => { n = Math.abs(n) % 100; const n1 = n % 10; if (n > 10 && n < 20) return c; if (n1 > 1 && n1 < 5) return b; if (n1 === 1) return a; return c; };
