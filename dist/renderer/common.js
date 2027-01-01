/* Общий слой для всех окон: конфиг, обои, «жидкое стекло», эффекты */
const GD = {
  cfg: null, state: null, winPos: { x: 0, y: 0 }, display: { x: 0, y: 0, width: 1920, height: 1080 },
  img: null, editMode: false, glassEls: [], _h: {}, _n: 0, _maps: {},
  on(ev, fn) { (this._h[ev] = this._h[ev] || []).push(fn); },
  off(ev, fn) { this._h[ev] = (this._h[ev] || []).filter((f) => f !== fn); },
  emit(ev, ...a) { (this._h[ev] || []).forEach((f) => { try { f(...a); } catch (e) { console.error(e); } }); },
};

// WebView2 exposes high-resolution two-finger gestures as small pixel deltas.
GD.preciseWheel = e => !e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey &&
  e.deltaMode===0 && Math.abs(e.deltaY)>0 && Math.abs(e.deltaY)<48 && Math.abs(e.deltaY)>Math.abs(e.deltaX);
GD.scrollGain = () => Math.min(4,Math.max(1,(Number(GD.cfg?.scrollSpeed)||200)/100));
GD.scrollGesture = e => {
  if(e.defaultPrevented || !e.cancelable || !GD.preciseWheel(e) || GD.scrollGain()===1)return;
  for(const node of e.composedPath()){
    if(!(node instanceof HTMLElement)||node.scrollHeight<=node.clientHeight+1)continue;
    if(!['auto','scroll'].includes(getComputedStyle(node).overflowY))continue;
    if(e.deltaY<0?node.scrollTop<=0:node.scrollTop+node.clientHeight>=node.scrollHeight-1)continue;
    e.preventDefault();
    node.scrollBy({top:e.deltaY*GD.scrollGain(),behavior:'instant'});
    return;
  }
};
// Existing settings have no screen property and belong to the primary display.
GD.widgetsFor = (screen = 0) => GD.cfg.widgets.filter(w => (w.screen ?? 0) === screen);

// Coordinates belong to the monitor's saved layout. During a resolution or DPI
// change, solve collisions in a temporary layout without writing back to config.
GD.widgetLayout = function (widgets, sizes, width, height) {
  const boxes = widgets.map(item => {
    const [w,h] = sizes[item.size] || sizes.small;
    return {id:item.id,x:Math.round(+item.x||0),y:Math.round(+item.y||0),w,h};
  });
  const result = new Map();
  const right = boxes.reduce((max,b)=>Math.max(max,b.x+b.w),0);
  const bottom = boxes.reduce((max,b)=>Math.max(max,b.y+b.h),0);
  // Preserve deliberate overlaps and the 20px edge allowance used in edit mode.
  if (right <= width+20 && bottom <= height+20 && boxes.every(b=>b.x>=-20 && b.y>=-20)) {
    for (const {id,x,y} of boxes) result.set(id,{x,y});
    return result;
  }
  const gap = 10;
  const placed = [];
  const fit = (p, edge, available, size) => {
    const limit = Math.max(0,available-size);
    const margin = Math.min(12,Math.floor(limit/2));
    const max = limit-margin;
    const target = edge <= available ? p : margin + p*(max-margin)/Math.max(1,edge-size);
    return Math.max(margin,Math.min(max,Math.round(target)));
  };
  boxes.sort((a,b)=>b.w*b.h-a.w*a.h || a.y-b.y || a.x-b.x);
  for (const box of boxes) {
    const {w,h,id} = box, maxX = Math.max(0,width-w), maxY = Math.max(0,height-h);
    const tx = fit(box.x,right,width,w), ty = fit(box.y,bottom,height,h);
    let best = {x:tx,y:ty}, score = Infinity;
    // At every possible horizontal boundary, merge forbidden Y intervals.
    // The nearest free point is either the target or on a widget edge.
    for (const space of [gap,0]) {
      const xs = new Set([tx,0,maxX]);
      for (const p of placed) { xs.add(p.x+p.w+space); xs.add(p.x-w-space); }
      for (const x of xs) {
        const dx = (x-tx)**2;
        if (x<0 || x>maxX || dx>=score) continue;
        const consider = (lo,hi) => {
          if (hi<lo) return;
          const y = Math.max(lo,Math.min(ty,hi));
          const distance = dx+(y-ty)**2;
          if (distance<score) { score=distance; best={x,y}; }
        };
        let y=0;
        for (const p of placed) {
          if (x+w+space<=p.x || p.x+p.w+space<=x) continue;
          consider(y,Math.min(maxY,p.y-h-space));
          y = Math.max(y,p.y+p.h+space);
          if (y>maxY) break;
        }
        consider(y,maxY);
        if (!score) break;
      }
      if (Number.isFinite(score)) break;
    }
    result.set(id,best);
    placed.push({...best,w,h});
    placed.sort((a,b)=>a.y-b.y);
  }
  return result;
};

