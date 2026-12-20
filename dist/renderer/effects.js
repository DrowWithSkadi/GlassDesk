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
      resize(); addEventListener('resize', resize);
    },
    sync(effects) {
      cfg = effects || {};
      if (!on('snow')) { st.snow = []; st.piles.clear(); }
      if (!on('rain')) st.rain = [];
      if (!on('dust')) st.dust = [];
      if (anyOn() && !running) { running = true; last = 0; requestAnimationFrame(frame); }
      else if (!anyOn() && running) { running = false; ctxB && ctxB.clearRect(0, 0, W, H); ctxF && ctxF.clearRect(0, 0, W, H); }
    },
    resetPile(id) { st.piles.delete(id); },
  };
})();
