/* Живые эффекты рабочего стола на одном холсте: снег (оседает на виджетах), дождь, туман,
   звёзды, падающие звёзды, северное сияние, пыль в луче, солнечные лучи.
   ~30 кадров/с, сам засыпает, когда всё выключено или окно скрыто. */
const FX = (() => {
  let cv, ctx, cvB, ctxB, cvF, ctxF, W = 0, H = 0, dpr = 1, running = false, last = 0, t0 = performance.now();
  let cfg = {};
  let getRects = () => [];
  const st = { snow: [], rain: [], stars: [], dust: [], shoot: [], piles: new Map() };
  let fogImg = null, auroraCv = null, auroraCtx = null;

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
  const flake = (top) => ({ x: rnd(0, W), y: top ? rnd(-40, -5) : rnd(0, H), r: rnd(0.8, 3.1), s: rnd(0.45, 1.25), w: rnd(0, 6.28), o: rnd(0.4, 0.95) });
  function pileFor(r) {
    let p = st.piles.get(r.id);
    const nb = Math.max(4, Math.round(r.w / 4));
    if (!p || p.nb !== nb) {
      // сразу лежит тонкий слой снега, дальше он подрастает от снежинок
      p = { nb, h: new Float32Array(nb) };
      const s1 = Math.random() * 6, s2 = Math.random() * 6;
      for (let k = 0; k < nb; k++) p.h[k] = Math.max(1.5, 5 + 2.6 * Math.sin(k * 0.19 + s1) + 1.3 * Math.sin(k * 0.57 + s2) + Math.random() * 0.8);
      st.piles.set(r.id, p);
    }
    p.r = r; p.seen = true;
    return p;
  }
  function deposit(p, x, size) {
    const r = p.r, rad = Math.min(r.rad, r.w / 3);
    const lx = x - r.x;
    if (lx < rad * 0.55 || lx > r.w - rad * 0.55) return false;
    const i = Math.min(p.nb - 1, Math.max(0, Math.floor(lx / r.w * p.nb)));
    const maxH = 15 * (cfg.snowPile ?? 1);
    // край виджета: снег тоньше у скруглённых углов
    const edge = Math.min(lx, r.w - lx) / (rad + 10);
    const cap = maxH * Math.min(1, 0.35 + edge * 0.65);
    if (p.h[i] >= cap) return true;
    const add = size * 1.6;
    for (let d = -3; d <= 3; d++) {
      const j = i + d; if (j < 0 || j >= p.nb) continue;
      p.h[j] = Math.min(cap, p.h[j] + add * Math.exp(-d * d / 3));
    }
    return true;
  }
  function drawPiles() {
    for (const [id, p] of st.piles) {
      if (!p.seen) { st.piles.delete(id); continue; }
      p.seen = false;
      const r = p.r;
      // сглаживание сугроба
      const h = p.h, n = p.nb;
      for (let k = 1; k < n - 1; k++) h[k] = h[k] * 0.98 + (h[k - 1] + h[k + 1]) * 0.01;
      // края виджета — сугроб плавно сходит на нет у скруглений
      const fade = Math.max(2, Math.round(r.rad * 0.6 / (r.w / n)));
      for (let k = 0; k < fade && k < n; k++) { const f = (k / fade) ** 0.7; h[k] = Math.min(h[k], h[Math.min(n - 1, fade)] * f); h[n - 1 - k] = Math.min(h[n - 1 - k], h[Math.max(0, n - 1 - fade)] * f); }
      let maxv = 0; for (let k = 0; k < n; k++) if (h[k] > maxv) maxv = h[k];
      if (maxv < 0.4) continue;
      const bw = r.w / n, top = r.y + 1.5;
      ctx.beginPath();
      const x0 = r.x + r.rad * 0.35, x1 = r.x + r.w - r.rad * 0.35;
      ctx.moveTo(x0, top + 1);
      for (let k = 0; k < n; k++) {
        const x = r.x + (k + 0.5) * bw;
        if (x < x0 || x > x1) continue;
        ctx.lineTo(x, top - h[k]);
      }
      ctx.lineTo(x1, top + 1);
      // свисающий краешек снега на стекло
      ctx.quadraticCurveTo((x0 + x1) / 2, top + 3.5, x0, top + 1);
      ctx.closePath();
      const g = ctx.createLinearGradient(0, top - 12, 0, top);
      g.addColorStop(0, 'rgba(255,255,255,0.98)'); g.addColorStop(1, 'rgba(222,232,255,0.95)');
      ctx.fillStyle = g;
      ctx.shadowColor = 'rgba(160,190,255,0.55)'; ctx.shadowBlur = 6; ctx.shadowOffsetY = 1;
      ctx.fill();
      ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
      // блёстки
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      for (let k = 2; k < n - 2; k += 5) if (h[k] > 3 && ((k * 7 + ((performance.now() / 700) | 0)) % 9 === 0)) ctx.fillRect(r.x + k * bw, top - h[k] + 1, 1.2, 1.2);
    }
  }
  function drawSnow(dt) {
    const target = Math.round(amt('snow', 45) * W * H / 9000);
    while (st.snow.length < target) st.snow.push(flake(st.snow.length > 0));
    if (st.snow.length > target) st.snow.length = target;
    const settle = cfg.snowSettle !== false;
    const rects = settle ? getRects() : [];
    const piles = rects.map(pileFor);
    ctx.fillStyle = '#fff';
    for (const f of st.snow) {
      const py = f.y;
      f.y += f.s * 1.7 * dt; f.w += 0.025 * dt; f.x += Math.sin(f.w) * 0.5 * dt;
      if (settle && f.r > 1.2) {
        for (const p of piles) {
          const r = p.r;
          if (py <= r.y && f.y > r.y && f.x > r.x && f.x < r.x + r.w) {
            if (deposit(p, f.x, f.r)) { Object.assign(f, flake(true)); break; }
          }
        }
      }
      if (f.y > H + 5) Object.assign(f, flake(true));
      ctx.globalAlpha = f.o;
      ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 6.283); ctx.fill();
    }
    ctx.globalAlpha = 1;
    if (settle) drawPiles();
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
    m.x = x; m.y = y; m.t = now;
    if (SM.drag) { SM.drag.x = x; SM.drag.y = y; }
  }
  const say = (s, text, frames = 70) => { s.say = text; s.sayT = frames; };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const ease = (u) => (u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2);
  const lerp = (a, b, u) => a + (b - a) * u;
  const binOf = (p, x) => clamp(Math.floor((x - p.r.x) / p.r.w * p.nb), 0, p.nb - 1);
  const surf = (p, x) => p.r.y + 1.5 - p.h[binOf(p, x)];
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

  function spawnMan() {
    const list = [...st.piles.values()].filter((p) => p.r && p.r.w > 120);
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
    const sn = workSpot(s, p), [a, b] = walk(p);
    // на другом виджете намного больше снега — сначала туда
    if (++s.cycles > 3) {
      s.cycles = 0;
      const here = snowiest(p).h;
      for (const q of st.piles.values()) { if (q !== p && q.r && q.r.w >= 120) { const v = snowiest(q); if (v.h > here + 5) { const [qa, qb] = walk(q); startJump(s, q, clamp(v.x, qa, qb)); return; } } }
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
    for (const q of st.piles.values()) {
      if (!q.r || q === p || q.r.w < 120) continue;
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

  function updateMan(dt, t) {
    let s = SM.s;
    if (!s) { if (Math.random() < 0.02 * dt) s = SM.s = spawnMan(); if (!s) return; }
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
    // взгляд на курсор
    const m = SM.mouse, near = t - m.t < 1500 ? Math.hypot(m.x - s.x, m.y - (s.y - 22)) : 1e9;
    const wantLook = near < 140 ? clamp((m.x - s.x) / 60, -1, 1) * s.dir : (s.st === 'idle' ? Math.sin(t * 0.0009) * 0.8 : 0);
    s.look = lerp(s.look, wantLook, 0.15);
    s.lookY = lerp(s.lookY, near < 140 ? clamp((m.y - (s.y - 24)) / 60, -1, 1) : (s.st === 'idle' && Math.sin(t * 0.0005) > 0.85 ? -1 : 0), 0.12);
    s.happy = lerp(s.happy, near < 70 || ['boop', 'flip', 'chase', 'pet', 'hang'].includes(s.st) ? 1 : 0, 0.12);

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
      // водят прямо по нему — его гладят
      s.petT = dBody < Rb + 3 && moving ? Math.min(14, (s.petT || 0) + dt) : Math.max(0, (s.petT || 0) - dt * (dBody < Rb + 3 ? 0.4 : 1.5));
      if (s.grabT > 10 && s.st !== 'reach') { setState(s, 'reach'); s.carry = 0; }
      else if (s.petT > 5 && s.st !== 'pet' && s.st !== 'reach') { setState(s, 'pet'); s.carry = 0; }
      else if (s.st !== 'pet' && s.st !== 'reach' && !(s.st === 'shovel' && s.t > 24 && s.t < 31)) {
        // мышка рядом с его виджетом — бежит за ней по сугробу
        const r = p.r, [a, b] = walk(p);
        const zone = moving && m.x > r.x - 30 && m.x < r.x + r.w + 30 && m.y > r.y - 130 && m.y < r.y + 70 && dBody > Rb + 6;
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
        if (s.t > 10) think(s, p);
        break;
      case 'ground': {
        s.A = lerp(s.A, A0, 0.15);
        s.y = H - 2;
        if (s.t > 40) {
          // с земли запрыгивает на ближайший виджет
          let best = null, bd = 1e9;
          for (const q of st.piles.values()) { if (!q.r || q.r.w < 120) continue; const [a, b] = walk(q); const x = clamp(s.x, a, b); const dd = Math.hypot(x - s.x, surf(q, x) - s.y); if (dd < bd) { bd = dd; best = { q, x }; } }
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
        if (u >= 1) { s.hop = 0; s.spin = 0; s.sq = 0.25; puff(s.x, s.y, 8); s.wave = 24; if (p) setState(s, 'land'); else setState(s, 'ground'); }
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
        if (near < 90 && s.wave <= 0 && Math.random() < 0.03 * dt) s.wave = 46;
        if (s.idle > 900) s.z += dt; else s.z = 0;
        if (near < 120) s.idle = 0;
        if (s.t > 50 && p) { const sn = snowiest(p); if (sn.h > 3.2 || Math.random() < 0.01 * dt) { s.z = 0; think(s, p); } }
        break;
      }
    }
    if (s.wave > 0) s.wave -= dt;
    if (s.sayT > 0) s.sayT -= dt;
    if (s.st !== 'boop') s.hop = 0;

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
  /* ---- модель Снежка: шарик, отдельные лапки и варежки (не касаются тела), вязаная шапочка, лопата двумя руками ---- */
  /* ---- модель Снежка (по выбранному рисунку): снежный шарик, большая вязаная шапка с помпоном-облачком,
     круглые лапки-шарики, ножки-овалы, лопата с D-ручкой ---- */
  const BODY_R = 13.5;
  const OUT = 'rgba(128,156,212,0.95)';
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
  function pawBall(x, y, r = 3.9) {
    const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, 0.4, x, y, r + 0.5);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.7, '#f3f6ff'); g.addColorStop(1, '#d9e3f8');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.fill();
    ctx.strokeStyle = OUT; ctx.lineWidth = 1.05; ctx.stroke();
  }
  function foot(x, y) {
    const g = ctx.createLinearGradient(0, y - 3.8, 0, y + 3.4);
    g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#d3def5');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.ellipse(x, y, 6.2, 3.5, 0, 0, 6.283); ctx.fill();
    ctx.strokeStyle = OUT; ctx.lineWidth = 1.05; ctx.stroke();
  }
  /* лопата: черенок с D-ручкой и голубой ковш со снегом; top — где лапка держит у ручки */
  function drawShovel(top, A, carry, L = 10) {
    const ux = Math.cos(A), uy = Math.sin(A);
    const t0 = [top[0] - ux * 2.4, top[1] - uy * 2.4], end = [top[0] + ux * L, top[1] + uy * L];
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#7a4522'; ctx.lineWidth = 2.9;
    ctx.beginPath(); ctx.moveTo(t0[0], t0[1]); ctx.lineTo(end[0], end[1]); ctx.stroke();
    const g = ctx.createLinearGradient(t0[0] - uy * 2, t0[1] + ux * 2, t0[0] + uy * 2, t0[1] - ux * 2);
    g.addColorStop(0, '#e6a160'); g.addColorStop(1, '#b56f3b');
    ctx.strokeStyle = g; ctx.lineWidth = 1.7;
    ctx.beginPath(); ctx.moveTo(t0[0], t0[1]); ctx.lineTo(end[0], end[1]); ctx.stroke();
    // D-ручка
    ctx.save(); ctx.translate(t0[0], t0[1]); ctx.rotate(A - Math.PI / 2);
    ctx.strokeStyle = '#7a4522'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(-2.6, 0.4); ctx.lineTo(-2.6, -2.4); ctx.quadraticCurveTo(-2.6, -4.6, 0, -4.6); ctx.quadraticCurveTo(2.6, -4.6, 2.6, -2.4); ctx.lineTo(2.6, 0.4); ctx.stroke();
    ctx.strokeStyle = '#d98f4f'; ctx.lineWidth = 1.2; ctx.stroke();
    ctx.restore();
    // ковш
    ctx.save(); ctx.translate(end[0], end[1]); ctx.rotate(A - Math.PI / 2); ctx.scale(0.88, 0.88);
    ctx.fillStyle = '#2f78c8';
    ctx.beginPath(); ctx.roundRect ? ctx.roundRect(-2.4, -1.6, 4.8, 3.6, 1) : ctx.rect(-2.4, -1.6, 4.8, 3.6); ctx.fill();
    const bg = ctx.createLinearGradient(-6.6, 0, 6.6, 0);
    bg.addColorStop(0, '#9ad3ff'); bg.addColorStop(0.45, '#5fb2f8'); bg.addColorStop(1, '#3d8fe3');
    ctx.fillStyle = bg;
    ctx.beginPath(); ctx.moveTo(-5.4, 1.6); ctx.lineTo(5.4, 1.6); ctx.lineTo(6.8, 11.4); ctx.quadraticCurveTo(0, 12.6, -6.8, 11.4); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#2a6fbf'; ctx.lineWidth = 1.2; ctx.stroke();
    ctx.strokeStyle = 'rgba(42,111,191,0.45)'; ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.moveTo(-2, 3); ctx.lineTo(-2.4, 10.6); ctx.moveTo(2, 3); ctx.lineTo(2.4, 10.6); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.fillRect(-4.5, 2.8, 1.2, 6.8);
    // немного снега на краю ковша
    ctx.fillStyle = 'rgba(255,255,255,0.92)'; ctx.beginPath(); ctx.ellipse(1.5, 11.2, 3.6, 1.1, 0, 0, 6.283); ctx.fill();
    if (carry > 0.02) ball(0, 7.6, 2.8 + carry * 3.4);
    ctx.restore();
  }
  function drawHat(R, by, t, s, air) {
    ctx.save();
    ctx.translate(-0.4 + s.look * 0.7, by);
    ctx.rotate(-0.1 + (air ? Math.sin(t * 0.02) * 0.07 : 0));
    const rx = R * 1.1, ry = R * 0.25, bandY = -R * 0.5, bandH = 4.6, top = -R - 6.4;
    const bt = bandY - bandH * 0.45, bb = bandY + bandH * 0.55;
    // купол: вязаный, с вертикальными рубчиками
    const dg = ctx.createLinearGradient(-R, top, R * 0.7, bt + ry);
    dg.addColorStop(0, '#ff6f86'); dg.addColorStop(1, '#de3a56');
    ctx.fillStyle = dg;
    ctx.beginPath();
    ctx.moveTo(-rx * 0.96, bt);
    ctx.bezierCurveTo(-rx * 0.96, top, rx * 0.96, top, rx * 0.96, bt);
    ctx.ellipse(0, bt, rx * 0.96, ry, 0, 0, Math.PI, false);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(150,25,55,0.6)'; ctx.lineWidth = 0.95; ctx.stroke();
    ctx.save(); ctx.clip();
    ctx.strokeStyle = 'rgba(150,15,45,0.28)'; ctx.lineWidth = 1;
    for (let k = -5; k <= 5; k++) {
      const x = k * rx / 5.4;
      ctx.beginPath(); ctx.moveTo(x * 1.02, bt + ry * Math.sqrt(Math.max(0, 1 - (x / rx) ** 2))); ctx.quadraticCurveTo(x * 0.92, (bt + top) / 2, x * 0.45, top + 0.5); ctx.stroke();
    }
    ctx.fillStyle = 'rgba(255,255,255,0.2)';
    ctx.beginPath(); ctx.ellipse(-R * 0.45, (bt + top) / 2, 3.4, 1.6, -0.5, 0, 6.283); ctx.fill();
    ctx.restore();
    // широкий отворот-резинка, изогнут по голове
    const bx = rx, N = 20;
    const fg = ctx.createLinearGradient(0, bt, 0, bb + ry);
    fg.addColorStop(0, '#ffd3db'); fg.addColorStop(1, '#ffadbd');
    ctx.fillStyle = fg;
    ctx.beginPath();
    for (let k = 0; k <= N; k++) { const a = Math.PI - Math.PI * k / N; const x = Math.cos(a) * bx, y = bt + Math.sin(a) * ry; k ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
    for (let k = 0; k <= N; k++) { const a = Math.PI * k / N; ctx.lineTo(Math.cos(a) * bx, bb + Math.sin(a) * (ry + 0.6)); }
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(200,70,100,0.6)'; ctx.lineWidth = 0.9; ctx.stroke();
    ctx.strokeStyle = 'rgba(225,95,125,0.45)'; ctx.lineWidth = 0.75;
    ctx.beginPath();
    for (let k = 1; k < 16; k++) { const a = Math.PI * k / 16, x = Math.cos(a) * bx; ctx.moveTo(x, bt + Math.sin(a) * ry + 0.5); ctx.lineTo(x, bb + Math.sin(a) * (ry + 0.6) - 0.5); }
    ctx.stroke();
    // помпон-облачко (чуть левее макушки), пружинит при ходьбе
    const pb = (s.running || s.st === 'walk' ? Math.sin(s.ph + 1.2) * 1.3 : 0) + (air ? -1.5 : 0);
    const cx = -1.6, cy = top - 2.6 + pb;
    const blobs = [[-2.6, 0.8, 3.1], [0.2, -1.2, 3.5], [2.9, 0.6, 3], [0, 1.8, 3]];
    ctx.fillStyle = OUT;
    for (const [dx, dy, r] of blobs) { ctx.beginPath(); ctx.arc(cx + dx, cy + dy, r + 0.9, 0, 6.283); ctx.fill(); }
    for (const [dx, dy, r] of blobs) {
      const pg = ctx.createRadialGradient(cx + dx - r * 0.35, cy + dy - r * 0.4, 0.3, cx + dx, cy + dy, r);
      pg.addColorStop(0, '#ffffff'); pg.addColorStop(1, '#e2e9f8');
      ctx.fillStyle = pg; ctx.beginPath(); ctx.arc(cx + dx, cy + dy, r, 0, 6.283); ctx.fill();
    }
    ctx.restore();
  }
  function drawMan(s, t) {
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
    const breathe = s.st === 'idle' || s.st === 'pet' ? Math.sin(t * 0.003) * 0.6 : 0;
    ctx.scale(SC, SC);
    ctx.rotate(s.spin + s.lean * s.dir + step * 0.04);
    let sq = s.sq;
    if (!air) { const room = s.y - hop - 3, need = 48 * SC; if (room < need) sq = Math.max(sq, Math.min(0.4, 1 - room / need)); }
    ctx.scale(s.dir * (1 + sq * 0.7), 1 - sq);
    const R = BODY_R, by = -R - 4.4 - bounce + breathe;
    const sleeping = s.z > 0, tired = s.st === 'tired';
    const scared = s.st === 'drag' || s.st === 'fall' || s.st === 'air';

    // ножки-овалы
    const kick = air ? Math.sin(t * 0.03) : 0;
    const f1 = walking ? step * 3.4 : kick * 2, f2 = walking ? -step * 3.4 : -kick * 2;
    const l1 = walking ? Math.max(0, -step) * 3 : air ? 2 + kick : 0, l2 = walking ? Math.max(0, step) * 3 : air ? 2 - kick : 0;
    foot(-6.3 + f1, -3.3 - l1 + (air ? 3 : 0));
    foot(6.7 + f2, -3.3 - l2 + (air ? 3 : 0));

    // лопата
    const A = hanging ? 2.1 : s.A;
    const [gx0, gy0] = hanging ? [-12, 0] : gripAt(A);
    const top = [gx0, by + gy0];
    const behind = hanging || Math.sin(A) < -0.35;
    const L = 10;
    if (behind) drawShovel(top, A, s.carry, L);
    const waving = s.wave > 0 || s.st === 'drag';
    const twoHands = s.st === 'shovel' && s.t > 3 && s.t < 44;
    // дальняя лапка (за телом, если машет)
    if (waving && !hanging) { const wv = Math.sin(t * 0.03); pawBall(-R - 2.5, by - 6 + wv * 3); }

    // тело: снежный шарик с мягким контуром и снежной «фактурой»
    const g = ctx.createRadialGradient(-R * 0.35, by - R * 0.42, 2, 0, by, R + 1.5);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.6, '#f2f6ff'); g.addColorStop(1, '#cfdbf4');
    ctx.fillStyle = g; ctx.shadowColor = 'rgba(140,170,235,0.35)'; ctx.shadowBlur = 5;
    ctx.beginPath(); ctx.arc(0, by, R, 0, 6.283); ctx.fill(); ctx.shadowBlur = 0;
    ctx.strokeStyle = OUT; ctx.lineWidth = 1.2; ctx.stroke();
    ctx.save(); ctx.beginPath(); ctx.arc(0, by, R - 0.6, 0, 6.283); ctx.clip();
    ctx.fillStyle = 'rgba(165,188,235,0.3)'; ctx.beginPath(); ctx.ellipse(2.5, by + R * 0.98, R * 1.05, R * 0.5, -0.15, 0, 6.283); ctx.fill();
    ctx.fillStyle = 'rgba(160,185,232,0.22)';
    for (let k = 0; k < 14; k++) { const a = k * 2.39, rr = R * (0.3 + (k % 4) * 0.17); ctx.beginPath(); ctx.arc(Math.cos(a) * rr, by + Math.sin(a) * rr, 0.6 + (k % 3) * 0.25, 0, 6.283); ctx.fill(); }
    ctx.restore();

    // мордашка: большие глазки с бликами, румянец, улыбка
    const fx = 1.6 + s.look * 1.6, fy = by + 4.8 + s.lookY * 1;
    ctx.fillStyle = '#23232e'; ctx.strokeStyle = '#23232e'; ctx.lineCap = 'round'; ctx.lineWidth = 1.3;
    if (tired) {
      ctx.beginPath(); ctx.moveTo(fx - 6.2, fy - 2.6); ctx.lineTo(fx - 2, fy - 1.9); ctx.moveTo(fx + 6.2, fy - 2.6); ctx.lineTo(fx + 2, fy - 1.9); ctx.stroke();
      ctx.beginPath(); ctx.arc(fx - 4, fy - 1.8, 1.5, 0, Math.PI); ctx.arc(fx + 4, fy - 1.8, 1.5, 0, Math.PI); ctx.fill();
      ctx.fillStyle = 'rgba(120,190,255,0.9)';
      ctx.beginPath(); ctx.moveTo(fx + 10.5, by - 3); ctx.quadraticCurveTo(fx + 12.6, by + 1, fx + 10.5, by + 1.9); ctx.quadraticCurveTo(fx + 8.4, by + 1, fx + 10.5, by - 3); ctx.fill();
      ctx.fillStyle = '#23232e';
    } else if (sleeping || s.blink > 0) {
      ctx.beginPath(); ctx.arc(fx - 4, fy - 2, 1.8, 0.25, Math.PI - 0.25); ctx.stroke();
      ctx.beginPath(); ctx.arc(fx + 4, fy - 2, 1.8, 0.25, Math.PI - 0.25); ctx.stroke();
    } else if (s.happy > 0.5 && !scared) {
      ctx.beginPath(); ctx.arc(fx - 4, fy - 1.2, 1.9, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
      ctx.beginPath(); ctx.arc(fx + 4, fy - 1.2, 1.9, Math.PI * 1.15, Math.PI * 1.85); ctx.stroke();
    } else {
      const er = scared ? 2.6 : 2.3, eh = scared ? 3 : 2.75;
      ctx.beginPath(); ctx.ellipse(fx - 4, fy - 2, er, eh, 0, 0, 6.283); ctx.ellipse(fx + 4, fy - 2, er, eh, 0, 0, 6.283); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(fx - 3.3, fy - 3.1, 0.95, 0, 6.283); ctx.arc(fx + 4.7, fy - 3.1, 0.95, 0, 6.283); ctx.fill();
    }
    ctx.fillStyle = `rgba(255,130,160,${0.5 + 0.25 * s.happy})`;
    ctx.beginPath(); ctx.ellipse(fx - 7.4, fy + 1.9, 2.6, 1.55, 0, 0, 6.283); ctx.ellipse(fx + 7.4, fy + 1.9, 2.6, 1.55, 0, 0, 6.283); ctx.fill();
    ctx.lineWidth = 1;
    if (tired) { ctx.strokeStyle = '#23232e'; ctx.beginPath(); ctx.moveTo(fx - 2, fy + 2.6); ctx.quadraticCurveTo(fx - 1, fy + 1.8, fx, fy + 2.6); ctx.quadraticCurveTo(fx + 1, fy + 3.4, fx + 2, fy + 2.6); ctx.stroke(); }
    else if (scared) { ctx.fillStyle = '#23232e'; ctx.beginPath(); ctx.ellipse(fx, fy + 2.8, 1.3, 1.7, 0, 0, 6.283); ctx.fill(); }
    else if (sleeping) { ctx.fillStyle = '#23232e'; ctx.beginPath(); ctx.arc(fx, fy + 2.4, 0.8, 0, 6.283); ctx.fill(); }
    else {
      // открытая улыбка
      const big = hanging || s.happy > 0.5 ? 1.25 : 1;
      ctx.fillStyle = '#f2557a'; ctx.strokeStyle = '#7a2238'; ctx.lineWidth = 0.8;
      ctx.beginPath(); ctx.moveTo(fx - 2.1 * big, fy + 1.3); ctx.quadraticCurveTo(fx, fy + 1.9, fx + 2.1 * big, fy + 1.3); ctx.quadraticCurveTo(fx + 1.4 * big, fy + 1.3 + 2.8 * big, fx, fy + 1.3 + 2.9 * big); ctx.quadraticCurveTo(fx - 1.4 * big, fy + 1.3 + 2.8 * big, fx - 2.1 * big, fy + 1.3); ctx.closePath(); ctx.fill(); ctx.stroke();
    }

    drawHat(R, by, t, s, air);

    // лапки-шарики
    if (hanging) {
      pawBall(-3, by - R - 11); pawBall(3, by - R - 11);
    } else {
      if (!behind) drawShovel(top, A, s.carry, L);
      // ближняя лапка держит лопату у ручки; вторая — у бока или помогает на черенке, когда копает
      if (!waving) {
        if (twoHands) pawBall(top[0] + Math.cos(A) * 6.5, top[1] + Math.sin(A) * 6.5, 3.6);
        else pawBall(-R + 1.2, by + 6.5, 3.7);
      }
      pawBall(top[0], top[1] + 0.8, 3.9);
    }
    ctx.restore();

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
  function drawStars(t) {
    const target = Math.round(amt('stars') * W * H / 2600);
    if (st.stars.length !== target) {
      st.stars = [];
      for (let i = 0; i < target; i++) st.stars.push({ x: rnd(0, W), y: rnd(0, H * 0.75), r: Math.random() < 0.08 ? rnd(1.2, 1.8) : rnd(0.4, 1.1), p: rnd(0, 6.28), sp: rnd(0.6, 2.2) });
    }
    ctx.fillStyle = '#fff';
    for (const s of st.stars) {
      ctx.globalAlpha = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(s.p + t * 0.001 * s.sp));
      ctx.fillRect(s.x, s.y, s.r, s.r);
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

  /* ---------- Северное сияние: рисуем в 1/4 размера и растягиваем ---------- */
  function drawAurora(t) {
    if (!auroraCv) { auroraCv = document.createElement('canvas'); auroraCtx = auroraCv.getContext('2d'); }
    const w = Math.max(64, Math.round(W / 6)), h = Math.max(40, Math.round(H / 6));
    if (auroraCv.width !== w) { auroraCv.width = w; auroraCv.height = h; }
    const g = auroraCtx;
    g.clearRect(0, 0, w, h);
    g.globalCompositeOperation = 'lighter';
    const bands = [[150, 255, 190], [90, 220, 255], [190, 120, 255]];
    bands.forEach((c, bi) => {
      for (let x = 0; x < w; x += 1) {
        const k = x / w;
        const y = h * (0.28 + 0.1 * bi) + Math.sin(k * 5 + t * 0.00025 * (bi + 1) + bi) * h * 0.08 + Math.sin(k * 13 + t * 0.0006) * h * 0.02;
        const len = h * (0.18 + 0.12 * (0.5 + 0.5 * Math.sin(k * 9 + t * 0.0004 + bi * 2)));
        const a = 0.18 * (0.5 + 0.5 * Math.sin(k * 7 - t * 0.0003 + bi));
        const gr = g.createLinearGradient(0, y - len, 0, y + len * 0.3);
        gr.addColorStop(0, `rgba(${c},0)`); gr.addColorStop(0.7, `rgba(${c},${a})`); gr.addColorStop(1, `rgba(${c},0)`);
        g.fillStyle = gr; g.fillRect(x, y - len, 1.2, len * 1.3);
      }
    });
    g.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = Math.min(1, amt('aurora') * 1.4);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(auroraCv, 0, 0, W, H);
    ctx.globalAlpha = 1;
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

  function frame(now) {
    if (!running) return;
    requestAnimationFrame(frame);
    if (now - last < 33) return;
    const dt = Math.min(3, (now - last) / 33.3);
    last = now;
    const t = now - t0;
    ctxB.clearRect(0, 0, W, H); ctxF.clearRect(0, 0, W, H);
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
      if (!on('snow')) { st.snow = []; st.piles.clear(); if (SM.s) { SM.s = null; SM.parts = []; SM.rect = null; SM.onHit && SM.onHit(); } }
      if (!on('rain')) st.rain = [];
      if (!on('dust')) st.dust = [];
      if (anyOn() && !running) { running = true; last = 0; requestAnimationFrame(frame); }
      else if (!anyOn() && running) { running = false; ctxB && ctxB.clearRect(0, 0, W, H); ctxF && ctxF.clearRect(0, 0, W, H); }
    },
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
