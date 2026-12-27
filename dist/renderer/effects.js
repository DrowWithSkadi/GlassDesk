/* Живые эффекты рабочего стола на одном холсте: снег (оседает на виджетах), дождь, туман,
   звёзды, падающие звёзды, северное сияние, пыль в луче, солнечные лучи.
   ~30 кадров/с, сам засыпает, когда всё выключено или окно скрыто. */
const FX = (() => {
  let cv, ctx, cvB, ctxB, cvF, ctxF, W = 0, H = 0, dpr = 1, running = false, last = 0, t0 = performance.now();
  let cfg = {};
  let getRects = () => [];
  const st = { snow: [], rain: [], stars: [], dust: [], shoot: [], piles: new Map() };
  let fogImg = null;

  const rnd = (a, b) => a + Math.random() * (b - a);
  const on = (k) => !!cfg[k];
  const amt = (k, d = 50) => (cfg[k + 'Amount'] ?? d) / 100;

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    W = innerWidth; H = innerHeight;
    for (const [c, x] of [[cvB, ctxB], [cvF, ctxF]]) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); x.setTransform(dpr, 0, 0, dpr, 0, 0); }
    fogImg = null; st.stars = [];
  }

  /* ---------- Снег с оседанием ---------- */
  const flake = (top) => ({ vx: 0, vy: 0, x: rnd(0, W), y: top ? rnd(-40, -5) : rnd(0, H), r: rnd(0.8, 3.1), s: rnd(0.45, 1.25), w: rnd(0, 6.28), o: rnd(0.4, 0.95) });
  /* Сугроб лежит по настоящему контуру виджета, вместе со скруглением: у него есть «земля» (ground) и толщина снега
     по нормали к краю. Форма зависит только от самого виджета (id), поэтому не меняется от мышки и одинакова при каждом запуске. */
  const EDGE = 1.12;                                   // до какого угла (рад) снег заходит на скругление
  const ground = (r, lx) => { const R = r.rad, d = lx < R ? R - lx : lx > r.w - R ? lx - (r.w - R) : 0; return d > 0 ? R - Math.sqrt(Math.max(0, R * R - d * d)) : 0; };
  const slopeAt = (r, lx) => { const R = r.rad, d = lx < R ? R - lx : lx > r.w - R ? lx - (r.w - R) : 0; return Math.asin(Math.min(1, d / R)); };
  const taper = (th) => (th >= EDGE ? 0 : Math.cos(th / EDGE * Math.PI / 2) ** 0.85);
  const hash = (s) => { let h = 7; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
  function seedPile(id, w, nb) {
    const q = hash(id), a = (q % 628) / 100, b = ((q >> 9) % 628) / 100, h = new Float32Array(nb);
    for (let k = 0; k < nb; k++) { const x = (k + 0.5) * w / nb; h[k] = 5.4 + 1.9 * Math.sin(x * 0.021 + a) + 1.1 * Math.sin(x * 0.053 + b); }
    return h;
  }
  function pileFor(r) {
    let p = st.piles.get(r.id);
    const nb = Math.max(8, Math.round(r.w / 4));
    if (!p) { p = { nb, h: seedPile(r.id, r.w, nb), a: 0, age: hash(r.id) % 5, dirty: true, seed: (hash(r.id) % 100) / 10 }; st.piles.set(r.id, p); }
    else if (p.nb !== nb) { // виджет стал другого размера — тот же снег растягивается, а не насыпается заново
      const o = p.h, h = new Float32Array(nb);
      for (let k = 0; k < nb; k++) { const u = k / (nb - 1) * (p.nb - 1), i = Math.floor(u), f = u - i; h[k] = o[i] * (1 - f) + (o[i + 1] ?? o[i]) * f; }
      p.nb = nb; p.h = h; p.dirty = true;
    }
    if (p.r && p.r.w !== r.w) p.dirty = true;
    p.r = r; p.seen = true;
    return p;
  }
  function deposit(p, x, size) {
    const r = p.r, lx = x - r.x, th = slopeAt(r, lx);
    if (th > EDGE * 0.85) return false;
    const i = Math.min(p.nb - 1, Math.max(0, Math.floor(lx / r.w * p.nb)));
    const cap = 14 * (cfg.snowPile ?? 1);
    if (p.h[i] >= cap) return true;
    const add = size * 0.55;
    for (let d = -5; d <= 5; d++) { const j = i + d; if (j < 0 || j >= p.nb) continue; p.h[j] = Math.min(cap, p.h[j] + add * Math.exp(-d * d / 9)); }
    return true;
  }
  const PX = 14, PY = 26;                              // поля картинки сугроба
  function renderPile(p) {
    const r = p.r, n = p.nb, h = p.h, bw = r.w / n, R = r.rad;
    const cw = Math.ceil((r.w + PX * 2) * dpr), ch = Math.ceil((PY + R + 10) * dpr);
    const c = p.cv || (p.cv = document.createElement('canvas'));
    if (c.width !== cw || c.height !== ch) { c.width = cw; c.height = ch; }
    const x = c.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, cw, ch); x.setTransform(dpr, 0, 0, dpr, PX * dpr, PY * dpr);
    const hAt = (lx) => { const u = Math.max(0, Math.min(n - 1, lx / bw - 0.5)), i = Math.floor(u), f = u - i; return h[i] * (1 - f) + h[Math.min(n - 1, i + 1)] * f; };
    // точки вдоль края: левое скругление, прямая часть, правое скругление → [x, y, нормаль, толщина]
    const pts = [], add = (lx, ly, th, sg) => pts.push([lx, ly, Math.sin(th) * sg, -Math.cos(th), Math.max(0, hAt(lx)) * taper(th)]);
    for (let k = 0; k < 9; k++) { const th = EDGE * (1 - k / 9); add(R - R * Math.sin(th), R - R * Math.cos(th), th, -1); }
    const m = Math.max(2, Math.round((r.w - 2 * R) / 7));
    for (let k = 0; k <= m; k++) add(R + (r.w - 2 * R) * k / m, 0, 0, 1);
    for (let k = 1; k <= 9; k++) { const th = EDGE * k / 9; add(r.w - R + R * Math.sin(th), R - R * Math.cos(th), th, 1); }
    let mx = 0; for (const q of pts) mx = Math.max(mx, q[4]);
    if (mx < 0.35) { p.empty = true; return; }
    p.empty = false;
    const up = pts.map(([a, b, nx, ny, t]) => [a + nx * t, b + ny * t]);
    // снизу снег чуть заходит на стекло мягкой волной
    const lo = pts.map(([a, b, nx, ny, t]) => { const s = Math.min(1, t / 4) * Math.min(1, 1.15 - Math.abs(nx) * 1.1) * (1.5 + 0.9 * Math.sin(a * 0.045 + p.seed) + 0.5 * Math.sin(a * 0.11 + p.seed * 2)); return [a - nx * s, b - ny * s]; });
    const curve = (q, first) => { first ? x.moveTo(q[0][0], q[0][1]) : x.lineTo(q[0][0], q[0][1]); for (let k = 1; k < q.length - 1; k++) x.quadraticCurveTo(q[k][0], q[k][1], (q[k][0] + q[k + 1][0]) / 2, (q[k][1] + q[k + 1][1]) / 2); x.lineTo(q[q.length - 1][0], q[q.length - 1][1]); };
    const body = () => { x.beginPath(); curve(up, true); curve([...lo].reverse(), false); x.closePath(); };
    x.save(); x.shadowColor = 'rgba(12,22,44,0.34)'; x.shadowBlur = 5 * dpr; x.shadowOffsetY = 2 * dpr; body(); x.fillStyle = '#e9f0fb'; x.fill(); x.restore();
    const g = x.createLinearGradient(0, -mx, 0, Math.max(4, R * 0.5));
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.55, '#f3f7fe'); g.addColorStop(1, '#cfdcf0');
    body(); x.fillStyle = g; x.fill();
    x.save(); body(); x.clip(); // мягкая тень у стекла и светлая кромка сверху — снег выглядит объёмным
    x.lineWidth = 3; x.strokeStyle = 'rgba(150,176,214,0.28)'; x.beginPath(); curve(lo, true); x.stroke();
    x.lineWidth = 1.6; x.strokeStyle = 'rgba(255,255,255,0.95)'; x.beginPath(); curve(up, true); x.stroke();
    x.restore();
  }
  /* Перерисовать сугроб — дорого, поэтому за кадр меняем не больше одного (плюс тот, на котором сейчас работает Снежок) */
  function drawPiles(dt) {
    const now = performance.now(), mine = SM.s && SM.s.pid;
    let next = null;
    for (const [id, p] of st.piles) if (p.seen && p.dirty && p.cv && id !== mine && now - (p.at || 0) > 400 && (!next || (p.at || 0) < (next.at || 0))) next = p;
    for (const [id, p] of st.piles) {
      if (!p.seen) { st.piles.delete(id); continue; }
      p.seen = false; p.age += dt;
      const h = p.h, n = p.nb;
      if (p.age - (p.sm ?? (p.sm = p.age - p.seed * 0.5)) >= 6) { p.sm = p.age; for (let k = 0; k < n; k++) h[k] = h[k] * 0.96 + ((h[k - 1] ?? h[k]) + (h[k + 1] ?? h[k])) * 0.02; p.dirty = true; }
      if (!p.cv || p === next || (p.dirty && (id === mine || now - p.brushed < 150) && now - (p.at || 0) > 60)) { p.dirty = false; p.at = now; renderPile(p); }
      p.a = Math.min(1, p.a + 0.05 * dt);
      if (p.empty) continue;
      ctx.globalAlpha = p.a;
      ctx.drawImage(p.cv, p.r.x - PX, p.r.y - PY, p.cv.width / dpr, p.cv.height / dpr);
      ctx.globalAlpha = 1;
    }
  }
  // снежинка нарисована один раз, дальше только копируется
  let dot = null, roll = null;
  const spray = [];
  function sprayFrame(dt) {
    for (let i = spray.length-1; i >= 0; i--) {
      const q = spray[i];
      q.age += dt;
      if (q.age > 23) { spray.splice(i,1); continue; }
      q.vy += .46 * dt; q.vx *= Math.pow(.95,dt);
      q.x += q.vx * dt; q.y += q.vy * dt;
      ctx.globalAlpha = Math.min(1,(23-q.age)/12);
      ctx.drawImage(dot,q.x,q.y,q.r,q.r);
    }
    ctx.globalAlpha = 1;
  }
  function brushSnow(piles, m, now) {
    if (roll && (now - roll.at > 5000 || !piles.includes(roll.p))) roll = null;
    if (SM.drag || now - m.mt > 100 || m.mt === m.brushed) return;
    m.brushed = m.mt;
    for (const p of piles) {
      if (m.x < p.r.x || m.x > p.r.x + p.r.w || Math.abs(m.y - surf(p, m.x)) > 19) continue;
      const k = binOf(p, m.x);
      if (!roll || roll.p !== p || Math.abs(roll.x - m.x) > 90)
        roll = { p, x: m.x, mass: 0, angle: 0, at: now, vx:0 };
      const prev = binOf(p, roll.x);
      for (let j = Math.max(0, Math.min(k, prev)-2); j <= Math.min(p.nb-1, Math.max(k, prev)+2); j++) {
        if (p.h[j] > .25 && spray.length < 150) {
          spray.push({x:p.r.x+(j+.5)*p.r.w/p.nb, y:p.r.y-p.h[j], vx:rnd(-3,3)+clamp(m.vx*.12,-7,7), vy:rnd(-8,-3), age:0,r:rnd(2,5)});
        }
        roll.mass = Math.min(324, roll.mass + p.h[j] * .72);
        p.h[j] = 0;
      }
      roll.angle += (m.x - roll.x) / Math.max(4, Math.sqrt(roll.mass));
      const elapsed = Math.max(12,now-roll.at);
      roll.vx = clamp((m.x-roll.x)*33/elapsed,-9,9);
      roll.x = m.x; roll.at = now;
      p.dirty = true; p.brushed = now;
      break;
    }
  }
  function drawRoll(now, dt) {
    if (!roll || !roll.mass) return;
    const r = Math.sqrt(roll.mass);
    ctx.save();
    if (now-roll.at>35 && Math.abs(roll.vx)>.02) {
      const edge=roll.p.r, next=roll.x+roll.vx*dt;
      roll.x=clamp(next,edge.x+r,edge.x+edge.w-r);
      roll.angle+=roll.vx*dt/r;
      roll.vx=next===roll.x ? roll.vx*Math.pow(.86,dt) : -roll.vx*.22;
    }
    ctx.globalAlpha = clamp((5000 - now + roll.at) / 750, 0, 1);
    ctx.translate(roll.x, surf(roll.p, roll.x) - r);
    const g = ctx.createRadialGradient(-r*.35,-r*.45,0,0,0,r);
    g.addColorStop(0,'white'); g.addColorStop(.72,'#eef7ff'); g.addColorStop(1,'#a1bddb');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0,0,r,0,Math.PI*2); ctx.fill();
    ctx.rotate(roll.angle); ctx.fillStyle = '#acc9de';
    ctx.beginPath(); ctx.arc(r*.56,0,r*.11,0,Math.PI*2); ctx.fill(); ctx.restore();
  }
  function drawSnow(dt) {
    if (!dot) { dot = document.createElement('canvas'); dot.width = dot.height = 12; const x = dot.getContext('2d'); x.fillStyle = '#fff'; x.arc(6, 6, 5.8, 0, 6.283); x.fill(); }
    const target = Math.round(amt('snow', 45) * W * H / 9000);
    while (st.snow.length < target) st.snow.push(flake(st.snow.length > 0));
    if (st.snow.length > target) st.snow.length = target;
    const settle = cfg.snowSettle !== false;
    const rects = settle ? getRects() : [];
    const piles = rects.map(pileFor);
    const now = performance.now(), m = SM.mouse;
    const gust = now-m.mt < 100 && m.mt !== m.lastImpulse && m.px != null;
    const dx = m.x-m.px, dy = m.y-m.py;
    const length2 = dx*dx + dy*dy;
    const fade = Math.pow(.92, dt);
    m.lastImpulse = m.mt; m.px = m.x; m.py = m.y;
    if (settle) brushSnow(piles, m, now); else roll = null;
    ctx.fillStyle = '#fff';
    for (const f of st.snow) {
      const py = f.y;
      f.y += f.s * 1.7 * dt; f.w += 0.025 * dt; f.x += Math.sin(f.w) * 0.5 * dt;
      // Transfer motion once per swept segment, then integrate independent velocity.
      if (gust && length2 > 0 && length2 < 250000) {
        const a = clamp(((f.x-m.x)*dx + (f.y-m.y)*dy)/length2, -1, 0);
        const rx = f.x-m.x-a*dx, ry = f.y-m.y-a*dy;
        const weight = Math.max(0, 1-(rx*rx+ry*ry)/8100);
        const impulse = .16 * weight * weight / Math.max(dt,.5);
        f.vx = clamp(f.vx + (dx-f.vx*dt)*impulse, -16,16);
        f.vy = clamp(f.vy + (dy-f.vy*dt)*impulse, -16,16);
      }
      f.x += f.vx*dt; f.y += f.vy*dt;
      f.vx *= fade; f.vy *= fade;
      if (f.x < -5) f.x += W + 10;
      if (f.x > W + 5) f.x -= W + 10;
      if (settle && f.r > 1.2) {
        for (const p of piles) {
          const r = p.r;
          if (f.x <= r.x + r.rad * 0.12 || f.x >= r.x + r.w - r.rad * 0.12) continue;
          const sy = surf(p, f.x);
          if (py <= sy + 1 && f.y > sy) {
            if (deposit(p, f.x, f.r)) { Object.assign(f, flake(true)); break; }
          }
        }
      }
      if (f.y > H + 5) Object.assign(f, flake(true));
      ctx.globalAlpha = f.o;
      ctx.drawImage(dot, f.x - f.r, f.y - f.r, f.r * 2, f.r * 2);
    }
    ctx.globalAlpha = 1;
    if (settle) { drawPiles(dt); drawRoll(now,dt); sprayFrame(dt); } else spray.length = 0;
    if (settle && cfg.snowman !== false) drawSnowman(dt, performance.now());
    else if (SM.s) { SM.s = null; SM.parts = []; SM.rect = null; SM.onHit && SM.onHit(); }
  }

  /* ---------- Снежок: пушистый снежный комочек с ручками и ножками ходит по виджетам и счищает лопатой сугробы ----------
     Он стоит прямо на снегу, черпает лопатой, кидает снег через плечо (снежки летят по дуге и
     падают на виджеты ниже), перепрыгивает на самый заснеженный виджет. Его можно взять мышкой и
     бросить; если тыкнуть — подпрыгнет. Когда снега нет — отдыхает, машет курсору, засыпает. */
  const G = 0.34;                       // гравитация, px/кадр²
  const SC = 1.2;                       // размер Снежка
  const SM = { s: null, parts: [], mouse: { x: -1e4, y: -1e4, t: -1e9, mt: -1e9, vx: 0, vy: 0 }, drag: null, onHit: null, hitSig: '', hitAt: 0, taps: [] };
  // где курсор: приходит и от окна (когда мышь над виджетами), и от Windows (когда окно пропускает клики)
  function cursorAt(x, y) {
    const now = performance.now(), m = SM.mouse, dtm = Math.max(8, now - m.t);
    const moved = Math.abs(x - m.x) + Math.abs(y - m.y) > 0.5;
    m.vx = (x - m.x) / dtm * 33; m.vy = (y - m.y) / dtm * 33;
    if (moved) { m.mt = now; m.dist = (m.dist || 0) + Math.hypot(x - m.x, y - m.y); }
    (m.hist || (m.hist = [])).push([now, x, y]);
    while (m.hist.length && now - m.hist[0][0] > 320) m.hist.shift();
    m.x = x; m.y = y; m.t = now;
    if (SM.drag) { SM.drag.x = x; SM.drag.y = y; }
  }
  const say = (s, text, frames = 70) => { s.say = text; s.sayT = frames; };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const ease = (u) => (u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2);
  const lerp = (a, b, u) => a + (b - a) * u;
  const binOf = (p, x) => clamp(Math.floor((x - p.r.x) / p.r.w * p.nb), 0, p.nb - 1);
  const surf = (p, x) => { const lx = clamp(x - p.r.x, 0, p.r.w); return p.r.y + ground(p.r, lx) - p.h[binOf(p, x)] * taper(slopeAt(p.r, lx)); };
  const walk = (p) => { const m = p.r.rad * 0.35 + 16; return [p.r.x + m, p.r.x + p.r.w - m]; };
  function snowiest(p) {
    const [a, b] = walk(p); let best = 0, bx = (a + b) / 2;
    for (let k = 1; k < p.nb - 1; k++) {
      const x = p.r.x + (k + 0.5) * p.r.w / p.nb;
      if (x < a - 10 || x > b + 10) continue;
      const v = (p.h[k - 1] + p.h[k] + p.h[k + 1]) / 3;
      if (v > best) { best = v; bx = x; }
    }
    return { x: bx, h: best };
  }
  const pileAt = (x, y0, y1) => {
    for (const p of st.piles.values()) {
      if (!p.r) continue;
      const [a, b] = walk(p);
      if (x < a - 6 || x > b + 6) continue;
      const sy = surf(p, x);
      if (y0 <= sy + 2 && y1 >= sy - 1) return p;
    }
    return null;
  };
  const puff = (x, y, n, spread = 2.2, up = 2.5) => {
    for (let i = 0; i < n; i++) SM.parts.push({ x: x + rnd(-6, 6), y: y - rnd(0, 3), vx: rnd(-spread, spread), vy: -rnd(0.5, up), r: rnd(0.8, 1.8), life: 1, puff: true });
  };
  function setState(s, name) { s.st = name; s.t = 0; if (name !== 'chase') s.running = false; }

  // над виджетом должно хватать места: у самого верха экрана Снежку тесно, туда он сам не ходит
  const roomy = (p) => p.r.y >= 76;
  const spots = () => { const l = [...st.piles.values()].filter((p) => p.r && p.r.w >= 120), g = l.filter(roomy); return g.length ? g : l; };
  function spawnMan() {
    const list = spots();
    if (!list.length) return null;
    list.sort((a, b) => snowiest(b).h - snowiest(a).h);
    const p = list[0], [a, b] = walk(p);
    const x = clamp(snowiest(p).x, a, b);
    // появляется сверху и падает на самый заснеженный виджет
    return { x, y: -60, vx: 0, vy: 0, dir: Math.random() < 0.5 ? 1 : -1, pid: null, ox: 0, st: 'fall', t: 0, cycles: 0, ph: 0, A: 1.25, lean: 0, sq: 0, carry: 0, look: 0, lookY: 0, blink: 0, happy: 0, wave: 0, idle: 0, z: 0, scarf: 0, tx: x, spin: 0 };
  }

  function land(s, p) {
    s.pid = p ? p.r.id : null; s.ox = p ? s.x - p.r.x : 0;
    s.y = p ? surf(p, s.x) : H - 2;
    s.vx = s.vy = 0; s.sq = 0.28; s.spin = 0;
    puff(s.x, s.y, 10, 2.6, 2.2);
    if (p) { const k = binOf(p, s.x); for (let d = -2; d <= 2; d++) if (p.h[k + d] != null) p.h[k + d] *= 0.8; }
    setState(s, p ? 'land' : 'ground');
    // первый раз после запуска (комп только включили) — здоровается
    if (p && !SM.greeted) { SM.greeted = true; setState(s, 'greet'); say(s, 'Привет!', 120); }
  }

  function startJump(s, p, tx) {
    const ty = surf(p, tx), d = Math.hypot(tx - s.x, ty - s.y);
    s.j = { x0: s.x, y0: s.y, x1: tx, pid: p.r.id, T: clamp(d / 9, 18, 50), hgt: 34 + Math.max(0, s.y - ty) * 0.62 + d * 0.06 };
    s.dir = tx >= s.x ? 1 : -1;
    setState(s, 'crouch');
  }

  /* Решает, что делать дальше на текущем виджете */
  // ближайшее к нему место, где есть что чистить (а не бегать через весь виджет)
  function workSpot(s, p) {
    const [a, b] = walk(p); let best = null, sc = -1e9;
    for (let k = 1; k < p.nb - 1; k++) {
      const x = p.r.x + (k + 0.5) * p.r.w / p.nb;
      if (x < a - 10 || x > b + 10) continue;
      const v = (p.h[k - 1] + p.h[k] + p.h[k + 1]) / 3;
      if (v < 2.4) continue;
      const score = v - Math.abs(x - s.x) * 0.025;
      if (score > sc) { sc = score; best = { x, h: v }; }
    }
    return best || { x: s.x, h: 0 };
  }
  function think(s, p) {
    // закинули на верхний виджет — сразу уходит туда, где просторно
    if (!roomy(p)) {
      const to = spots().filter((q) => q !== p && roomy(q)).sort((q, w) => Math.hypot(q.r.x - p.r.x, q.r.y - p.r.y) - Math.hypot(w.r.x - p.r.x, w.r.y - p.r.y))[0];
      if (to) { const [qa, qb] = walk(to); startJump(s, to, clamp(s.x, qa, qb)); return; }
    }
    const sn = workSpot(s, p), [a, b] = walk(p);
    // на другом виджете намного больше снега — сначала туда
    if (++s.cycles > 3) {
      s.cycles = 0;
      const here = snowiest(p).h;
      for (const q of spots()) { if (q !== p) { const v = snowiest(q); if (v.h > here + 5) { const [qa, qb] = walk(q); startJump(s, q, clamp(v.x, qa, qb)); return; } } }
    }
    if (sn.h > 2.4) {
      // кидаем снег к ближнему краю: стоим так, чтобы край был за спиной
      const throwRight = (b - sn.x) < (sn.x - a);
      let dir = throwRight ? -1 : 1;
      let sx = sn.x - dir * 30 * SC;
      if (sx < a || sx > b) { dir = -dir; sx = sn.x - dir * 30 * SC; }
      s.tx = clamp(sx, a, b); s.wantDir = dir; s.idle = 0;
      setState(s, Math.abs(s.tx - s.x) > 3 ? 'walk' : 'turn');
      return;
    }
    // здесь чисто — ищем виджет, где снега больше всего (ближе — лучше)
    let best = null, score = 0;
    for (const q of spots()) {
      if (q === p) continue;
      const v = snowiest(q);
      if (v.h < 4.5) continue;
      const sc = v.h / (1 + Math.hypot(q.r.x - p.r.x, q.r.y - p.r.y) / 900);
      if (sc > score) { score = sc; best = { q, x: v.x }; }
    }
    if (best) { const [qa, qb] = walk(best.q); startJump(s, best.q, clamp(best.x, qa, qb)); return; }
    setState(s, 'idle');
  }

  function scoop(s, p) {
    const tip = s.x + s.dir * 30 * SC, k = binOf(p, tip);
    let got = 0;
    for (let d = -4; d <= 4; d++) {
      const j = k + d; if (j < 0 || j >= p.nb) continue;
      const take = Math.min(p.h[j], 7 * Math.exp(-d * d / 6));
      p.h[j] -= take; got += take;
    }
    p.dirty = true;
    s.carry = Math.min(1, got / 30);
    if (got > 0.5) puff(tip, surf(p, tip), 3, 1.2, 1.2);
  }

  function fling(s, p) {
    if (s.carry < 0.03) return;
    const back = -s.dir;
    const hx = s.x + back * 12 * SC, hy = s.y - 30 * SC;
    const [a, b] = walk(p);
    const edge = back > 0 ? p.r.x + p.r.w : p.r.x;
    const dist = Math.abs(edge - hx) + 30;
    const n = Math.round(6 + s.carry * 16);
    for (let i = 0; i < n; i++) {
      const vx = back * clamp(dist / 22, 2.8, 13) * rnd(0.85, 1.25);
      SM.parts.push({ x: hx + rnd(-3, 3), y: hy + rnd(-3, 3), vx, vy: -rnd(3.6, 6.2), r: rnd(1.1, 2.7) * (0.6 + s.carry * 0.6), life: 1, from: p.r.id, age: 0 });
    }
    s.carry = 0;
  }

  function scare(s) {
    s.petT = 0; s.grabT = 0; s.grabCool = 90; s.carry = 0; s.z = 0; s.idle = 0; s.hop = 0; s.scLand = 0; s.sneak = 0; s.scareCool = performance.now() + 5000;
    if (Math.abs(SM.mouse.x - s.x) > 2) s.after = SM.mouse.x > s.x ? 1 : -1; // отпрыгнет и обернётся
    setState(s, 'scare'); say(s, 'Ай!', 45); puff(s.x, s.y, 4);
  }
  function updateMan(dt, t) {
    let s = SM.s;
    if (!s) { if (!SM.greeted || Math.random() < 0.02 * dt) s = SM.s = spawnMan(); if (!s) return; }
    const p = s.pid ? st.piles.get(s.pid) : null;
    if (s.pid && (!p || !p.r) && !['fall', 'drag', 'air', 'jump', 'crouch', 'hang'].includes(s.st)) { s.pid = null; s.vy = 0; s.vx = 0; setState(s, 'fall'); }
    if (p && p.r && !['fall', 'drag', 'air', 'crouch', 'jump'].includes(s.st)) {
      // виджет могли подвинуть — едем вместе с ним
      s.x = p.r.x + s.ox; const [a, b] = walk(p); s.x = clamp(s.x, a, b); s.ox = s.x - p.r.x;
      s.y = lerp(s.y, surf(p, s.x), 0.5);
    }
    s.t += dt; s.scarf += dt * (0.12 + Math.abs(s.vx) * 0.05);
    s.sq *= Math.pow(0.82, dt);
    // моргание
    if (s.blink > 0) s.blink -= dt; else if (Math.random() < 0.012 * dt) s.blink = 4;
    if (s.dizzy > 0) s.dizzy -= dt;
    // взгляд на курсор
    const m = SM.mouse, near = t - m.t < 1500 ? Math.hypot(m.x - s.x, m.y - (s.y - 22)) : 1e9;
    // видит только то, что перед ним (или прямо над ним); на то, что за спиной, не реагирует
    const inFront = (m.x - s.x) * s.dir > -6 * SC;
    if (near < 320 && inFront) s.seenT = t;
    const sees = t - (s.seenT ?? -1e9) < 500;
    const wantLook = sees && near < 140 ? clamp((m.x - s.x) / 60, -1, 1) * s.dir : (s.st === 'idle' ? Math.sin(t * 0.0009) * 0.8 : 0);
    s.look = lerp(s.look, wantLook, 0.15);
    s.lookY = lerp(s.lookY, sees && near < 140 ? clamp((m.y - (s.y - 24)) / 60, -1, 1) : (s.st === 'idle' && Math.sin(t * 0.0005) > 0.85 ? -1 : 0), 0.12);
    s.happy = lerp(s.happy, (sees && near < 70) || ['boop', 'flip', 'chase', 'pet', 'hang'].includes(s.st) ? 1 : 0, 0.12);

    const A0 = 1.33; // лопата в руке при ходьбе (опирается на неё)

    /* ---- реакции на мышку ---- */
    const calm = ['walk', 'turn', 'shovel', 'idle', 'land', 'chase', 'pet', 'reach'].includes(s.st);
    const moving = t - m.mt < 450;
    const bcx = s.x, bcy = s.y - 18 * SC, Rb = 15 * SC; // центр шарика
    if (calm && p && p.r) {
      const dBody = Math.hypot(m.x - bcx, m.y - bcy);
      // у верхнего края экрана места над головой мало — считаем «над ним» всё, что выше макушки
      const above = Math.abs(m.x - s.x) < 16 * SC && m.y < s.y - 50 * SC && (m.y > s.y - 50 * SC - 30 || s.y - 50 * SC < 40);
      // курсор чуть-чуть над головой и задержался — подпрыгивает и хватается
      if (s.grabCool > 0) s.grabCool -= dt;
      s.grabT = above && s.st !== 'pet' && !(s.grabCool > 0) ? (s.grabT || 0) + dt : Math.max(0, (s.grabT || 0) - dt * 2);
      // подкрались со спины: если курсор влетел быстро — пугается сразу, если медленно — можно ткнуть и напугать
      const touch = dBody < Rb + 7 && t - m.t < 400;
      if (!touch) s.sneak = sees ? 0 : 1;
      if (touch && s.sneak && t > (s.scareCool || 0)) {
        const h = (m.hist || []).filter((q) => m.mt - q[0] < 160), v = h.length > 1 ? Math.hypot(m.x - h[0][1], m.y - h[0][2]) / Math.max(16, m.mt - h[0][0]) : 0;
        if (v > 0.55) { scare(s); return; }
      }
      // водят прямо по нему — его гладят
      s.petT = dBody < Rb + 3 && moving && !s.sneak ? Math.min(14, (s.petT || 0) + dt) : Math.max(0, (s.petT || 0) - dt * (dBody < Rb + 3 ? 0.4 : 1.5));
      if (s.grabT > 10 && s.st !== 'reach') { setState(s, 'reach'); s.carry = 0; }
      else if (s.petT > 5 && s.st !== 'pet' && s.st !== 'reach') { setState(s, 'pet'); s.carry = 0; }
      else if (s.st !== 'pet' && s.st !== 'reach' && !(s.st === 'shovel' && s.t > 24 && s.t < 31)) {
        // мышка рядом с его виджетом — бежит за ней по сугробу
        const r = p.r, [a, b] = walk(p);
        const zone = moving && sees && m.x > r.x - 30 && m.x < r.x + r.w + 30 && m.y > r.y - 130 && m.y < r.y + 70 && dBody > Rb + 6;
        if (zone && Math.abs(clamp(m.x, a, b) - s.x) > 26) { if (s.st !== 'chase') { setState(s, 'chase'); s.carry = 0; s.scooped = s.flung = false; } }
      }
    }

    switch (s.st) {
      case 'fall': case 'air': {
        const py = s.y;
        s.vy += G * dt; s.x += s.vx * dt; s.y += s.vy * dt; s.vx *= Math.pow(0.99, dt);
        s.spin = lerp(s.spin, clamp(s.vx * 0.05, -0.5, 0.5), 0.1);
        s.A = lerp(s.A, -1.2, 0.1);
        if (s.x < 12) { s.x = 12; s.vx = Math.abs(s.vx) * 0.5; }
        if (s.x > W - 12) { s.x = W - 12; s.vx = -Math.abs(s.vx) * 0.5; }
        if (s.vy > 0) { const q = pileAt(s.x, py, s.y); if (q) { land(s, q); break; } }
        if (s.y > H - 2) { s.y = H - 2; land(s, null); }
        break;
      }
      case 'drag': {
        const d = SM.drag;
        const tx = d.x - d.dx, ty = d.y - d.dy;
        const nvx = (tx - s.x), nvy = (ty - s.y);
        s.vx = lerp(s.vx, nvx / Math.max(1, dt), 0.5); s.vy = lerp(s.vy, nvy / Math.max(1, dt), 0.5);
        s.x = tx; s.y = ty;
        // болтается за «шиворот»
        s.spin = lerp(s.spin, clamp(-s.vx * 0.06, -0.7, 0.7), 0.2);
        s.A = lerp(s.A, -1.8 + Math.sin(t * 0.02) * 0.4, 0.2);
        break;
      }
      case 'land':
        s.A = lerp(s.A, A0, 0.15);
        // первый раз после запуска (комп только включили) — машет и здоровается
        if (s.t > 10) think(s, p);
        break;
      case 'greet':
        s.A = lerp(s.A, A0, 0.15); s.happy = 1; s.wave = Math.max(s.wave, 2); s.dir = s.dir || 1;
        if (s.t > 160) { s.wave = 0; think(s, p); }
        break;
      case 'scare': {
        // резко подвели курсор и ткнули — пугается и подпрыгивает
        const u = Math.min(1, s.t / 20);
        s.A = lerp(s.A, 1.75, 0.25);
        s.lean = Math.sin(s.t * 1.4) * 0.05;
        if (u < 1) s.hop = Math.sin(u * Math.PI) * 22;
        else {
          if (!s.scLand) { s.scLand = 1; s.hop = 0; if (s.after) { s.dir = s.after; s.after = 0; s.seenT = t; } s.sq = 0.24; puff(s.x, s.y, 6); }
          if (s.t > 62) { s.scLand = 0; s.lean = 0; if (p) think(s, p); else setState(s, 'ground'); }
        }
        break;
      }
      case 'ground': {
        s.A = lerp(s.A, A0, 0.15);
        s.y = H - 2;
        if (s.t > 40) {
          // с земли запрыгивает на ближайший виджет
          let best = null, bd = 1e9;
          for (const q of spots()) { const [a, b] = walk(q); const x = clamp(s.x, a, b); const dd = Math.hypot(x - s.x, surf(q, x) - s.y); if (dd < bd) { bd = dd; best = { q, x }; } }
          if (best) startJump(s, best.q, best.x); else s.t = 0;
        }
        break;
      }
      case 'walk': {
        const dx = s.tx - s.x, sp = 1.05 * dt;
        s.dir = dx >= 0 ? 1 : -1;
        s.x += clamp(dx, -sp, sp); s.ox = s.x - p.r.x;
        s.ph += dt * 0.42;
        s.A = lerp(s.A, A0 + Math.sin(s.ph) * 0.06, 0.2);
        s.lean = lerp(s.lean, 0.07, 0.2);
        // утаптывает снег и иногда пинает снежинки
        const k = binOf(p, s.x); p.h[k] *= Math.pow(0.996, dt);
        if (Math.random() < 0.08 * dt && p.h[k] > 2) puff(s.x - s.dir * 6, s.y, 1, 1, 1.2);
        if (Math.abs(dx) <= sp) setState(s, 'turn');
        break;
      }
      case 'turn':
        s.lean = lerp(s.lean, 0, 0.2); s.A = lerp(s.A, A0, 0.2);
        if (s.wantDir && s.dir !== s.wantDir) { s.dir = s.wantDir; s.sq = 0.12; }
        if (s.t > 4) setState(s, 'shovel');
        break;
      case 'shovel': {
        // копнуть → поднять → бросить через плечо → вернуть лопату
        const f = s.t;
        if (f < 12) { const u = ease(f / 12); s.A = lerp(A0, 0.75, u); s.lean = lerp(0, 0.2, u); }
        else if (f < 24) { if (!s.scooped) { scoop(s, p); s.scooped = true; } const u = ease((f - 12) / 12); s.A = lerp(0.75, 0.1, u); s.lean = lerp(0.2, -0.04, u); }
        else if (f < 31) { const u = ease((f - 24) / 7); s.A = lerp(0.1, -2.3, u); s.lean = lerp(-0.04, -0.16, u); if (f >= 27 && !s.flung) { fling(s, p); s.flung = true; s.sq = 0.1; } }
        else if (f < 46) { const u = ease((f - 31) / 15); s.A = lerp(-2.3, A0, u); s.lean = lerp(-0.16, 0, u); }
        else { s.scooped = s.flung = false; if (s.t > 46 + rnd(2, 12)) think(s, p); }
        break;
      }
      case 'crouch':
        s.sq = Math.max(s.sq, 0.22 * Math.min(1, s.t / 5));
        s.A = lerp(s.A, -0.6, 0.2);
        if (s.t > 6) { setState(s, 'jump'); s.sq = -0.18; puff(s.x, s.y, 5, 1.6, 1.5); }
        break;
      case 'jump': {
        const j = s.j, q = st.piles.get(j.pid);
        if (!q || !q.r) { s.vx = (j.x1 - j.x0) / j.T; s.vy = -2; setState(s, 'air'); break; }
        const u = Math.min(1, s.t / j.T), ty = surf(q, j.x1);
        s.x = lerp(j.x0, j.x1, u);
        s.y = lerp(j.y0, ty, u) - 4 * j.hgt * u * (1 - u);
        s.spin = Math.sin(u * Math.PI) * 0.18 * s.dir * (j.T > 34 ? 1.6 : 1);
        s.A = lerp(s.A, -1.1, 0.15);
        if (u >= 1) land(s, q);
        break;
      }
      case 'chase': {
        // бежит за курсором вдоль виджета, радостный
        const [a, b] = walk(p);
        const tx = clamp(m.x, a, b), dx = tx - s.x, sp = 2.9 * dt;
        if (Math.abs(dx) > 4) { s.dir = dx > 0 ? 1 : -1; s.x += clamp(dx, -sp, sp); s.ph += dt * 0.8; s.lean = lerp(s.lean, 0.16, 0.2); s.running = true; if (Math.random() < 0.25 * dt) puff(s.x - s.dir * 8, s.y, 1, 1.2, 1.2); }
        else { s.running = false; s.lean = lerp(s.lean, 0, 0.2); s.dir = m.x >= s.x ? 1 : -1; }
        s.ox = s.x - p.r.x; s.A = lerp(s.A, A0, 0.2);
        if (t - m.mt > 1100) { s.running = false; think(s, p); }
        break;
      }
      case 'pet': {
        // гладят: жмурится, покачивается, летят сердечки
        s.lean = Math.sin(t * 0.008) * 0.12; s.happy = 1; s.sq = Math.max(s.sq, 0.06 + Math.sin(t * 0.012) * 0.03);
        if ((s.heartT = (s.heartT || 0) - dt) <= 0) { s.heartT = rnd(5, 10); SM.parts.push({ heart: true, x: s.x + rnd(-10, 10), y: s.y - 30 * SC, vx: rnd(-0.5, 0.5), vy: -rnd(0.7, 1.2), r: rnd(3, 5), life: 1 }); }
        if (s.petT <= 0.5 && s.t > 15) { s.lean = 0; think(s, p); }
        break;
      }
      case 'reach': {
        // смотрит вверх, приседает — и прыг к курсору
        s.lookY = -1; s.sq = Math.max(s.sq, 0.2 * Math.min(1, s.t / 6));
        if (s.t > 7) {
          s.pid = null; s.vx = (m.x - s.x) * 0.2; s.vy = -7; s.hangT = 0;
          setState(s, 'hang'); say(s, 'Поймал!', 50);
        }
        break;
      }
      case 'hang': {
        // висит на курсоре, как на верёвочке: качается, болтает ножками
        const L = 46 * SC, px = s.x, py = s.y;
        s.vy += G * 0.9 * dt;
        s.x += s.vx * dt; s.y += s.vy * dt;
        let dx = s.x - m.x, dy = s.y - m.y, d = Math.hypot(dx, dy) || 1;
        if (d > L) { s.x = m.x + dx / d * L; s.y = m.y + dy / d * L; }
        s.vx = (s.x - px) / Math.max(0.5, dt) * 0.985; s.vy = (s.y - py) / Math.max(0.5, dt) * 0.985;
        dx = s.x - m.x; dy = s.y - m.y;
        s.spin = lerp(s.spin, Math.atan2(-dx, Math.max(4, dy)), 0.5);
        s.lean = 0; s.happy = 1; s.hangT += dt;
        if (s.hangT > 1350) { say(s, 'Устал держаться…', 60); s.pid = null; s.grabCool = 300; s.grabT = 0; setState(s, 'fall'); }
        break;
      }
      case 'flip': {
        // прыжок с сальто
        const u = Math.min(1, s.t / 26);
        s.hop = Math.sin(u * Math.PI) * 30;
        s.spin = -s.dir * 6.283 * ease(clamp((u - 0.1) / 0.8, 0, 1));
        s.happy = 1;
        if (u >= 1) { s.hop = 0; s.spin = 0; s.sq = 0.25; puff(s.x, s.y, 8); s.dizzy = 40; if (p) setState(s, 'land'); else setState(s, 'ground'); }
        break;
      }
      case 'tired': {
        // натыкали — устал и отказывается прыгать
        s.sq = Math.max(s.sq, 0.16); s.lean = Math.sin(s.t * 0.25) * (s.shake > 0 ? 0.12 : 0);
        if (s.shake > 0) s.shake -= dt;
        if (s.t > 130) { SM.taps = []; if (p) think(s, p); else setState(s, 'ground'); }
        break;
      }
      case 'boop':
        setState(s, 'flip');
        break;
      case 'idle': default: {
        s.A = lerp(s.A, A0 + 0.12, 0.08); s.lean = lerp(s.lean, 0, 0.1);
        s.idle += dt;
        if (s.idle > 900) s.z += dt; else s.z = 0;
        if (sees && near < 120) s.idle = 0;
        if (s.t > 50 && p) { const sn = snowiest(p); if (sn.h > 3.2 || Math.random() < 0.01 * dt) { s.z = 0; think(s, p); } }
        break;
      }
    }
    if (s.wave > 0) s.wave -= dt;
    if (s.sayT > 0) s.sayT -= dt;
    if (!['boop', 'flip', 'scare'].includes(s.st)) s.hop = 0;

    if (s.hop) s.hop = Math.min(s.hop, Math.max(4, s.y - 62)); // не бьётся головой о край экрана

    // летящий снег
    for (const q of SM.parts) {
      const py = q.y;
      q.vy += (q.heart ? 0 : q.puff ? 0.12 : G) * dt; q.x += q.vx * dt; q.y += q.vy * dt; q.vx *= Math.pow(q.puff ? 0.94 : 0.995, dt);
      q.age = (q.age || 0) + dt;
      if (q.heart) { q.vy = -0.9; q.vx *= 0.98; q.x += Math.sin(q.age * 0.15) * 0.3; q.life -= 0.022 * dt; continue; }
      if (q.puff) { q.life -= 0.045 * dt; continue; }
      if (q.vy > 0 && q.age > 6) {
        for (const pp of st.piles.values()) {
          const r = pp.r; if (!r) continue;
          if (q.x > r.x && q.x < r.x + r.w && py <= r.y + 2 && q.y >= r.y - 1) { if (deposit(pp, q.x, q.r * 0.7)) { q.life = 0; puff(q.x, r.y, 1, 0.8, 0.8); } break; }
        }
      }
      if (q.y > H + 10) q.life = 0;
    }
    SM.parts = SM.parts.filter((q) => q.life > 0);
    if (SM.parts.length > 400) SM.parts.splice(0, SM.parts.length - 400);
    reportMan(s);
  }

  /* Где снеговик — чтобы окно ловило клики по нему (а не пропускало их на рабочий стол) */
  function reportMan(s) {
    const full = SM.drag || s.st === 'hang';
    const r = full ? { x: 0, y: 0, w: W, h: H } : { x: Math.round(s.x - 22 * SC), y: Math.round(s.y - 52 * SC - (s.hop || 0)), w: Math.round(44 * SC), h: Math.round(56 * SC) };
    const sig = full ? 'drag' : `${Math.round(r.x / 12)},${Math.round(r.y / 12)}`;
    const now = performance.now();
    if (sig !== SM.hitSig && (full || now - SM.hitAt > 140)) { SM.hitSig = sig; SM.hitAt = now; SM.rect = r; SM.onHit && SM.onHit(); }
  }

  /* ---------- Рисуем Снежка ---------- */
  function ball(x, y, r) {
    const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.15, x, y, r);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.7, '#eef3ff'); g.addColorStop(1, '#c9d6f2');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.fill();
  }
  function stick(x0, y0, x1, y1, w = 1.6) {
    ctx.strokeStyle = '#6b4a2f'; ctx.lineWidth = w; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
    // веточка-пальчик
    const ax = x1 - x0, ay = y1 - y0, l = Math.hypot(ax, ay) || 1;
    ctx.lineWidth = w * 0.7;
    ctx.beginPath(); ctx.moveTo(x0 + ax * 0.7, y0 + ay * 0.7); ctx.lineTo(x0 + ax * 0.7 + (-ay / l) * 3.5 + ax / l * 2, y0 + ay * 0.7 + (ax / l) * 3.5 + ay / l * 2); ctx.stroke();
  }
  /* ---- модель Снежка: слои из рисунка пользователя (snowball-art.js) — тело, шапка, лопата, лапки, ножки.
     Лицо рисуется кодом, под каждую эмоцию. ---- */
  const BODY_R = 13.5;
  const ART = {};
  if (typeof window !== 'undefined' && window.SNOWART) for (const k in window.SNOWART) { const im = new Image(); im.src = window.SNOWART[k]; ART[k] = im; }
  // размеры слоёв в пикселях исходника; k — сколько единиц модели в одном пикселе исходника
  const AM = {
    body: { w: 615, h: 605, ax: 307.5, ay: 302.5, k: 28.4 / 603 },
    hat: { w: 596, h: 517, ax: 298, ay: 503, k: 30 / 584 },
    shovel: { w: 316, h: 480, ax: 210, ay: 124, k: 0.058, th: Math.atan2(300, -94), bx: 134, by: 367 },
    paw_l: { w: 176, h: 202, ax: 88, ay: 101, k: 8.6 / 190 },
    paw_r: { w: 186, h: 201, ax: 93, ay: 100.5, k: 8.6 / 190 },
    foot_l: { w: 194, h: 137, ax: 97, ay: 68.5, k: 11.4 / 182 },
    foot_r: { w: 201, h: 138, ax: 100.5, ay: 69, k: 11.4 / 182 },
  };
  const artReady = () => ART.body && ART.body.complete && ART.body.naturalWidth > 0;
  function spr(n, x, y, rot = 0, sx = 1, sy = 1) {
    const im = ART[n], m = AM[n]; if (!im || !im.complete) return;
    ctx.save(); ctx.translate(x, y); if (rot) ctx.rotate(rot); ctx.scale(m.k * sx, m.k * sy);
    ctx.drawImage(im, -m.ax, -m.ay, m.w, m.h);
    ctx.restore();
  }
  // где лапка держит лопату у ручки — при разном наклоне лопаты (относительно центра шарика)
  const GRIP = [[1.33, 16, -2], [0.75, 14, 0], [0.1, 12.5, -3], [-2.3, 6, -10]];
  function gripAt(A) {
    if (A >= GRIP[0][0]) return [GRIP[0][1], GRIP[0][2]];
    for (let k = 1; k < GRIP.length; k++) {
      const [a1, x1, y1] = GRIP[k - 1], [a2, x2, y2] = GRIP[k];
      if (A >= a2) { const u = (a1 - A) / (a1 - a2); return [lerp(x1, x2, u), lerp(y1, y2, u)]; }
    }
    return [GRIP[GRIP.length - 1][1], GRIP[GRIP.length - 1][2]];
  }
  // лапка: «яичко» из рисунка; front — ближняя (правая)
  function paw(x, y, front = true, rot = 0, sc = 1) { spr(front ? 'paw_r' : 'paw_l', x, y, rot, sc, sc); }
  function foot(x, y, right) { spr(right ? 'foot_r' : 'foot_l', x, y); }
  /* лопата из рисунка: поворачиваем так, чтобы черенок смотрел по углу A, а место хвата было у лапки */
  function drawShovel(top, A, carry) {
    const m = AM.shovel, rot = A - m.th;
    spr('shovel', top[0], top[1], rot);
    if (carry > 0.02) {
      const dx = (m.bx - m.ax) * m.k, dy = (m.by - m.ay) * m.k, c = Math.cos(rot), sn = Math.sin(rot);
      ball(top[0] + dx * c - dy * sn, top[1] + dx * sn + dy * c, 2.8 + carry * 3.4);
    }
  }
  function drawHat(R, by, t, s, air) {
    const walking = s.running || s.st === 'walk';
    const bob = walking ? Math.sin(s.ph * 2) * 0.025 : 0;
    const tilt = -0.07 + (air ? Math.sin(t * 0.02) * 0.07 : 0) + (walking ? Math.sin(s.ph) * 0.03 : 0);
    spr('hat', -0.3 + s.look * 0.7, by - 0.9, tilt, 1 - bob * 0.5, 1 + bob);
  }
  /* ---------- лицо: под каждую эмоцию ---------- */
  const INK = '#1d1c26';
  function eyeOpen(x, y, er, eh, look) {
    ctx.fillStyle = INK; ctx.beginPath(); ctx.ellipse(x, y, er, eh, 0, 0, 6.283); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.ellipse(x + er * 0.28 + look * 0.25, y - eh * 0.38, er * 0.42, er * 0.4, 0, 0, 6.283); ctx.fill();
    ctx.globalAlpha = 0.55; ctx.beginPath(); ctx.arc(x - er * 0.35, y + eh * 0.45, er * 0.17, 0, 6.283); ctx.fill(); ctx.globalAlpha = 1;
  }
  function blush(x, y, a) {
    ctx.fillStyle = `rgba(255,140,165,${a})`;
    ctx.beginPath(); ctx.ellipse(x, y, 2.7, 1.65, 0, 0, 6.283); ctx.fill();
    ctx.strokeStyle = `rgba(255,255,255,${a * 0.9})`; ctx.lineWidth = 0.38; ctx.lineCap = 'round';
    ctx.beginPath();
    for (let k = -1; k <= 1; k++) { ctx.moveTo(x + k * 1.05 - 0.4, y + 0.55); ctx.lineTo(x + k * 1.05 + 0.4, y - 0.55); }
    ctx.stroke();
  }
  // рот как на рисунке: ровный верх, круглый низ, язычок
  function mouthOpen(x, y, w, h) {
    ctx.fillStyle = '#e8536b';
    ctx.beginPath(); ctx.moveTo(x - w, y); ctx.quadraticCurveTo(x, y - 0.35, x + w, y);
    ctx.bezierCurveTo(x + w * 0.85, y + h, x - w * 0.85, y + h, x - w, y); ctx.closePath(); ctx.fill();
    ctx.save(); ctx.clip();
    ctx.fillStyle = '#ff8fa0'; ctx.beginPath(); ctx.ellipse(x, y + h * 0.95, w * 0.62, h * 0.45, 0, 0, 6.283); ctx.fill();
    ctx.restore();
  }
  function arcEye(x, y, r, up) { // ^ ^ (up) или ‿ (закрыты)
    ctx.beginPath(); up ? ctx.arc(x, y + r * 0.55, r, Math.PI * 1.15, Math.PI * 1.85) : ctx.arc(x, y - r * 0.6, r, 0.3, Math.PI - 0.3); ctx.stroke();
  }
  function spiral(x, y, r, ph) {
    ctx.beginPath();
    for (let k = 0; k <= 26; k++) { const a = ph + k * 0.42, rr = r * k / 26; k ? ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr) : ctx.moveTo(x, y); }
    ctx.stroke();
  }
  function emotionOf(s) {
    if (s.st === 'scare') return 'scared';
    if (s.st === 'tired') return 'tired';
    if (s.z > 0) return 'sleep';
    if (s.dizzy > 0) return 'dizzy';
    if (s.st === 'greet' || s.st === 'hang') return 'joy';
    if (s.st === 'drag' || s.st === 'fall' || s.st === 'air' || s.st === 'flip' || s.st === 'jump') return 'wow';
    if (s.st === 'pet') return 'love';
    if (s.st === 'shovel' && s.t > 2 && s.t < 31) return 'focus';
    if (s.happy > 0.5) return 'happy';
    return 'normal';
  }
  // рот «говорит», пока висит облачко с фразой
  const talk = (s, t) => (s.sayT > 0 ? 0.5 + 0.5 * Math.abs(Math.sin(t * 0.022)) : 1);
  function drawFace(s, t, by, em) {
    const fx = 1.6 + s.look * 1.6, fy = by + 4.6 + s.lookY * 1;
    const ex = 4.3, ey = fy - 2, tk = talk(s, t);
    ctx.strokeStyle = INK; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = 1.25;
    let bl = 0.6;
    switch (em) {
      case 'tired': {
        const droop = Math.sin(t * 0.0035) * 0.35; // веки тяжелеют в такт дыханию
        ctx.beginPath(); ctx.moveTo(fx - ex - 2.2, ey - 0.6 + droop); ctx.lineTo(fx - ex + 2, ey + 0.1 + droop); ctx.moveTo(fx + ex + 2.2, ey - 0.6 + droop); ctx.lineTo(fx + ex - 2, ey + 0.1 + droop); ctx.stroke();
        ctx.fillStyle = INK; ctx.beginPath(); ctx.arc(fx - ex, ey + 0.2 + droop, 1.5, 0, Math.PI); ctx.arc(fx + ex, ey + 0.2 + droop, 1.5, 0, Math.PI); ctx.fill();
        ctx.lineWidth = 0.95; const w = Math.sin(t * 0.006) * 0.4;
        ctx.beginPath(); ctx.moveTo(fx - 2, fy + 2.6); ctx.quadraticCurveTo(fx - 1, fy + 1.8 + w, fx, fy + 2.6); ctx.quadraticCurveTo(fx + 1, fy + 3.4 - w, fx + 2, fy + 2.6); ctx.stroke();
        // капелька пота стекает и появляется снова
        const k = (t * 0.0007) % 1, dy = k * 5, da = k < 0.8 ? Math.min(1, k * 6) : (1 - k) * 5;
        ctx.globalAlpha *= da; ctx.fillStyle = 'rgba(120,190,255,0.9)';
        ctx.beginPath(); ctx.moveTo(fx + 10.5, by - 3 + dy); ctx.quadraticCurveTo(fx + 12.6, by + 1 + dy, fx + 10.5, by + 1.9 + dy); ctx.quadraticCurveTo(fx + 8.4, by + 1 + dy, fx + 10.5, by - 3 + dy); ctx.fill();
        ctx.globalAlpha /= Math.max(da, 1e-3);
        bl = 0.4; break;
      }
      case 'sleep':
        arcEye(fx - ex, ey, 1.9, false); arcEye(fx + ex, ey, 1.9, false);
        ctx.fillStyle = '#e8536b'; ctx.beginPath(); ctx.ellipse(fx, fy + 2.4, 0.9, 0.75 + Math.sin(t * 0.004) * 0.3, 0, 0, 6.283); ctx.fill();
        bl = 0.45 + Math.sin(t * 0.004) * 0.08; break;
      case 'dizzy':
        ctx.lineWidth = 0.85; spiral(fx - ex, ey, 2.5, t * 0.014); spiral(fx + ex, ey, 2.5, t * 0.014 + 1);
        ctx.lineWidth = 0.95; ctx.beginPath(); ctx.moveTo(fx - 2.2, fy + 2.4);
        for (let k = 1; k <= 4; k++) ctx.lineTo(fx - 2.2 + k * 1.1, fy + 2.4 + ((k + Math.floor(t * 0.01)) % 2 ? 0.8 : 0)); ctx.stroke();
        break;
      case 'scared': {
        // глаза дрожат, рот «О»
        const jx = Math.sin(t * 0.09) * 0.35, jy = Math.cos(t * 0.11) * 0.25;
        eyeOpen(fx - ex + jx, ey + jy, 2.55, 3.1, s.look); eyeOpen(fx + ex + jx, ey + jy, 2.55, 3.1, s.look);
        ctx.fillStyle = '#e8536b'; ctx.beginPath(); ctx.ellipse(fx, fy + 2.8, 1.35, 1.75 + Math.sin(t * 0.05) * 0.2, 0, 0, 6.283); ctx.fill();
        ctx.lineWidth = 0.8; ctx.beginPath(); ctx.moveTo(fx - ex - 2, ey - 4.4); ctx.lineTo(fx - ex + 1.6, ey - 5.3); ctx.moveTo(fx + ex + 2, ey - 4.4); ctx.lineTo(fx + ex - 1.6, ey - 5.3); ctx.stroke();
        ctx.fillStyle = 'rgba(120,190,255,0.9)';
        ctx.beginPath(); ctx.moveTo(fx - 10.5, by - 4); ctx.quadraticCurveTo(fx - 12.4, by - 0.5, fx - 10.5, by + 0.4); ctx.quadraticCurveTo(fx - 8.6, by - 0.5, fx - 10.5, by - 4); ctx.fill();
        bl = 0.35; break;
      }
      case 'joy': case 'wow': {
        if (em === 'joy') { ctx.lineWidth = 1.35; const b = Math.sin(t * 0.012) * 0.3; arcEye(fx - ex, ey + b, 2, true); arcEye(fx + ex, ey + b, 2, true); }
        else { eyeOpen(fx - ex, ey, 2.45, 2.9, s.look); eyeOpen(fx + ex, ey, 2.45, 2.9, s.look); }
        mouthOpen(fx, fy + 1.3, em === 'wow' ? 1.9 : 2.7, (em === 'wow' ? 3.2 : 3.6) * tk * (0.9 + 0.1 * Math.sin(t * 0.015))); bl = 0.85; break;
      }
      case 'love': {
        const sq = Math.sin(t * 0.008) * 0.3; // жмурится от удовольствия
        ctx.lineWidth = 1.35; arcEye(fx - ex, ey + 0.4 + sq, 2, false); arcEye(fx + ex, ey + 0.4 + sq, 2, false);
        mouthOpen(fx, fy + 1.5, 2.2, 2.6 * tk * (0.85 + 0.15 * Math.sin(t * 0.008))); bl = 0.9 + Math.sin(t * 0.008) * 0.1; break;
      }
      case 'focus': {
        const bb = Math.sin(t * 0.02) * 0.25;
        eyeOpen(fx - ex, ey + 0.3, 2.2, 2.4, s.look); eyeOpen(fx + ex, ey + 0.3, 2.2, 2.4, s.look);
        ctx.lineWidth = 0.85; ctx.beginPath(); ctx.moveTo(fx - ex - 2, ey - 3.6 + bb); ctx.lineTo(fx - ex + 1.8, ey - 2.9 + bb); ctx.moveTo(fx + ex + 2, ey - 3.6 + bb); ctx.lineTo(fx + ex - 1.8, ey - 2.9 + bb); ctx.stroke();
        // сосредоточенно высунул язычок — шевелит им
        const tw = Math.sin(t * 0.025) * 0.6;
        ctx.lineWidth = 0.95; ctx.beginPath(); ctx.moveTo(fx - 1.8, fy + 1.9); ctx.lineTo(fx + 1.8, fy + 1.9); ctx.stroke();
        ctx.fillStyle = '#ff8fa0'; ctx.beginPath(); ctx.ellipse(fx + 0.8 + tw, fy + 2.6, 0.95, 0.9, 0, 0, Math.PI); ctx.fill();
        break;
      }
      case 'happy':
        if (s.blink > 0) { arcEye(fx - ex, ey, 1.9, false); arcEye(fx + ex, ey, 1.9, false); }
        else { ctx.lineWidth = 1.35; arcEye(fx - ex, ey, 2, true); arcEye(fx + ex, ey, 2, true); }
        mouthOpen(fx, fy + 1.3, 2.5, 3.2 * tk); bl = 0.8; break;
      default:
        if (s.blink > 0) { arcEye(fx - ex, ey, 1.9, false); arcEye(fx + ex, ey, 1.9, false); }
        else { eyeOpen(fx - ex, ey, 2.3, 2.75, s.look); eyeOpen(fx + ex, ey, 2.3, 2.75, s.look); }
        mouthOpen(fx, fy + 1.4, 2.1, 2.6 * tk);
    }
    blush(fx - 7.6, fy + 1.9, bl); blush(fx + 7.6, fy + 1.9, bl);
  }
  // смена эмоции — плавная: старое лицо тает, новое проявляется, шарик чуть «вздрагивает»
  function faceWithFade(s, t, by) {
    const em = emotionOf(s);
    if (s.em === undefined) { s.em = em; s.emAt = -1e9; }
    if (em !== s.em) { s.emPrev = s.em; s.em = em; s.emAt = t; s.sq = Math.max(s.sq || 0, 0.07); }
    const u = clamp((t - s.emAt) / 160, 0, 1);
    const a0 = ctx.globalAlpha;
    if (u < 1 && s.emPrev) { ctx.globalAlpha = a0 * (1 - u); drawFace(s, t, by, s.emPrev); }
    ctx.globalAlpha = a0 * (u < 1 ? u : 1); drawFace(s, t, by, em);
    ctx.globalAlpha = a0;
    return em;
  }
  function drawMan(s, t) {
    if (!artReady()) return;
    const hop = s.hop || 0;
    const air = ['fall', 'air', 'drag', 'jump', 'hang'].includes(s.st);
    const hanging = s.st === 'hang';
    ctx.save();
    ctx.translate(s.x, s.y - hop);
    if (!air) {
      ctx.fillStyle = 'rgba(80,110,170,0.22)';
      ctx.beginPath(); ctx.ellipse(0, hop + 0.5, 13 * SC * (1 - hop / 60), 2.6, 0, 0, 6.283); ctx.fill();
    }
    const walking = s.st === 'walk' || (s.st === 'chase' && s.running);
    const step = walking ? Math.sin(s.ph) : 0;
    const bounce = walking ? Math.abs(Math.cos(s.ph)) * (s.running ? 3 : 1.8) : 0;
    const breathe = air ? 0 : Math.sin(t * (s.z > 0 ? 0.002 : 0.003)) * (s.st === 'idle' || s.st === 'pet' || s.z > 0 ? 0.7 : 0.4);
    ctx.scale(SC, SC);
    const emNow = s.em;
    let wob = 0;
    if (emNow === 'dizzy') wob = Math.sin(t * 0.012) * 0.09;
    else if (emNow === 'love') wob = Math.sin(t * 0.006) * 0.06;
    else if (emNow === 'joy') wob = Math.sin(t * 0.016) * 0.04;
    if (emNow === 'scared') ctx.translate(Math.sin(t * 0.13) * 0.45, 0); // дрожит
    ctx.rotate(s.spin + s.lean * s.dir + step * 0.04 + wob);
    let sq = s.sq;
    if (!air) { const room = s.y - hop - 3, need = 48 * SC; if (room < need) sq = Math.max(sq, Math.min(0.4, 1 - room / need)); }
    ctx.scale(s.dir * (1 + sq * 0.7), 1 - sq);
    const R = BODY_R, by = -R - 4.4 - bounce + breathe;

    // ножки-овалы (чуть отходят от тела, шагают по очереди)
    const kick = air ? Math.sin(t * 0.03) : 0;
    const f1 = walking ? step * 3.4 : kick * 2, f2 = walking ? -step * 3.4 : -kick * 2;
    const l1 = walking ? Math.max(0, -step) * 3 : air ? 2 + kick : 0, l2 = walking ? Math.max(0, step) * 3 : air ? 2 - kick : 0;
    foot(-6.2 + f1, -3.4 - l1 + (air ? 3 : 0), false);
    foot(6.6 + f2, -3.4 - l2 + (air ? 3 : 0), true);

    // лопата
    const A = hanging ? 2.1 : s.A;
    const [gx0, gy0] = hanging ? [-12, 0] : gripAt(A);
    const top = [gx0, by + gy0];
    const behind = hanging || Math.sin(A) < -0.35;
    if (behind) drawShovel(top, A, s.carry);
    const waving = s.wave > 0 || s.st === 'drag';
    const twoHands = s.st === 'shovel' && s.t > 3 && s.t < 44;

    // тело — снежный шарик из рисунка
    // тело «дышит»: чуть растягивается и сжимается
    const bs = 1 + Math.sin(t * 0.003) * (air ? 0 : 0.012);
    spr('body', 0, by, 0, 2 - bs, bs);
    faceWithFade(s, t, by);
    drawHat(R, by, t, s, air);
    if (waving && !hanging) {
      // машет лапкой над головой — по дуге от плеча
      const ang = -2.25 + Math.sin(t * 0.017) * 0.42, rr = R * 1.22;
      paw(-2 + Math.cos(ang) * rr, by + 1 + Math.sin(ang) * rr, false, ang + 1.9);
    }
    if (s.st === 'scare') paw(-R - 0.5, by - 5 + Math.sin(t * 0.13) * 0.5, false, -0.9); // лапки вверх от испуга

    // лапки
    if (hanging) {
      paw(-3.4, by - R - 12, false, 0.15); paw(3.4, by - R - 12, true, -0.15);
    } else {
      if (!behind) drawShovel(top, A, s.carry);
      if (!waving) {
        if (twoHands) paw(top[0] + Math.cos(A) * 6.5, top[1] + Math.sin(A) * 6.5, false, A, 0.92);
        else if (s.st !== 'scare') {
          // свободная лапка качается в такт шагам и дыханию
          const sw = walking ? -step * 1.8 : Math.sin(t * 0.003) * 0.4;
          paw(-R + 1.0 + sw, by + 6.6 - Math.abs(sw) * 0.3, false, 0.35 + sw * 0.12);
        }
      }
      paw(top[0], top[1] + 0.8, true, -0.25);
    }
    ctx.restore();

    const sleeping = s.z > 0;
    if (s.sayT > 0 && s.say) {
      ctx.font = '600 10px -apple-system, Segoe UI, sans-serif';
      const tw = ctx.measureText(s.say).width + 12, bx = clamp(s.x - tw / 2, 4, W - tw - 4);
      const byy = hanging ? s.y - 58 * SC : s.y - 54 * SC - hop;
      ctx.globalAlpha = Math.min(1, s.sayT / 10);
      ctx.fillStyle = 'rgba(255,255,255,0.95)';
      ctx.beginPath(); ctx.roundRect ? ctx.roundRect(bx, byy - 16, tw, 16, 8) : ctx.rect(bx, byy - 16, tw, 16); ctx.fill();
      ctx.beginPath(); ctx.moveTo(s.x - 3, byy); ctx.lineTo(s.x + 3, byy); ctx.lineTo(s.x, byy + 4); ctx.fill();
      ctx.fillStyle = '#3a3a48'; ctx.fillText(s.say, bx + 6, byy - 4.5);
      ctx.globalAlpha = 1;
    }
    if (sleeping) {
      ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.font = '600 9px -apple-system, Segoe UI, sans-serif';
      for (let i = 0; i < 3; i++) { const k = ((s.z / 40 + i / 3) % 1); ctx.globalAlpha = Math.sin(k * Math.PI); ctx.fillText('z', s.x + 12 * SC + k * 10 + i * 2, s.y - 46 * SC - k * 18); }
      ctx.globalAlpha = 1;
    }
  }
  function heart(x, y, r) {
    ctx.beginPath(); ctx.moveTo(x, y + r * 0.9);
    ctx.bezierCurveTo(x - r * 1.4, y - r * 0.1, x - r * 0.6, y - r * 1.2, x, y - r * 0.4);
    ctx.bezierCurveTo(x + r * 0.6, y - r * 1.2, x + r * 1.4, y - r * 0.1, x, y + r * 0.9); ctx.fill();
  }
  function drawParts() {
    for (const q of SM.parts) if (q.heart) { ctx.globalAlpha = Math.max(0, Math.min(1, q.life * 1.6)); ctx.fillStyle = '#ff5c8a'; heart(q.x, q.y, q.r * (1.1 - q.life * 0.3)); }
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#fff';
    for (const q of SM.parts) {
      if (q.heart) continue;
      ctx.globalAlpha = q.puff ? Math.max(0, q.life) * 0.9 : 0.95;
      ctx.beginPath(); ctx.arc(q.x, q.y, q.r, 0, 6.283); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  function drawSnowman(dt, t) {
    updateMan(dt, t);
    drawParts();
    if (SM.s) drawMan(SM.s, t);
  }

  /* мышь: тыкнуть — подпрыгнет, взять и бросить — полетит */
  /* тычок: сальто, а если тыкать больше трёх раз подряд — устаёт и отказывается */
  function tap(s) {
    s.pid = SM.dragPid; s.petT = 0; s.grabT = 0;
    const now = performance.now();
    if (s.st === 'tired') { s.shake = 14; say(s, 'Не-а…', 40); return; }
    SM.taps = SM.taps.filter((x) => now - x < 8000); SM.taps.push(now);
    if (SM.taps.length > 3) { setState(s, 'tired'); say(s, 'Фух… устал', 90); return; }
    setState(s, 'flip');
  }
  function initMan() {
    addEventListener('mousemove', (e) => cursorAt(e.clientX, e.clientY), { passive: true });
    addEventListener('pointerdown', (e) => {
      const s = SM.s; if (!s || !on('snow') || cfg.snowman === false || (window.GD && GD.editMode)) return;
      // висит на курсоре: клик — отпускает и падает (над виджетом — приземлится и продолжит чистить)
      if (s.st === 'hang') { e.preventDefault(); e.stopPropagation(); s.pid = null; s.grabCool = 150; s.grabT = 0; s.vx = clamp(s.vx, -10, 10); s.vy = Math.max(0, s.vy); setState(s, 'fall'); say(s, 'Пока!', 40); SM.hitSig = ''; SM.eatUp = true; return; }
      const hop = s.hop || 0;
      if (e.clientX < s.x - 18 * SC || e.clientX > s.x + 18 * SC || e.clientY < s.y - 50 * SC - hop || e.clientY > s.y + 3) return;
      e.preventDefault(); e.stopPropagation();
      // курсор резко подлетел и сразу клик — пугается
      const hs = (SM.mouse.hist || []).filter((q) => performance.now() - q[0] < 230);
      const fast = hs.length > 1 && Math.hypot(e.clientX - hs[0][1], e.clientY - hs[0][2]) > 170;
      if ((fast || s.sneak) && !['fall', 'drag', 'air', 'jump', 'flip', 'scare', 'crouch'].includes(s.st)) {
        scare(s); SM.eatUp = true; return;
      }
      SM.drag = { x: e.clientX, y: e.clientY, dx: e.clientX - s.x, dy: e.clientY - s.y, at: performance.now(), sx: e.clientX, sy: e.clientY, prev: s.st };
      SM.dragPid = s.pid;
      s.carry = 0; s.z = 0; s.idle = 0;
    }, true);
    const up = (e) => {
      if (SM.eatUp) { SM.eatUp = false; e.stopPropagation(); return; }
      const d = SM.drag, s = SM.s; if (!d || !s) return;
      SM.drag = null; SM.hitSig = '';
      const moved = Math.hypot(e.clientX - d.sx, e.clientY - d.sy);
      if (moved < 5 && performance.now() - d.at < 400) { tap(s); return; }
      // бросили: летит с той скоростью, с которой его тащили
      s.vx = clamp(s.vx, -18, 18); s.vy = clamp(s.vy, -18, 18);
      s.pid = null; setState(s, 'fall');
    };
    addEventListener('pointerup', up, true); addEventListener('pointercancel', up, true);
    addEventListener('pointermove', (e) => {
      const d = SM.drag, s = SM.s; if (!d || !s) return;
      d.x = e.clientX; d.y = e.clientY;
      if (s.st !== 'drag' && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > 4) { s.pid = null; setState(s, 'drag'); }
    }, true);
  }

  /* ---------- Дождь ---------- */
  function drawRain(dt) {
    const target = Math.round(amt('rain') * W / 6);
    while (st.rain.length < target) st.rain.push({ x: rnd(-100, W), y: rnd(-H, H), l: rnd(10, 26), s: rnd(14, 24), o: rnd(0.12, 0.35) });
    if (st.rain.length > target) st.rain.length = target;
    ctx.strokeStyle = 'rgb(200,215,255)'; ctx.lineWidth = 1.1; ctx.lineCap = 'round';
    for (const d of st.rain) {
      d.y += d.s * dt; d.x += d.s * 0.12 * dt;
      if (d.y > H) { d.y = rnd(-80, -10); d.x = rnd(-100, W); }
      ctx.globalAlpha = d.o;
      ctx.beginPath(); ctx.moveTo(d.x, d.y); ctx.lineTo(d.x - d.l * 0.12, d.y - d.l); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  /* ---------- Туман: несколько огромных мягких облаков, медленно плывут ---------- */
  function makeFog() {
    const c = document.createElement('canvas'); c.width = 512; c.height = 256;
    const g = c.getContext('2d');
    for (let i = 0; i < 16; i++) {
      const x = rnd(40, 472), y = rnd(60, 200), r = rnd(50, 120);
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, 'rgba(225,230,245,0.30)'); gr.addColorStop(1, 'rgba(225,230,245,0)');
      g.fillStyle = gr; g.fillRect(0, 0, 512, 256);
    }
    return c;
  }
  function drawFog(t) {
    if (!fogImg) fogImg = makeFog();
    const a = amt('fog');
    ctx.globalAlpha = Math.min(1, a * 1.3);
    const w = W * 1.6, h = H * 0.7;
    const off = (t * 0.012) % w;
    ctx.drawImage(fogImg, -off, H - h * 0.95, w, h);
    ctx.drawImage(fogImg, w - off, H - h * 0.95, w, h);
    ctx.globalAlpha = Math.min(1, a * 0.8);
    const off2 = (t * 0.007) % w;
    ctx.drawImage(fogImg, off2 - w, H * 0.25, w, h * 0.8);
    ctx.drawImage(fogImg, off2, H * 0.25, w, h * 0.8);
    ctx.globalAlpha = 1;
  }

  /* ---------- Звёзды ---------- */
  /* Звезда = мягкое сияние + яркая точка, у самых ярких — тонкие лучики. Картинки рисуются один раз. */
  const STAR_C = [[255, 255, 255], [190, 212, 255], [255, 232, 200], [214, 226, 255]];
  let starImg = null;
  function makeStars() {
    return STAR_C.map((c) => [false, true].map((rays) => {
      const n = 96, k = document.createElement('canvas'); k.width = k.height = n; const g = k.getContext('2d'), m = n / 2;
      const glow = (r, stops) => { const q = g.createRadialGradient(m, m, 0, m, m, r); for (const [a, b] of stops) q.addColorStop(a, `rgba(${c},${b})`); g.fillStyle = q; g.fillRect(0, 0, n, n); };
      glow(m, [[0, 0.42], [0.12, 0.2], [0.35, 0.05], [1, 0]]);
      if (rays) for (const [w, h] of [[m, 1.5], [1.5, m]]) { g.save(); g.translate(m, m); g.scale(w, h); const q = g.createRadialGradient(0, 0, 0, 0, 0, 1); q.addColorStop(0, `rgba(${c},.95)`); q.addColorStop(0.25, `rgba(${c},.4)`); q.addColorStop(1, `rgba(${c},0)`); g.fillStyle = q; g.beginPath(); g.arc(0, 0, 1, 0, 6.283); g.fill(); g.restore(); }
      const q = g.createRadialGradient(m, m, 0, m, m, 6); q.addColorStop(0, '#fff'); q.addColorStop(0.45, 'rgba(255,255,255,.95)'); q.addColorStop(1, `rgba(${c},0)`); g.fillStyle = q; g.beginPath(); g.arc(m, m, 6, 0, 6.283); g.fill();
      return k;
    }));
  }
  function drawStars(t) {
    if (!starImg) starImg = makeStars();
    const target = Math.round((0.15 + amt('stars')) * W * H / 9000);
    if (st.stars.length !== target) {
      st.stars = [];
      for (let i = 0; i < target; i++) {
        const u = i / target, big = u < 0.05, mid = u < 0.22; // немного ярких, побольше средних, остальные — далёкая россыпь
        const y = Math.pow(Math.random(), 1.35) * H * 0.82;
        st.stars.push({ x: rnd(0, W), y, d: big ? rnd(30, 46) : mid ? rnd(15, 23) : rnd(7, 12), o: (big ? 1 : mid ? 0.9 : rnd(0.35, 0.75)) * (1 - 0.55 * y / (H * 0.82)),
          im: starImg[Math.floor(Math.random() * STAR_C.length)][big ? 1 : 0], p: rnd(0, 6.28), p2: rnd(0, 6.28), sp: rnd(0.5, 1.5), k: big ? 0.45 : mid ? 0.6 : 0.5 });
      }
    }
    for (const s of st.stars) {
      // две волны с разной скоростью: мерцает мягко и не по кругу
      const w = 0.5 + 0.3 * Math.sin(s.p + t * 0.0013 * s.sp) + 0.2 * Math.sin(s.p2 + t * 0.0037 * s.sp);
      ctx.globalAlpha = s.o * (1 - s.k + s.k * w);
      const d = s.d * (0.86 + 0.2 * w);
      ctx.drawImage(s.im, s.x - d / 2, s.y - d / 2, d, d);
    }
    ctx.globalAlpha = 1;
  }
  function drawShooting(dt) {
    if (Math.random() < 0.004 * dt * (0.4 + amt('shooting'))) {
      const a = rnd(0.35, 0.6);
      st.shoot.push({ x: rnd(W * 0.1, W * 0.9), y: rnd(0, H * 0.35), vx: Math.cos(a) * 16, vy: Math.sin(a) * 16, life: 1 });
    }
    for (const s of st.shoot) {
      s.x += s.vx * dt; s.y += s.vy * dt; s.life -= 0.022 * dt;
      const g = ctx.createLinearGradient(s.x, s.y, s.x - s.vx * 9, s.y - s.vy * 9);
      g.addColorStop(0, `rgba(255,255,255,${Math.max(0, s.life)})`); g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.strokeStyle = g; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(s.x - s.vx * 9, s.y - s.vy * 9); ctx.stroke();
    }
    st.shoot = st.shoot.filter((s) => s.life > 0);
  }

  /* ---------- Северное сияние ----------
     Как настоящее: светится слой воздуха на высоте. Из каждой точки экрана пускаем луч вверх и складываем свет на разных
     высотах. Складки занавеса — изолинии плавного шума, поэтому они тянутся и сворачиваются лентами; снизу чёткий зелёный край,
     выше бирюзовый и фиолетовый. Считает видеокарта в маленьком размере, 30 раз в секунду. */
  const AUR = `precision highp float; uniform vec2 R; uniform float T; uniform float A;
    float h2(vec2 p) { p = fract(p * vec2(127.13, 311.71)); p += dot(p, p + 34.23); return fract(p.x * p.y); }
    float ns(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6. - 15.) + 10.); return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
    void main() {
      vec2 uv = gl_FragCoord.xy / R; float asp = R.x / R.y;
      vec3 d = normalize(vec3((uv.x - .5) * asp * .95, .16 + uv.y * .95, 1.));
      float j = h2(gl_FragCoord.xy + fract(T) * 17.);
      vec3 c = vec3(0.);
      for (int i = 0; i < 40; i++) {
        float k = (float(i) + j) / 40., hh = 1. + k * 1.15;
        vec2 p = d.xz * hh / d.y;
        vec2 q = p * vec2(.55, .8) + vec2(T * .012, T * .02);
        q += .55 * vec2(ns(q * 1.3 + T * .03), ns(q * 1.3 + 7.7 - T * .025));
        float n = ns(q * 1.15 + 3.1) * .72 + ns(q * 2.7 - T * .02) * .28;
        float s = abs(n - .5) * 2.;
        float cur = exp(-s * s * 190.) + .22 * exp(-s * s * 22.);
        float ray = .35 + .95 * ns(vec2(p.x * 9. + n * 14., p.y * 3.) + vec2(T * .22, 0.));
        float big = smoothstep(.28, .72, ns(p * .5 + vec2(-T * .02, 9.)));
        float up = smoothstep(0., .05, k) * exp(-k * 3.1);
        vec3 col = mix(vec3(.16, 1., .46), vec3(.12, .82, .86), smoothstep(.12, .42, k));
        col = mix(col, vec3(.62, .26, 1.), smoothstep(.34, .85, k));
        c += col * cur * ray * big * up;
      }
      c *= .26 * smoothstep(0., .3, uv.y) * (1. - .35 * smoothstep(.8, 1., uv.y)) * A;
      c = 1. - exp(-c * 1.9);
      gl_FragColor = vec4(c, clamp(max(c.g, max(c.r, c.b)) * .9, 0., 1.));
    }`;
  let aur = null;
  function initAurora() {
    const cv = document.createElement('canvas'), gl = cv.getContext('webgl', { alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false });
    if (!gl) return { bad: true };
    const pr = gl.createProgram();
    for (const [ty, src] of [[gl.VERTEX_SHADER, 'attribute vec2 a; void main() { gl_Position = vec4(a, 0., 1.); }'], [gl.FRAGMENT_SHADER, AUR]]) { const s = gl.createShader(ty); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.error(gl.getShaderInfoLog(s)); return { bad: true }; } gl.attachShader(pr, s); }
    gl.linkProgram(pr); gl.useProgram(pr);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const a = gl.getAttribLocation(pr, 'a'); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    cv.addEventListener('webglcontextlost', () => { aur = null; });
    return { cv, gl, at: -1e9, R: gl.getUniformLocation(pr, 'R'), T: gl.getUniformLocation(pr, 'T'), A: gl.getUniformLocation(pr, 'A') };
  }
  function drawAurora(t) {
    if (!aur) aur = initAurora();
    if (aur.bad) return;
    const part = 0.8, w = Math.round(Math.min(480, W / 4)), h = Math.round(w * H * part / W), gl = aur.gl;
    if (aur.cv.width !== w || aur.cv.height !== h) { aur.cv.width = w; aur.cv.height = h; aur.at = -1e9; }
    if (t - aur.at > 30) { aur.at = t; gl.viewport(0, 0, w, h); gl.uniform2f(aur.R, w, h); gl.uniform1f(aur.T, 40 + t / 1000); gl.uniform1f(aur.A, 0.35 + amt('aurora', 55) * 1.3); gl.drawArrays(gl.TRIANGLES, 0, 3); }
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(aur.cv, 0, 0, W, H * part);
  }

  /* ---------- Солнечные лучи и пыль в луче ---------- */
  function drawRays(t) {
    const a = amt('rays');
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const ox = W * 0.15, oy = -H * 0.15;
    for (let i = 0; i < 6; i++) {
      const ang = 0.55 + i * 0.12 + Math.sin(t * 0.0002 + i) * 0.03;
      const spread = 0.035 + (i % 3) * 0.015;
      const L = Math.hypot(W, H) * 1.2;
      const g = ctx.createLinearGradient(ox, oy, ox + Math.cos(ang) * L, oy + Math.sin(ang) * L);
      const alpha = a * (0.07 + 0.05 * Math.sin(t * 0.0005 + i * 1.7));
      g.addColorStop(0, `rgba(255,240,210,${alpha})`); g.addColorStop(1, 'rgba(255,240,210,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.moveTo(ox, oy);
      ctx.lineTo(ox + Math.cos(ang - spread) * L, oy + Math.sin(ang - spread) * L);
      ctx.lineTo(ox + Math.cos(ang + spread) * L, oy + Math.sin(ang + spread) * L);
      ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }
  function drawDust(dt, t) {
    const target = Math.round(amt('dust') * 90);
    while (st.dust.length < target) st.dust.push({ x: rnd(0, W), y: rnd(0, H), r: rnd(0.6, 2.2), vx: rnd(-0.15, 0.15), vy: rnd(-0.12, 0.05), p: rnd(0, 6.28) });
    if (st.dust.length > target) st.dust.length = target;
    for (const d of st.dust) {
      d.x += (d.vx + Math.sin(t * 0.0004 + d.p) * 0.08) * dt; d.y += d.vy * dt;
      if (d.x < -5) d.x = W + 5; if (d.x > W + 5) d.x = -5; if (d.y < -5) d.y = H + 5; if (d.y > H + 5) d.y = -5;
      const a = 0.25 + 0.5 * (0.5 + 0.5 * Math.sin(t * 0.0012 + d.p));
      ctx.fillStyle = `rgba(255,236,200,${a})`;
      ctx.beginPath(); ctx.arc(d.x, d.y, d.r, 0, 6.283); ctx.fill();
    }
  }

  function anyOn() { return ['snow', 'rain', 'fog', 'stars', 'shooting', 'aurora', 'rays', 'dust'].some(on); }

  let gap = 14, avg = 16, late = 0, backOn = null, paused = false;
  function frame(now) {
    if (!running) return;
    requestAnimationFrame(frame);
    if (now - last < gap) return;
    const ms = now - last, dt = Math.min(3, ms / 33.3);
    last = now;
    // ноутбук не успевает 60 кадров — переходим на ровные 30, это плавнее, чем рывки
    if (gap < 30 && ms < 400) { avg += (ms - avg) * 0.02; if (avg > 25 && ++late > 90) gap = 31; else if (avg <= 25) late = 0; }
    const t = now - t0;
    // пустой задний слой вообще выключен — видеокарте не нужно его складывать
    const back = on('aurora') || on('stars') || on('shooting') || on('rays') || on('fog') || on('dust');
    if (back !== backOn) { backOn = back; cvB.style.display = back ? '' : 'none'; }
    if (back) ctxB.clearRect(0, 0, W, H);
    ctxF.clearRect(0, 0, W, H);
    ctx = ctxB; // задний слой — за виджетами
    if (on('aurora')) drawAurora(t);
    if (on('stars')) drawStars(t);
    if (on('shooting')) drawShooting(dt);
    if (on('rays')) drawRays(t);
    if (on('fog')) drawFog(t);
    if (on('dust')) drawDust(dt, t);
    ctx = ctxF; // передний слой — поверх виджетов
    if (on('rain')) drawRain(dt);
    if (on('snow')) drawSnow(dt); else st.piles.clear();
  }

  return {
    init(back, front, rectsFn) {
      cvB = back; ctxB = back.getContext('2d'); cvF = front; ctxF = front.getContext('2d'); ctx = ctxB; getRects = rectsFn;
      resize(); addEventListener('resize', resize); initMan();
    },
    sync(effects) {
      cfg = effects || {};
      if (!on('snow')) { roll = null; spray.length = 0; st.snow = []; st.piles.clear(); if (SM.s) { SM.s = null; SM.parts = []; SM.rect = null; SM.onHit && SM.onHit(); } }
      if (!on('rain')) st.rain = [];
      if (!on('dust')) st.dust = [];
      if (anyOn() && !running && !paused) { running = true; last = 0; requestAnimationFrame(frame); }
      else if (!anyOn() && running) { running = false; ctxB && ctxB.clearRect(0, 0, W, H); ctxF && ctxF.clearRect(0, 0, W, H); }
    },
    // стол закрыт окном — замираем и не тратим ничего; откроется — продолжаем с того же места
    pause(v) { if (v === paused) return; paused = v; if (v) running = false; else if (anyOn() && !running) { running = true; last = performance.now() - 16; requestAnimationFrame(frame); } },
    resetPile(id) { st.piles.delete(id); },
    // прямоугольник вокруг Снежка — чтобы по нему можно было кликнуть
    manRect() { return SM.s && SM.rect ? SM.rect : null; },
    cursor(x, y) { cursorAt(x, y); },
    _man() { return SM; },
    _st() { return st; },
    _drawMan(c, s, t) { const old = ctx; ctx = c; drawMan(s, t); ctx = old; },
    set onManMove(fn) { SM.onHit = fn; },
  };
})();