GD.init = async function () {
  document.addEventListener('wheel', GD.scrollGesture,{passive:false});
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

GD.panelStyles = [['glass','Стекло'],['ink','Графит'],['island','Капсула']];
GD.actions = {
  tray:['Приложения в фоне','up'], manager:['Диспетчер задач','activity'],clipboard:['История буфера обмена','clipboard'],run:['Выполнить','terminal'],
  search:['Поиск Windows','search'], tasks:['Все окна','windowIcon'],lib:['Приложения','packs'],
  explore:['Проводник','folder'],desktop:['Рабочий стол','home'],start:['Пуск','sidebar']
};
GD.quick = () => [...new Set((GD.cfg.bar?.quick || []).filter(id=>Object.hasOwn(GD.actions,id)))];
GD.gallery = {night:'Полночь',smoke:'Дымчатое стекло',solar:'Дуэт',lucide:'Линия',pixelarticons:'Пиксель',fluent:'Объекты',graphite:'Графит',crystal:'Кристалл'};
GD.cursors = {"ice":["Bibata Ice",55,17,256],
  "classic":["Bibata Classic",55,17,256],
  "mac":["macOS",80,38,256],
  "breeze":["BreezeX Light",69,30,257],
  "pink":["Fuchsia",33,33,257],
  "amber":["Bibata Amber",55,17,256],
  "rose":["Rosé Pine",57,30,200],
  "dawn":["Rosé Dawn",57,30,200],
  "fpop":["Fuchsia Pop",128,16,257],
  "white":["macOS White",128,36,256],
  "left":["BreezeX Left",181,30,257],
  "right":["Bibata Left",204,17,256],
  "hand":["macOS Hand",92,53,257],
  "link":["BreezeX Hand",117,36,257],
  "pen":["macOS Pencil",37,218,257],
  "pipette":["BreezeX Pick",53,201,257],
  "target":["Fuchsia Aim",128,128,257],
  "cross":["macOS Cross",128,128,257],
  "dot":["Google Dot",100,100,200],
  "pirate":["Rosé Pirate",100,100,200]};
GD.pointerURL=id=>Object.hasOwn(GD.cursors,id)?'../assets/pointers/'+id+'.svg':'';
GD.hotspot=(id,size)=>{
  const [,x,y,n]=GD.cursors[id];
  return [x,y].map(v=>Math.min(size-1,Math.round(v*size/n)));
};
GD.sprite = (pack,i) => {
  const layout={
    night:[284,[45,338,631,925],[62,352,643,932]],
    smoke:[288,[21,325,627,935],[48,346,649,947]],
    graphite:[290,[22,325,634,942],[35,337,643,940]],
    crystal:[300,[16,322,628,937],[29,332,629,927]]
  }[pack];
  if(!layout)return '<img class="galleryGlyph" draggable="false" alt="" src="../assets/gallery/'+pack+'-'+i+'.svg">';
  const [size,x,y]=layout,d=1254-size;
  return '<span class="crystal-icon '+pack+'" style="background-image:url(../assets/'+pack+'.png);background-size:'+125400/size+'%;background-position:'+x[i%4]/d*100+'% '+y[Math.floor(i/4)]/d*100+'%"></span>';
};
GD.tint = color => {
  const root=document.documentElement;
  if(!/^#[a-f0-9]{6}$/i.test(color)){root.style.removeProperty('--iconTone');return}
  let filter=document.getElementById('gdTone');
  if(!filter){
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.style.cssText='position:absolute;width:0;height:0;pointer-events:none';
    svg.innerHTML='<filter id="gdTone" color-interpolation-filters="sRGB"><feColorMatrix type="matrix"/></filter>';
    document.body.append(svg); filter=svg.firstChild;
  }
  const channels=color.slice(1).match(/../g).map(h=>parseInt(h,16)/255);
  filter.firstChild.setAttribute('values',channels.map(c=>[.24,.75,.1].map(l=>l*(.27+c*.86)).join(' ')+' 0 '+c*.12).join(' ')+' 0 0 0 1 0');
  root.style.setProperty('--iconTone','url(#gdTone)');
};
GD.art = (it,pack) => {
  const match=it.builtin ||
    [['telegram','telegram'],['discord','discord'],['steam','steam'],['spotify','spotify'],['code|studio','code'],['chrome|edge|firefox|opera|браузер','browser'],['chatgpt|claude|copilot|gemini','ai'],['music|музык','music']].find(([pattern])=>new RegExp(pattern,'i').test(it.name||''))?.[1];
  if (Object.hasOwn(GD.gallery,pack)) {
    const extra = [['clock','clock|часы'],['camera','camera|камера'],['heart','favorites|избранное']]
      .find(([id,re])=>it.builtin===id || new RegExp(re,'i').test(it.name||''))?.[0];
    const index=['library','files','wsettings','settings','trash','browser','telegram','steam','discord','spotify','code','ai','music','clock','camera','heart'].indexOf(match||extra);
    return index<0 ? null : GD.sprite(pack,index);
  }
  return null;
};
GD.dockIcon = (it, pack = GD.cfg.iconPack) => {
  const custom = GD.cfg.customIcons?.[it.id];
  if(typeof custom==='string' && custom.startsWith('gallery:')){
    const [,set,num]=custom.split(':');
    if(Object.hasOwn(GD.gallery,set)&&Number.isInteger(+num)&&+num>=0&&+num<16)return GD.sprite(set,+num);
  }
  if (custom) return '<img draggable="false" alt="" src="' + GD.esc(custom) + '">';
  const original = it.icon ? '<img draggable="false" alt="" src="' + GD.esc(it.icon) + '">' : it.builtin ? Icons.app(it.builtin) : Icons.letterTile(it.name);
  if (!Object.hasOwn(GD.gallery,pack)) return original;
  return GD.art(it,pack) || original;
};
GD.applyVars = function () {
  GD.tint(GD.cfg.iconTint);
  for(const key of ['bar','dock']){
    const style=GD.cfg[key]?.style;
    document.documentElement.dataset[key+'Style']=GD.panelStyles.some(([id])=>id===style)?style:'glass';
  }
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
  if (GD.wallURL === w.url) { GD.updateGlass(); return; }
  GD.wallURL = w.url;
  const img = new Image();
  img.onerror = () => { if (GD.wallURL === w.url) GD.wallURL = null; };
  img.onload = () => {
    if (GD.wallURL !== w.url) return;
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
    if (GD.wallURL !== url) return;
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
