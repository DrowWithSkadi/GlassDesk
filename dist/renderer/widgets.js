/* Виджеты: mount(el, w, ctx) -> { update(w), edit(v) }
   ctx.every / ctx.on — таймеры и подписки, которые сами чистятся при удалении виджета */
const Widgets = {};
const RU = 'ru-RU';

/* Запуск fn ровно на границе минуты — часы не будят процессор каждую секунду */
function everyMinute(ctx, fn) {
  fn();
  const tick = () => { fn(); ctx.timeout(tick, 60000 - (Date.now() % 60000) + 50); };
  ctx.timeout(tick, 60000 - (Date.now() % 60000) + 50);
}

/* ---------- Цифровые часы ---------- */
Widgets.clock = {
  mount(el, w, ctx) {
    el.innerHTML = `<div class="clk"><div class="clk-time"></div><div class="clk-date"></div></div>`;
    const t = el.querySelector('.clk-time'), d = el.querySelector('.clk-date');
    everyMinute(ctx, () => {
      const n = new Date();
      t.textContent = n.toLocaleTimeString(RU, { hour: '2-digit', minute: '2-digit' });
      d.textContent = GD.cap(n.toLocaleDateString(RU, w.size === 'small' ? { weekday: 'short', day: 'numeric', month: 'short' } : { weekday: 'long', day: 'numeric', month: 'long' }));
    });
    return {};
  },
};

/* ---------- Аналоговые часы (стрелки крутит CSS — ноль JS в секунду) ---------- */
Widgets.analog = {
  mount(el, w, ctx) {
    let ticks = '';
    for (let i = 0; i < 60; i++) {
      const big = i % 5 === 0;
      ticks += `<line x1="100" y1="${big ? 12 : 13}" x2="100" y2="${big ? 22 : 17}" stroke="var(--fg${big ? '' : '3'})" stroke-width="${big ? 3 : 1.4}" stroke-linecap="round" transform="rotate(${i * 6} 100 100)"/>`;
    }
    let nums = '';
    for (let i = 1; i <= 12; i++) {
      const a = (i * 30 - 90) * Math.PI / 180, r = 60;
      nums += `<text x="${100 + r * Math.cos(a)}" y="${100 + r * Math.sin(a) + 6}" text-anchor="middle" font-size="17" font-weight="600" fill="var(--fg)">${i}</text>`;
    }
    el.innerHTML = `<div class="ana"><svg viewBox="0 0 200 200">${ticks}${nums}
      <g class="hand h"><line x1="100" y1="100" x2="100" y2="56" stroke="var(--fg)" stroke-width="7" stroke-linecap="round"/></g>
      <g class="hand m"><line x1="100" y1="100" x2="100" y2="30" stroke="var(--fg)" stroke-width="5" stroke-linecap="round"/></g>
      <g class="hand s"><line x1="100" y1="118" x2="100" y2="22" stroke="var(--accent)" stroke-width="2" stroke-linecap="round"/><circle cx="100" cy="100" r="5" fill="var(--accent)"/><circle cx="100" cy="100" r="2" fill="#fff"/></g>
    </svg></div>`;
    const sync = () => {
      const n = new Date();
      const s = n.getSeconds() + n.getMilliseconds() / 1000, m = n.getMinutes() * 60 + s, h = (n.getHours() % 12) * 3600 + m;
      el.querySelector('.s').style.animationDelay = `-${s}s`;
      el.querySelector('.m').style.animationDelay = `-${m}s`;
      el.querySelector('.h').style.animationDelay = `-${h}s`;
    };
    sync();
    ctx.every(sync, 10 * 60 * 1000); // подправляем раз в 10 минут
    return {};
  },
};

/* ---------- Общие мелочи ---------- */
const pad2 = (n) => String(n).padStart(2, '0');
const dkey = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const nid = (p) => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const hhmm = (d) => `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
const whenLabel = (ms) => {
  if (!ms) return '';
  const d = new Date(ms), now = new Date(), y = new Date(); y.setDate(y.getDate() - 1);
  if (dkey(d) === dkey(now)) return 'Сегодня, ' + hhmm(d);
  if (dkey(d) === dkey(y)) return 'Вчера, ' + hhmm(d);
  return d.toLocaleDateString(RU, { day: 'numeric', month: 'short', year: d.getFullYear() !== now.getFullYear() ? 'numeric' : undefined }) + ', ' + hhmm(d);
};
const fmtClock = (sec) => {
  sec = Math.max(0, Math.round(sec));
  const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = sec % 60;
  return h ? `${h}:${pad2(m)}:${pad2(s)}` : `${pad2(m)}:${pad2(s)}`;
};
function beep() {
  try {
    const ac = new AudioContext();
    [0, 0.25, 0.5, 0.9, 1.15, 1.4].forEach((d, i) => { const os = ac.createOscillator(), g = ac.createGain(); os.frequency.value = [880, 1046, 1318][i % 3]; g.gain.setValueAtTime(0.0001, ac.currentTime + d); g.gain.exponentialRampToValueAtTime(0.2, ac.currentTime + d + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + d + 0.4); os.connect(g).connect(ac.destination); os.start(ac.currentTime + d); os.stop(ac.currentTime + d + 0.45); });
  } catch (e) {}
}
const lsGet = (k, d) => { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v == null ? d : v; } catch (e) { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
const SIZE_NAMES = { small: 'Маленький', medium: 'Средний', large: 'Большой', xl: 'Широкий' };

/* ---------- Расписания по ссылке (iCal / .ics): Google Календарь, Outlook, школьные системы ---------- */
const CAL_COLORS = ['#0a84ff', '#30d158', '#bf5af2', '#ff9f0a', '#ff375f', '#64d2ff'];
const Cal = {
  ext: [], status: {}, _timer: 0, _sig: '',
  list() { return (GD.cfg.calendars || []).slice(); },
  unesc: (v) => v.replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').trim(),
  dt(v, P) {
    const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?/.exec(v || '');
    if (!m) return null;
    if (!m[4]) return new Date(+m[1], +m[2] - 1, +m[3]);
    if (m[7]) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)));
    return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)); // время с TZID считаем местным
  },
  parse(text, src) {
    const lines = text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
    const raw = []; let cur = null;
    for (const ln of lines) {
      if (ln === 'BEGIN:VEVENT') { cur = { ex: [] }; continue; }
      if (ln === 'END:VEVENT') { if (cur && cur.start) raw.push(cur); cur = null; continue; }
      if (!cur) continue;
      const i = ln.indexOf(':'); if (i < 0) continue;
      const [name, ...ps] = ln.slice(0, i).split(';'), val = ln.slice(i + 1), P = {};
      ps.forEach((p) => { const k = p.indexOf('='); if (k > 0) P[p.slice(0, k).toUpperCase()] = p.slice(k + 1); });
      switch (name.toUpperCase()) {
        case 'SUMMARY': cur.title = this.unesc(val); break;
        case 'LOCATION': cur.loc = this.unesc(val); break;
        case 'DTSTART': cur.start = this.dt(val, P); cur.allDay = P.VALUE === 'DATE' || /^\d{8}$/.test(val); break;
        case 'DTEND': cur.end = this.dt(val, P); break;
        case 'RRULE': cur.rrule = val; break;
        case 'EXDATE': val.split(',').forEach((v) => { const d = this.dt(v, P); if (d) cur.ex.push(+d); }); break;
        case 'RECURRENCE-ID': { const d = this.dt(val, P); if (d) cur.recId = +d; break; }
        case 'UID': cur.uid = val; break;
        case 'STATUS': cur.status = val.toUpperCase(); break;
      }
    }
    const from = Date.now() - 31 * 864e5, to = Date.now() + 200 * 864e5;
    const moved = new Map();
    raw.forEach((e) => { if (e.recId && e.uid) { if (!moved.has(e.uid)) moved.set(e.uid, new Set()); moved.get(e.uid).add(e.recId); } });
    const out = [];
    const push = (e, d) => {
      if (+d < from || +d > to || out.length > 4000) return;
      out.push({ id: `${src.id}:${e.uid || ''}:${+d}`, date: dkey(d), time: e.allDay ? '' : hhmm(d), end: e.end && !e.allDay ? hhmm(new Date(+d + (e.end - e.start))) : '',
        title: e.title || 'Без названия', loc: e.loc || '', src: src.id, color: src.color, ext: true });
    };
    for (const e of raw) {
      if (e.status === 'CANCELLED') continue;
      if (!e.rrule || e.recId) { push(e, e.start); continue; }
      const R = {}; e.rrule.split(';').forEach((p) => { const [k, v] = p.split('='); R[k.toUpperCase()] = v; });
      const step = Math.max(1, +(R.INTERVAL || 1)), count = R.COUNT ? +R.COUNT : Infinity;
      const until = R.UNTIL ? +this.dt(R.UNTIL, {}) : Infinity;
      const skip = new Set([...e.ex, ...(moved.get(e.uid) || [])]);
      const days = (R.BYDAY || '').split(',').map((x) => ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'].indexOf(x.replace(/^[+-]?\d+/, ''))).filter((x) => x >= 0);
      let n = 0, guard = 0;
      const emit = (d) => { if (+d > until || n >= count) return false; n++; if (!skip.has(+d)) push(e, d); return true; };
      const s0 = new Date(e.start);
      if (R.FREQ === 'WEEKLY') {
        const wd = days.length ? days : [s0.getDay()];
        const monday = new Date(s0); monday.setDate(s0.getDate() - ((s0.getDay() + 6) % 7));
        for (let w = 0; guard++ < 1500; w += step) {
          let stop = false;
          for (const dd of wd.slice().sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7))) {
            const d = new Date(monday); d.setDate(monday.getDate() + w * 7 + ((dd + 6) % 7));
            if (+d < +s0) continue;
            if (+d > to || !emit(d)) { stop = true; break; }
          }
          if (stop) break;
        }
      } else {
        for (let k = 0; guard++ < 3000; k += step) {
          const d = new Date(s0);
          if (R.FREQ === 'DAILY') d.setDate(s0.getDate() + k);
          else if (R.FREQ === 'MONTHLY') d.setMonth(s0.getMonth() + k);
          else if (R.FREQ === 'YEARLY') d.setFullYear(s0.getFullYear() + k);
          else { push(e, s0); break; }
          if (R.FREQ === 'DAILY' && days.length && !days.includes(d.getDay())) continue;
          if (+d > to || !emit(d)) break;
        }
      }
    }
    return out;
  },
  rebuild() {
    const all = [];
    for (const c of this.list()) if (c.on !== false && this.status[c.id] && this.status[c.id].events) all.push(...this.status[c.id].events.map((e) => ({ ...e, color: c.color })));
    this.ext = all;
    GD.emit('calext');
  },
  async load(c, fresh) {
    const st = this.status[c.id] = this.status[c.id] || {};
    let text = null;
    if (!fresh && api.calCached) { try { text = await api.calCached(c.id); } catch (e) {} }
    if (text) { st.events = this.parse(text, c); st.at = st.at || 0; this.rebuild(); }
    if (fresh || !text) {
      st.busy = true; GD.emit('calstatus');
      try {
        if (!api.calFetch) throw new Error('Нет доступа к сети');
        const t = await api.calFetch(c.id, c.url);
        st.events = this.parse(t, c); st.at = Date.now(); st.err = '';
      } catch (e) { st.err = String((e && e.message) || e || 'Ошибка'); }
      st.busy = false; this.rebuild(); GD.emit('calstatus');
    }
  },
  async init() {
    const sync = (fresh) => { for (const c of this.list()) this.load(c, fresh); };
    this._sig = JSON.stringify(this.list());
    sync(false);
    setTimeout(() => sync(true), 20000);
    setInterval(() => sync(true), 3 * 3600 * 1000);
    GD.on('config', () => {
      const sig = JSON.stringify(this.list());
      if (sig === this._sig) return;
      const old = JSON.parse(this._sig || '[]').map((c) => c.id + c.url);
      this._sig = sig;
      for (const c of this.list()) if (!old.includes(c.id + c.url)) this.load(c, true);
      this.rebuild();
    });
  },
  add(url, name) {
    const list = this.list();
    const c = { id: nid('c'), url: url.trim(), name: (name || '').trim() || 'Расписание', color: CAL_COLORS[list.length % CAL_COLORS.length], on: true };
    api.setConfig({ calendars: [...list, c] });
    return c;
  },
  remove(id) { api.setConfig({ calendars: this.list().filter((c) => c.id !== id) }); delete this.status[id]; api.calRemove && api.calRemove(id); this.rebuild(); },
  toggle(id) { api.setConfig({ calendars: this.list().map((c) => (c.id === id ? { ...c, on: c.on === false } : c)) }); setTimeout(() => this.rebuild(), 150); },
};
window.Cal = Cal;

/* ---------- Календарь с планами ---------- */
const Ev = {
  own() { return (GD.cfg.events || []).slice(); },
  all() { return this.own().concat(Cal.ext); },
  on(k) { return this.all().filter((e) => e.date === k).sort((a, b) => (a.time || '00').localeCompare(b.time || '00')); },
  upcoming(n) {
    const now = new Date(), today = dkey(now), t = hhmm(now);
    return this.all().filter((e) => e.date > today || (e.date === today && (!e.time || (e.end || e.time) >= t)))
      .sort((a, b) => (a.date + (a.time || '00')).localeCompare(b.date + (b.time || '00'))).slice(0, n);
  },
  add(e) { api.setConfig({ events: [...this.own(), e] }); },
  remove(id) { api.setConfig({ events: this.own().filter((x) => x.id !== id) }); },
};
const evLabel = (e) => {
  const today = dkey(new Date()), tm = new Date(); tm.setDate(tm.getDate() + 1);
  const day = e.date === today ? 'Сегодня' : e.date === dkey(tm) ? 'Завтра' : new Date(e.date + 'T12:00').toLocaleDateString(RU, { day: 'numeric', month: 'short' });
  return day + (e.time ? ', ' + e.time + (e.end ? '–' + e.end : '') : '');
};

function monthGrid(view, sel) {
  const y = view.getFullYear(), m = view.getMonth(), todayK = dkey(new Date());
  const first = (new Date(y, m, 1).getDay() + 6) % 7, days = new Date(y, m + 1, 0).getDate(), prevDays = new Date(y, m, 0).getDate();
  const dots = new Map();
  for (const e of Ev.all()) { const a = dots.get(e.date) || new Set(); a.add(e.ext ? e.color : 'own'); dots.set(e.date, a); }
  let html = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((d) => `<div class="h">${d}</div>`).join('');
  const total = Math.ceil((first + days) / 7) * 7;
  for (let i = 0; i < total; i++) {
    const dn = i - first + 1, col = i % 7;
    if (dn < 1) html += `<div class="d o">${prevDays + dn}</div>`;
    else if (dn > days) html += `<div class="d o">${dn - days}</div>`;
    else {
      const k = `${y}-${pad2(m + 1)}-${pad2(dn)}`, ds = dots.get(k);
      const marks = ds ? `<span class="dm">${[...ds].slice(0, 3).map((c) => `<i style="background:${c === 'own' ? 'var(--accent)' : c}"></i>`).join('')}</span>` : '';
      html += `<div class="d${k === todayK ? ' t' : ''}${k === sel ? ' sel' : ''}${col > 4 ? ' we' : ''}${ds ? ' ev' : ''}" data-day="${k}" style="--k:${i}">${dn}${marks}</div>`;
    }
  }
  return html;
}

/* Всплывающее окошко дня: список планов + добавить */
function dayPopover(card, k) {
  if (!GD.popover) return;
  const date = new Date(k + 'T12:00');
  GD.popover(card, (box) => {
    const draw = () => {
      const list = Ev.on(k);
      box.querySelector('.pop-list').innerHTML = list.length
        ? list.map((e) => `<div class="pe"${e.ext ? ` style="--c:${e.color}"` : ''}><span class="pt">${e.time || 'весь день'}</span><span class="pn">${GD.esc(e.title)}${e.loc ? `<small>${GD.esc(e.loc)}</small>` : ''}</span>${e.ext ? '' : `<button data-del="${e.id}" title="Удалить">×</button>`}</div>`).join('')
        : `<div class="pempty">Планов нет — добавь первый 👇</div>`;
      box.querySelectorAll('[data-del]').forEach((b) => b.onclick = () => GD.leave(b.closest('.pe'), () => { Ev.remove(b.dataset.del); setTimeout(draw, 120); }));
    };
    box.innerHTML = `<div class="pop-h">${GD.cap(date.toLocaleDateString(RU, { weekday: 'long', day: 'numeric', month: 'long' }))}</div>
      <div class="pop-list"></div>
      <div class="pop-add"><input type="time" class="ptime"><input type="text" class="ptext" placeholder="Новый план…" maxlength="80"><button class="padd">＋</button></div>`;
    const add = () => {
      const t = box.querySelector('.ptext'), tm = box.querySelector('.ptime');
      if (!t.value.trim()) { t.focus(); return; }
      Ev.add({ id: nid('e'), date: k, time: tm.value || '', title: t.value.trim() });
      t.value = ''; tm.value = '';
      setTimeout(draw, 150); t.focus();
    };
    box.querySelector('.padd').onclick = add;
    box.querySelector('.ptext').onkeydown = (e) => { if (e.key === 'Enter') add(); };
    draw();
    setTimeout(() => box.querySelector('.ptext').focus(), 60);
  });
}

/* Большое окно календаря: месяц, планы дня, расписания по ссылке */
function calendarPanel(startKey) {
  GD.panel((root, ctl) => {
    let view = new Date((startKey || dkey(new Date())) + 'T12:00'); view.setDate(1);
    let sel = startKey || dkey(new Date()), tab = 'cal';
    root.innerHTML = `<div class="cp">
      <div class="pnl-head"><div class="pnl-title"><span class="pnl-ic" style="background:#ff453a">📅</span>Календарь</div>
        <div class="seg2"><button data-tab="cal" class="on">Месяц</button><button data-tab="subs">Расписания по ссылке</button></div></div>
      <div class="cp-body"></div></div>`;
    const body = root.querySelector('.cp-body');
    const month = (d) => GD.cap(d.toLocaleDateString(RU, { month: 'long' })) + (d.getFullYear() !== new Date().getFullYear() ? ' ' + d.getFullYear() : '');
    const drawCal = () => {
      const date = new Date(sel + 'T12:00'), list = Ev.on(sel);
      body.innerHTML = `<div class="cp-cal">
        <div class="cp-left"><div class="cal-head"><b>${month(view)}</b><span class="cal-nav"><button data-nav="-1">‹</button><button data-nav="0">Сегодня</button><button data-nav="1">›</button></span></div>
          <div class="cal-grid cp-grid">${monthGrid(view, sel)}</div>
          <div class="cp-legend">${Cal.list().filter((c) => c.on !== false).map((c) => `<span><i style="background:${c.color}"></i>${GD.esc(c.name)}</span>`).join('')}<span><i style="background:var(--accent)"></i>Мои планы</span></div></div>
        <div class="cp-right"><div class="cp-day">${GD.cap(date.toLocaleDateString(RU, { weekday: 'long', day: 'numeric', month: 'long' }))}</div>
          <div class="cp-list">${list.length ? list.map((e) => `<div class="cp-ev" style="--c:${e.ext ? e.color : 'var(--accent)'}"><div class="cp-t">${e.time || 'весь день'}${e.end ? `<small>${e.end}</small>` : ''}</div><div class="cp-n"><b>${GD.esc(e.title)}</b>${e.loc ? `<span>${GD.esc(e.loc)}</span>` : e.ext ? `<span>${GD.esc((Cal.list().find((c) => c.id === e.src) || {}).name || '')}</span>` : ''}</div>${e.ext ? '' : `<button data-del="${e.id}" title="Удалить">×</button>`}</div>`).join('') : '<div class="cp-empty">На этот день ничего нет</div>'}</div>
          <div class="pop-add cp-add"><input type="time" class="ptime"><input type="text" class="ptext" placeholder="Новый план…" maxlength="80"><button class="padd">＋</button></div></div></div>`;
      body.querySelectorAll('[data-day]').forEach((d) => d.onclick = () => { sel = d.dataset.day; drawCal(); GD.anim(body.querySelector('.cp-right'), 'a-fade', 400); GD.anim(body.querySelector(`[data-day="${sel}"]`), 'a-pop', 400); });
      body.querySelectorAll('[data-nav]').forEach((b) => b.onclick = () => {
        const before = view.getFullYear() * 12 + view.getMonth(), v = +b.dataset.nav;
        if (v === 0) { view = new Date(); view.setDate(1); sel = dkey(new Date()); } else view.setMonth(view.getMonth() + v);
        const dir = view.getFullYear() * 12 + view.getMonth() - before;
        drawCal();
        if (dir) GD.anim(body.querySelector('.cp-grid'), dir > 0 ? 'a-next' : 'a-prev', 500);
      });
      body.querySelectorAll('[data-del]').forEach((b) => b.onclick = () => { Ev.remove(b.dataset.del); setTimeout(drawCal, 150); });
      const t = body.querySelector('.ptext'), tm = body.querySelector('.ptime');
      const add = () => { if (!t.value.trim()) { t.focus(); return; } Ev.add({ id: nid('e'), date: sel, time: tm.value || '', title: t.value.trim() }); setTimeout(() => { drawCal(); body.querySelector('.ptext').focus(); }, 150); };
      body.querySelector('.padd').onclick = add;
      t.onkeydown = (e) => { if (e.key === 'Enter') add(); };
    };
    const drawSubs = () => {
      const list = Cal.list();
      const prev = body.querySelector('.cs-list'), pos = new Map();
      if (prev) prev.querySelectorAll('[data-id]').forEach((n) => pos.set(n.dataset.id, 1));
      body.innerHTML = `<div class="cs">
        <p class="cs-hint">Вставь ссылку на календарь в формате <b>iCal</b> (.ics или webcal://) — например, расписание из школьной системы, Google Календаря или Outlook. Уроки сами появятся в календаре и будут обновляться каждые 3 часа. Без интернета показывается последняя загруженная версия.</p>
        <div class="cs-list">${list.length ? list.map((c) => { const st = Cal.status[c.id] || {}; return `<div class="cs-i${c.on === false ? ' off' : ''}" data-id="${c.id}"><i class="cs-c" style="background:${c.color}"></i><div class="cs-n"><b>${GD.esc(c.name)}</b><span>${st.busy ? 'Загружаю…' : st.err && !st.events ? `<em>${GD.esc(st.err)}</em>` : st.events ? (st.err ? `<em>Обновить не вышло — показываю сохранённое.</em> ` : '') + `${st.events.length} ${GD.plural(st.events.length, 'событие', 'события', 'событий')}${st.at ? ' · обновлено ' + whenLabel(st.at).toLowerCase() : ''}` : 'Ещё не загружено'}</span><small>${GD.esc(c.url)}</small></div>
            <button class="sbtn" data-tog="${c.id}">${c.on === false ? 'Показать' : 'Скрыть'}</button><button class="sbtn" data-ref="${c.id}" title="Обновить">⟳</button><button class="sbtn red" data-rm="${c.id}" title="Удалить">×</button></div>`; }).join('') : '<div class="cp-empty">Пока нет ни одного расписания</div>'}</div>
        <div class="cs-add"><input class="cs-url" placeholder="https://…/calendar.ics" spellcheck="false"><input class="cs-name" placeholder="Название (Школа)" maxlength="40"><button class="padd cs-go">Добавить</button></div><div class="cs-err"></div></div>`;
      if (prev) body.querySelectorAll('.cs-list [data-id]').forEach((n) => { if (!pos.has(n.dataset.id)) n.classList.add('a-enter'); });
      body.querySelectorAll('[data-tog]').forEach((b) => b.onclick = () => Cal.toggle(b.dataset.tog));
      body.querySelectorAll('[data-ref]').forEach((b) => b.onclick = () => { const c = Cal.list().find((x) => x.id === b.dataset.ref); if (c) Cal.load(c, true); });
      body.querySelectorAll('[data-rm]').forEach((b) => b.onclick = () => GD.leave(b.closest('.cs-i'), () => { Cal.remove(b.dataset.rm); setTimeout(drawSubs, 150); }));
      const u = body.querySelector('.cs-url'), nm = body.querySelector('.cs-name'), er = body.querySelector('.cs-err');
      const go = () => {
        const v = u.value.trim();
        if (!/^(https?|webcal):\/\//i.test(v)) { er.textContent = 'Нужна ссылка, которая начинается с https:// или webcal://'; u.focus(); return; }
        Cal.add(v, nm.value); u.value = ''; nm.value = ''; er.textContent = '';
        setTimeout(drawSubs, 200);
      };
      body.querySelector('.cs-go').onclick = go;
      u.onkeydown = nm.onkeydown = (e) => { if (e.key === 'Enter') go(); };
    };
    const draw = () => (tab === 'cal' ? drawCal() : drawSubs());
    root.querySelectorAll('[data-tab]').forEach((b) => b.onclick = () => { if (tab === b.dataset.tab) return; tab = b.dataset.tab; root.querySelectorAll('[data-tab]').forEach((x) => x.classList.toggle('on', x === b)); draw(); GD.anim(body, 'a-fade', 400); });
    // перерисовываем, только если пользователь сейчас ничего не печатает в этом окне
    const re = () => { if (!root.isConnected) return; const a = document.activeElement; if (a && root.contains(a) && a.tagName === 'INPUT' && a.value) return; draw(); };
    GD.on('calext', re); GD.on('calstatus', re); GD.on('config', re);
    ctl.onClose = () => { GD.off('calext', re); GD.off('calstatus', re); GD.off('config', re); };
    draw();
  }, { w: 860, h: 580 });
}

Widgets.calendar = {
  mount(el, w, ctx) {
    let view = new Date(); view.setDate(1);
    const card = () => el.closest('.card');
    const evList = (n) => {
      const up = Ev.upcoming(n);
      return up.length ? up.map((e) => `<div class="cev" style="--c:${e.ext ? e.color : 'var(--accent)'}"><i></i><div><b>${GD.esc(e.title)}</b><span>${evLabel(e)}</span></div></div>`).join('')
        : `<div class="cev-empty">Нажми на день, чтобы добавить план</div>`;
    };
    const render = () => {
      const n = new Date();
      const wd = n.toLocaleDateString(RU, { weekday: 'long' });
      const month = (d) => GD.cap(d.toLocaleDateString(RU, { month: 'long', year: 'numeric' }).split(' ')[0]);
      if (w.size === 'small') {
        el.innerHTML = `<div class="cal-s" data-day="${dkey(n)}"><div class="cal-wd">${wd}</div><div class="cal-day">${n.getDate()}</div><div class="cal-next">${evList(1)}</div></div>`;
      } else if (w.size === 'medium') {
        el.innerHTML = `<div class="cal-m"><div class="cal-s"><div class="cal-wd">${wd}</div><div class="cal-day">${n.getDate()}</div><div class="cal-next">${evList(2)}</div></div><div class="cal-grid">${monthGrid(view)}</div></div>`;
      } else {
        el.innerHTML = `<div class="cal-l"><div class="cal-head"><b>${month(view)}${view.getFullYear() !== n.getFullYear() ? ' ' + view.getFullYear() : ''}</b>
          <span class="cal-nav"><button data-nav="-1">‹</button><button data-nav="0">Сегодня</button><button data-nav="1">›</button></span></div>
          <div class="cal-grid">${monthGrid(view)}</div><div class="cal-up">${evList(1)}</div></div>`;
      }
      // один клик по дню — быстрые планы, двойной — большое окно календаря на этот день
      el.querySelectorAll('[data-day]').forEach((d) => {
        GD.tap(d, () => dayPopover(card(), d.dataset.day));
        d.addEventListener('dblclick', (e) => { if (GD.editMode) return; e.stopPropagation(); calendarPanel(d.dataset.day); });
      });
      el.querySelectorAll('[data-nav]').forEach((b) => b.onclick = (e) => {
        e.stopPropagation();
        const v = +b.dataset.nav;
        const before = view.getFullYear() * 12 + view.getMonth();
        if (v === 0) { view = new Date(); view.setDate(1); } else view.setMonth(view.getMonth() + v);
        const dir = view.getFullYear() * 12 + view.getMonth() - before;
        render();
        if (dir) GD.anim(el.querySelector('.cal-grid'), dir > 0 ? 'a-next' : 'a-prev', 500);
      });
    };
    render();
    let lastK = dkey(new Date());
    everyMinute(ctx, () => { const k = dkey(new Date()); if (k !== lastK) { lastK = k; render(); } else render(); });
    ctx.on('calext', render);
    let sig = JSON.stringify(GD.cfg.events || []);
    return {
      update() { const s = JSON.stringify(GD.cfg.events || []); if (s !== sig) { sig = s; render(); } },
      open() { calendarPanel(); },
    };
  },
};

/* ---------- Погода (Open-Meteo, без ключа) ---------- */
const Weather = {
  async get(loc) {
    const key = `gd-wx-${loc.lat.toFixed(3)},${loc.lon.toFixed(3)}`;
    let c = null;
    try { c = JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) {}
    if (c && Date.now() - c.at < 15 * 60 * 1000) return c.data;
    try { return await this.fetch(loc, key); }
    catch (e) {
      if (!c) throw e;
      // без интернета — берём последний сохранённый прогноз и «сдвигаем» его на текущий час
      const d = JSON.parse(JSON.stringify(c.data));
      const now = Date.now();
      let k = d.hourly.time.findIndex((t) => new Date(t).getTime() > now) - 1;
      if (k < 0) k = d.hourly.time.length - 1;
      d.current = { temperature_2m: d.hourly.temperature_2m[k], weather_code: d.hourly.weather_code[k], is_day: d.hourly.is_day[k] };
      const today = new Date().toISOString().slice(0, 10);
      const di = Math.max(0, d.daily.time.indexOf(today));
      for (const f of ['time', 'weather_code', 'temperature_2m_max', 'temperature_2m_min']) d.daily[f] = d.daily[f].slice(di);
      d.offline = c.at;
      return d;
    }
  },
  async fetch(loc, key) {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${loc.lat}&longitude=${loc.lon}` +
      `&current=temperature_2m,weather_code,is_day&hourly=temperature_2m,weather_code,is_day` +
      `&daily=weather_code,temperature_2m_max,temperature_2m_min&timezone=auto&forecast_days=10`;
    const r = await fetch(url);
    if (!r.ok) throw new Error('weather');
    const data = await r.json();
    try { localStorage.setItem(key, JSON.stringify({ at: Date.now(), data })); } catch (e) {}
    return data;
  },
};
const pin = `<svg viewBox="0 0 12 12"><path d="M1 5.5 11 1 6.5 11 5.6 6.4z" fill="currentColor"/></svg>`;
const deg = (v) => `${Math.round(v)}°`.replace('-', '−');

Widgets.weather = {
  mount(el, w, ctx) {
    const draw = async () => {
      const loc = GD.cfg.weather || {};
      if (loc.lat == null) { el.innerHTML = `<div class="wx-err">Укажи город в настройках</div>`; return; }
      let d;
      try { d = await Weather.get(loc); }
      catch (e) { el.innerHTML = `<div class="wx-err">Погода появится, когда будет интернет</div>`; ctx.timeout(draw, 60000); return; }
      const cur = d.current, day = cur.is_day === 1;
      const [kind, text] = Icons.wmo(cur.weather_code);
      const hi = d.daily.temperature_2m_max[0], lo = d.daily.temperature_2m_min[0];
      const city = GD.esc(loc.name || loc.city);
      const nowIdx = Math.max(0, d.hourly.time.findIndex((t) => new Date(t) > new Date()) - 1);
      const hours = [];
      for (let i = 0; i < 6; i++) {
        const k = nowIdx + i; if (!d.hourly.time[k]) break;
        const [hk] = Icons.wmo(d.hourly.weather_code[k]);
        hours.push(`<div class="wx-h"><span class="t">${i === 0 ? 'Сейчас' : new Date(d.hourly.time[k]).getHours()}</span><span class="ic">${Icons.weather(hk, d.hourly.is_day[k] === 1)}</span><span>${deg(d.hourly.temperature_2m[k])}</span></div>`);
      }
      const off = d.offline ? ` <span class="wx-off" title="Нет интернета — прогноз от ${new Date(d.offline).toLocaleString(RU, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}">офлайн</span>` : '';
      const head = `<div class="wx-city">${city} ${pin}${off}</div><div class="wx-temp">${deg(cur.temperature_2m)}</div>`;
      const hl = `<div class="wx-hl">Макс.: ${deg(hi)}, мин.: ${deg(lo)}</div>`;
      if (w.size === 'small') {
        el.innerHTML = `<div class="wx">${head}<div class="wx-bigic" style="margin-top:auto">${Icons.weather(kind, day)}</div><div class="wx-cond" style="margin-top:2px">${text}</div>${hl}</div>`;
      } else {
        let days = '';
        if (w.size === 'large') {
          const nd = Math.min(6, d.daily.time.length);
          const all = d.daily.temperature_2m_min.slice(0, nd).concat(d.daily.temperature_2m_max.slice(0, nd));
          const mn = Math.min(...all), mx = Math.max(...all), span = Math.max(1, mx - mn);
          for (let i = 0; i < nd; i++) {
            const [dk] = Icons.wmo(d.daily.weather_code[i]);
            const a = d.daily.temperature_2m_min[i], b = d.daily.temperature_2m_max[i];
            const name = i === 0 ? 'Сегодня' : GD.cap(new Date(d.daily.time[i]).toLocaleDateString(RU, { weekday: 'short' }));
            days += `<div class="wx-d"><span>${name}</span><span class="ic">${Icons.weather(dk, true)}</span><span class="mn">${deg(a)}</span><span class="wx-bar"><i style="left:${(a - mn) / span * 100}%;right:${100 - (b - mn) / span * 100}%"></i></span><span>${deg(b)}</span></div>`;
          }
          days = `<div class="wx-days">${days}</div>`;
        }
        el.innerHTML = `<div class="wx"><div class="wx-row"><div>${head}</div><div class="wx-right"><div class="wx-bigic">${Icons.weather(kind, day)}</div><div class="wx-cond" style="margin-top:4px">${text}</div>${hl}</div></div>
          <div class="wx-hours" ${w.size === 'large' ? 'style="margin-top:14px"' : ''}>${hours.join('')}</div>${days}</div>`;
      }
    };
    draw();
    ctx.every(draw, 10 * 60 * 1000);
    const onOnline = () => { if (el.isConnected) draw(); else window.removeEventListener('online', onOnline); };
    window.addEventListener('online', onOnline);
    let lastLoc = JSON.stringify(GD.cfg.weather);
    return { update() { const l = JSON.stringify(GD.cfg.weather); if (l !== lastLoc) { lastLoc = l; draw(); } } };
  },
};

/* ---------- Заметки: на виджете последняя заметка + быстрое дописывание, по двойному клику — все заметки ---------- */
const NOTE_IC = `<svg width="13" height="13" viewBox="0 0 14 14"><rect x="1" y="1" width="12" height="12" rx="3" fill="#ffd60a"/><path d="M4 5h6M4 8h4" stroke="#7a5b00" stroke-width="1.4" stroke-linecap="round"/></svg>`;
const noteTitle = (n) => (n.title || '').trim() || (n.text || '').trim().split('\n')[0].slice(0, 60) || 'Новая заметка';
const noteBody = (n) => { const t = (n.text || '').trim(); return (n.title || '').trim() ? t : t.split('\n').slice(1).join('\n').trim(); };
function normNotes(o) {
  let list = (o && o.notes && o.notes.length) ? o.notes.map((n) => ({ ...n })) : [{ id: nid('n'), title: '', text: (o && o.text) || '', updated: 0 }];
  list.forEach((n) => { if (n.title == null) n.title = ''; if (!n.updated) n.updated = 0; if (!n.created) n.created = n.updated || Date.now(); });
  return list;
}
const latestNote = (list) => list.slice().sort((a, b) => (b.updated || 0) - (a.updated || 0))[0];

function notesPanel(wid, startId) {
  GD.panel((root, ctl) => {
    const getW = () => (GD.cfg.widgets || []).find((x) => x.id === wid) || { opts: {} };
    let notes = normNotes(getW().opts), cur = startId || (latestNote(notes) || notes[0]).id, q = '', t;
    const save = () => { clearTimeout(t); t = setTimeout(() => api.updateWidget(wid, { opts: { notes } }), 350); };
    ctl.onClose = () => { clearTimeout(t); api.updateWidget(wid, { opts: { notes } }); };
    root.innerHTML = `<div class="np">
      <div class="np-side"><div class="pnl-title"><span class="pnl-ic" style="background:#ffd60a">📝</span>Заметки</div>
        <div class="np-search"><input placeholder="Поиск" spellcheck="false"></div>
        <div class="np-list"></div><button class="np-new">＋ Новая заметка</button></div>
      <div class="np-ed"><div class="np-meta"><span class="np-date"></span><button class="np-del" title="Удалить заметку">Удалить</button></div>
        <input class="np-title" placeholder="Заголовок" maxlength="80" spellcheck="false"><textarea class="np-text" placeholder="Текст заметки…" spellcheck="false"></textarea></div></div>`;
    const L = root.querySelector('.np-list'), ti = root.querySelector('.np-title'), tx = root.querySelector('.np-text'), dt = root.querySelector('.np-date');
    const drawList = () => {
      const sorted = notes.slice().sort((a, b) => (b.updated || 0) - (a.updated || 0)).filter((n) => !q || (n.title + ' ' + n.text).toLowerCase().includes(q));
      L.innerHTML = sorted.map((n) => `<div class="np-i${n.id === cur ? ' on' : ''}" data-id="${n.id}"><b>${GD.esc(noteTitle(n))}</b><span><em>${n.updated ? whenLabel(n.updated) : 'Ещё не редактировалась'}</em> ${GD.esc(noteBody(n).split('\n')[0].slice(0, 60))}</span></div>`).join('') || '<div class="cp-empty">Ничего не найдено</div>';
      L.querySelectorAll('.np-i').forEach((x) => x.onclick = () => { if (cur === x.dataset.id) return; cur = x.dataset.id; show(); drawList(); GD.anim(root.querySelector('.np-ed'), 'a-fade', 400); });
    };
    const show = () => {
      const n = notes.find((x) => x.id === cur) || notes[0]; cur = n.id;
      ti.value = n.title || ''; tx.value = n.text || '';
      dt.textContent = n.updated ? whenLabel(n.updated) : 'Новая заметка';
    };
    const touch = () => { const n = notes.find((x) => x.id === cur); n.title = ti.value; n.text = tx.value; n.updated = Date.now(); dt.textContent = whenLabel(n.updated); save(); drawList(); };
    ti.oninput = touch; tx.oninput = touch;
    ti.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); tx.focus(); } };
    root.querySelector('.np-search input').oninput = (e) => { q = e.target.value.trim().toLowerCase(); drawList(); };
    root.querySelector('.np-new').onclick = () => { const n = { id: nid('n'), title: '', text: '', created: Date.now(), updated: Date.now() }; notes.push(n); cur = n.id; show(); GD.flip(L, drawList); save(); ti.focus(); GD.anim(root.querySelector('.np-ed'), 'a-fade', 400); };
    root.querySelector('.np-del').onclick = () => {
      if (notes.length > 1) { notes = notes.filter((x) => x.id !== cur); cur = latestNote(notes).id; }
      else { notes[0].title = ''; notes[0].text = ''; notes[0].updated = Date.now(); }
      show(); drawList(); save();
    };
    show(); drawList();
    setTimeout(() => (tx.value ? tx : ti).focus(), 80);
  }, { w: 820, h: 540 });
}

Widgets.notes = {
  mount(el, w) {
    let notes = normNotes(w.opts);
    const n0 = () => latestNote(notes);
    el.innerHTML = `<div class="notes nw ${w.size}"><div class="n-top"><div class="lbl">${NOTE_IC}Заметки</div>
      <div class="n-btns"><button data-a="new" title="Новая заметка">＋</button><button data-a="open" title="Все заметки">⤢</button></div></div>
      <div class="nw-body"><div class="nw-h"><b class="nw-t"></b><span class="nw-d"></span></div><div class="nw-txt"></div></div>
      <div class="nw-add"><span>＋</span><input placeholder="Дописать…" maxlength="200" spellcheck="false"></div></div>`;
    const q = (s) => el.querySelector(s), inp = q('.nw-add input');
    const draw = () => {
      const n = n0();
      q('.nw-t').textContent = noteTitle(n);
      q('.nw-d').textContent = n.updated ? whenLabel(n.updated) : '';
      const body = noteBody(n), tx = q('.nw-txt');
      if (body) tx.innerHTML = body.split('\n').map((l, k, a) => `<div${fresh && k === a.length - 1 ? ' class="a-line"' : ''}>${GD.esc(l) || '&nbsp;'}</div>`).join('');
      else tx.textContent = n.title || n.text ? '' : 'Кликни, чтобы быстро записать мысль. Двойной клик — все заметки.';
      tx.classList.toggle('ph', !body && !(n.title || n.text));
      fresh = false;
    };
    let fresh = false;
    draw();
    // один клик по тексту — сразу курсор в «Дописать»
    GD.tap(q('.nw-body'), () => inp.focus(), 200);
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { inp.value = ''; inp.blur(); return; }
      if (e.key !== 'Enter' || !inp.value.trim()) return;
      const n = n0();
      const line = inp.value.trim();
      if (!n.title && !n.text) n.title = line; else n.text = (n.text ? n.text.replace(/\s+$/, '') + '\n' : '') + line;
      n.updated = Date.now(); inp.value = '';
      fresh = true; draw(); api.updateWidget(w.id, { opts: { notes } });
      GD.anim(q('.nw-add span'), 'a-pop', 400);
      const b = q('.nw-txt'); b.scrollTop = 1e6;
    });
    el.querySelectorAll('.n-btns button').forEach((b) => b.onclick = (e) => {
      e.stopPropagation();
      if (b.dataset.a === 'new') { const n = { id: nid('n'), title: '', text: '', created: Date.now(), updated: Date.now() }; notes.push(n); api.updateWidget(w.id, { opts: { notes } }); notesPanel(w.id, n.id); }
      else notesPanel(w.id);
    });
    inp.disabled = GD.editMode;
    return {
      update(nw) { const nn = normNotes(nw.opts); if (JSON.stringify(nn) !== JSON.stringify(notes)) { notes = nn; draw(); } },
      edit(v) { inp.disabled = v; },
      open() { notesPanel(w.id); },
    };
  },
};

/* ---------- Задачи: на виджете — галочки, добавить и удалить; двойной клик — полный список ---------- */
const TD_IC = `<svg width="14" height="14" viewBox="0 0 16 16"><circle cx="8" cy="8" r="7" fill="#0a84ff"/><path d="m4.8 8.2 2.2 2.2 4.4-4.6" stroke="#fff" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
function todoPanel(wid) {
  GD.panel((root, ctl) => {
    const getW = () => (GD.cfg.widgets || []).find((x) => x.id === wid) || { opts: {} };
    let items = ((getW().opts.items) || []).map((i) => ({ ...i })), hide = lsGet('gd-td-hide', false), t;
    const save = (now) => { clearTimeout(t); if (now) api.updateWidget(wid, { opts: { items } }); else t = setTimeout(() => api.updateWidget(wid, { opts: { items } }), 300); };
    ctl.onClose = () => save(true);
    root.innerHTML = `<div class="tp"><div class="pnl-head"><div class="pnl-title"><span class="pnl-ic" style="background:#0a84ff">✅</span>Задачи<small class="tp-cnt"></small></div>
      <div class="tp-tools"><button class="sbtn" data-a="hide"></button><button class="sbtn" data-a="clear">Убрать выполненные</button></div></div>
      <div class="tp-add"><span>＋</span><input placeholder="Новая задача — Enter, чтобы добавить" maxlength="140" spellcheck="false"></div>
      <div class="tp-list"></div></div>`;
    const L = root.querySelector('.tp-list'), inp = root.querySelector('.tp-add input');
    const draw = () => GD.flip(L, render);
    const render = () => {
      const left = items.filter((i) => !i.done).length;
      root.querySelector('.tp-cnt').textContent = items.length ? `${left} из ${items.length}` : '';
      root.querySelector('[data-a="hide"]').textContent = hide ? 'Показать выполненные' : 'Скрыть выполненные';
      const sorted = [...items.filter((i) => !i.done), ...(hide ? [] : items.filter((i) => i.done))];
      L.innerHTML = sorted.length ? sorted.map((i) => `<div class="tp-i${i.done ? ' done' : ''}" data-id="${i.id}"><button class="td-chk"></button><input value="${GD.esc(i.text)}" maxlength="140" spellcheck="false"><button class="tp-del" title="Удалить">×</button></div>`).join('') : '<div class="cp-empty">Задач нет — добавь первую сверху ☝️</div>';
      L.querySelectorAll('.tp-i').forEach((n) => {
        const it = items.find((i) => i.id === n.dataset.id);
        n.querySelector('.td-chk').onclick = () => { it.done = !it.done; n.classList.toggle('done', it.done); GD.anim(n, 'a-check', 500); save(); setTimeout(draw, 380); };
        n.querySelector('input').oninput = (e) => { it.text = e.target.value; save(); };
        n.querySelector('input').onkeydown = (e) => { if (e.key === 'Enter') e.target.blur(); };
        n.querySelector('.tp-del').onclick = () => GD.leave(n, () => { items = items.filter((i) => i !== it); save(); draw(); });
      });
    };
    inp.onkeydown = (e) => { if (e.key === 'Enter' && inp.value.trim()) { items.unshift({ id: nid('t'), text: inp.value.trim(), done: false }); inp.value = ''; save(); draw(); } };
    root.querySelector('[data-a="hide"]').onclick = () => { hide = !hide; lsSet('gd-td-hide', hide); draw(); };
    root.querySelector('[data-a="clear"]').onclick = () => { items = items.filter((i) => !i.done); save(); draw(); };
    draw();
    setTimeout(() => inp.focus(), 80);
  }, { w: 560, h: 560 });
}

Widgets.todo = {
  mount(el, w) {
    let items = ((w.opts && w.opts.items) || []).map((i) => ({ ...i }));
    el.innerHTML = `<div class="todo"><div class="td-top"><div class="lbl td-lbl">${TD_IC}Задачи</div><span class="td-cnt"></span></div>
      <div class="td-list"></div><div class="td-add"><span class="td-plus">＋</span><input placeholder="Новая задача…" maxlength="100" spellcheck="false"></div></div>`;
    const list = el.querySelector('.td-list'), inp = el.querySelector('.td-add input'), cnt = el.querySelector('.td-cnt');
    const save = () => api.updateWidget(w.id, { opts: { items } });
    const toggle = (it, n) => { it.done = !it.done; n.classList.toggle('done', it.done); GD.anim(n, 'a-check', 500); setTimeout(() => { draw(); save(); }, 420); };
    const draw = () => GD.flip(list, render);
    const render = () => {
      const left = items.filter((i) => !i.done).length;
      cnt.textContent = items.length ? (left ? `${left} ${GD.plural(left, 'осталась', 'осталось', 'осталось')}` : 'Всё готово ✨') : '';
      const sorted = [...items.filter((i) => !i.done), ...items.filter((i) => i.done)];
      list.innerHTML = sorted.length ? sorted.map((i) => `<div class="td-i${i.done ? ' done' : ''}" data-id="${i.id}"><button class="td-chk"></button><span>${GD.esc(i.text)}</span><button class="td-del" title="Удалить">×</button></div>`).join('')
        : `<div class="td-empty">Пока пусто — впиши задачу ниже</div>`;
      list.querySelectorAll('.td-i').forEach((n) => {
        const it = items.find((i) => i.id === n.dataset.id);
        n.querySelector('.td-chk').onclick = (e) => { e.stopPropagation(); toggle(it, n); };
        // клик по тексту задачи тоже ставит/снимает галочку (двойной — открывает список)
        GD.tap(n.querySelector('span'), () => toggle(it, n), 220);
        n.querySelector('.td-del').onclick = (e) => { e.stopPropagation(); GD.leave(n, () => { items = items.filter((i) => i !== it); draw(); save(); }); };
      });
    };
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { inp.value = ''; inp.blur(); }
      if (e.key === 'Enter' && inp.value.trim()) { items.push({ id: nid('t'), text: inp.value.trim(), done: false }); inp.value = ''; draw(); save(); list.scrollTop = 1e6; }
    });
    draw();
    inp.disabled = GD.editMode;
    return {
      update(nw) { const ni = (nw.opts && nw.opts.items) || []; if (JSON.stringify(ni) !== JSON.stringify(items)) { items = ni.map((i) => ({ ...i })); draw(); } },
      edit(v) { inp.disabled = v; },
      open() { todoPanel(w.id); },
    };
  },
};

/* ---------- Фото: свои фотки, 4 размера, слайд-шоу с плавной сменой ---------- */
const SIZE_IC = {
  small: '<svg viewBox="0 0 40 24"><rect x="14" y="4" width="12" height="12" rx="3"/></svg>',
  medium: '<svg viewBox="0 0 40 24"><rect x="7" y="6" width="26" height="12" rx="3"/></svg>',
  large: '<svg viewBox="0 0 40 24"><rect x="9" y="1" width="22" height="22" rx="4"/></svg>',
  xl: '<svg viewBox="0 0 40 24"><rect x="1" y="3" width="38" height="18" rx="4"/></svg>',
};
function photoPanel(wid) {
  GD.panel((root, ctl) => {
    const getW = () => (GD.cfg.widgets || []).find((x) => x.id === wid) || { opts: {} };
    root.innerHTML = `<div class="pp-w"><div class="pnl-head"><div class="pnl-title"><span class="pnl-ic" style="background:#30d158">🖼️</span>Фото</div></div>
      <div class="pp-row"><span class="pp-l">Размер</span><div class="pp-sizes"></div></div>
      <div class="pp-grid"></div>
      <div class="pp-row"><span class="pp-l">Менять фото каждые</span><div class="seg2 pp-int"></div><span class="grow"></span><button class="sbtn red pp-clear">Убрать все</button></div></div>`;
    const draw = () => {
      const w = getW(), o = w.opts || {}, files = (o.files && o.files.length) ? o.files : (o.file ? [o.file] : []);
      root.querySelector('.pp-sizes').innerHTML = ['small', 'medium', 'large', 'xl'].map((s) => `<button data-s="${s}" class="${w.size === s ? 'on' : ''}">${SIZE_IC[s]}<span>${SIZE_NAMES[s]}</span></button>`).join('');
      root.querySelector('.pp-grid').innerHTML = files.map((f, i) => `<div class="pp-t" style="background-image:url(&quot;${GD.esc(f)}&quot;)"><button data-rm="${i}" title="Убрать">×</button></div>`).join('') +
        `<button class="pp-add"><b>＋</b><span>Добавить фото</span></button>`;
      root.querySelector('.pp-int').innerHTML = [5, 8, 15, 30, 60].map((v) => `<button data-i="${v}" class="${(o.interval || 8) === v ? 'on' : ''}">${v < 60 ? v + ' с' : '1 мин'}</button>`).join('');
      root.querySelectorAll('[data-s]').forEach((b) => b.onclick = () => { api.updateWidget(wid, { size: b.dataset.s }); setTimeout(draw, 200); });
      root.querySelectorAll('[data-rm]').forEach((b) => b.onclick = () => { const t = b.closest('.pp-t'); t.classList.add('a-out'); setTimeout(() => { const nf = files.filter((_, k) => k !== +b.dataset.rm); api.updateWidget(wid, { opts: { files: nf, file: null } }); setTimeout(draw, 200); }, 220); });
      root.querySelector('.pp-add').onclick = () => api.pickPhoto(wid);
      root.querySelectorAll('[data-i]').forEach((b) => b.onclick = () => { api.updateWidget(wid, { opts: { interval: +b.dataset.i } }); setTimeout(draw, 200); });
      root.querySelector('.pp-clear').style.display = files.length ? '' : 'none';
      root.querySelector('.pp-clear').onclick = () => { api.updateWidget(wid, { opts: { files: [], file: null } }); setTimeout(draw, 200); };
    };
    // перетаскивание фоток прямо в окно
    const box = ctl.box;
    box.addEventListener('dragover', (e) => { e.preventDefault(); box.classList.add('ph-drop'); });
    box.addEventListener('dragleave', () => box.classList.remove('ph-drop'));
    box.addEventListener('drop', (e) => {
      e.preventDefault(); box.classList.remove('ph-drop');
      const paths = [...(e.dataTransfer.files || [])].filter((f) => /image/.test(f.type) || /\.(jpe?g|png|webp|gif|bmp)$/i.test(f.name)).map((f) => api.pathForFile(f)).filter(Boolean);
      if (paths.length) api.addPhotos(wid, paths);
    });
    const re = () => root.isConnected && draw();
    GD.on('config', re); ctl.onClose = () => GD.off('config', re);
    draw();
  }, { w: 720, h: 540 });
}

Widgets.photo = {
  mount(el, w, ctx) {
    let files = [], idx = 0, front = 0, timer;
    el.innerHTML = `<div class="ph-wrap"><div class="ph-l"></div><div class="ph-l"></div></div>
      <div class="ph-empty"><svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="3" y="4" width="18" height="16" rx="4"/><circle cx="9" cy="10" r="2"/><path d="m4 18 5-5 4 4 3-3 4 4"/></svg><b>Добавь свои фото</b><span>${w.size === 'small' ? '' : 'перетащи сюда или '}двойной клик — настройки</span><button class="btn-pill">Выбрать фото</button></div>
      <div class="ph-ctl"><button data-a="prev">‹</button><span class="ph-dots"></span><button data-a="next">›</button><button data-a="add" title="Добавить фото">＋</button></div>`;
    el.querySelector('.ph-empty button').onclick = (e) => { e.stopPropagation(); api.pickPhoto(w.id); };
    el.querySelectorAll('.ph-ctl button').forEach((b) => b.onclick = (e) => { e.stopPropagation(); const a = b.dataset.a; if (a === 'add') api.pickPhoto(w.id); else go(a === 'next' ? 1 : -1); });
    const layers = () => el.querySelectorAll('.ph-l');
    const show = (i, instant) => {
      if (!files.length) return;
      idx = (i + files.length) % files.length;
      const L = layers(), next = 1 - front;
      L[next].style.backgroundImage = `url("${files[idx].replace(/"/g, '%22')}")`;
      L[next].classList.remove('kb'); void L[next].offsetWidth; L[next].classList.add('kb');
      L[next].classList.add('on'); L[front].classList.remove('on');
      if (instant) L[front].style.backgroundImage = '';
      front = next;
      el.querySelector('.ph-dots').innerHTML = files.length > 1 ? files.slice(0, 12).map((_, k) => `<i class="${k === idx ? 'on' : ''}"></i>`).join('') : '';
    };
    const go = (d) => { show(idx + d); restart(); };
    const restart = () => { clearInterval(timer); if (files.length > 1) timer = setInterval(() => { if (!el.isConnected) return clearInterval(timer); show(idx + 1); }, ((w.opts && w.opts.interval) || 8) * 1000); };
    const load = (ww) => {
      const o = ww.opts || {};
      files = (o.files && o.files.length) ? o.files : (o.file ? [o.file] : []);
      el.classList.toggle('ph-has', files.length > 0);
      el.classList.toggle('ph-multi', files.length > 1);
      if (files.length) show(Math.min(idx, files.length - 1), true);
      restart();
    };
    load(w);
    el.addEventListener('dragover', (e) => { e.preventDefault(); el.classList.add('ph-drop'); });
    el.addEventListener('dragleave', () => el.classList.remove('ph-drop'));
    el.addEventListener('drop', (e) => {
      e.preventDefault(); el.classList.remove('ph-drop');
      const paths = [...(e.dataTransfer.files || [])].filter((f) => /image/.test(f.type) || /\.(jpe?g|png|webp|gif|bmp|heic)$/i.test(f.name)).map((f) => api.pathForFile(f)).filter(Boolean);
      if (paths.length) api.addPhotos(w.id, paths);
    });
    let sig = JSON.stringify(w.opts || {});
    return {
      update(nw) { const s = JSON.stringify(nw.opts || {}); if (s !== sig) { sig = s; w = nw; load(nw); } },
      open() { photoPanel(w.id); },
    };
  },
};

/* ---------- Обратный отсчёт: свои события, считает до ближайшего ---------- */
const CD_IC = `<svg width="14" height="14" viewBox="0 0 16 16"><path d="M8 1l1.8 4.2L14 6l-3.3 2.9.9 4.6L8 11.2 4.4 13.5l.9-4.6L2 6l4.2-.8z" fill="#ffd60a"/></svg>`;
function cdEvents(o) {
  let list = (o.events && o.events.length) ? o.events.slice() : (o.date ? [{ id: 'c0', title: o.title || 'Событие', date: o.date }] : []);
  if (o.cal) for (const e of Ev.own()) list.push({ id: 'cal:' + e.id, title: e.title, date: e.date + 'T' + (e.time || '00:00'), fromCal: true });
  const now = new Date(), today = dkey(now);
  // показываем будущие и сегодняшние (в день события — «Сегодня! 🎉»), прошедшие дни уходят
  return list.filter((e) => e.date && (new Date(e.date) > now || dkey(new Date(e.date)) === today)).sort((a, b) => new Date(a.date) - new Date(b.date));
}
function countdownPanel(wid) {
  GD.panel((root, ctl) => {
    const getW = () => (GD.cfg.widgets || []).find((x) => x.id === wid) || { opts: {} };
    const own = () => { const o = getW().opts || {}; return (o.events && o.events.length) ? o.events.slice() : (o.date ? [{ id: nid('c'), title: o.title || 'Событие', date: o.date }] : []); };
    root.innerHTML = `<div class="cdp"><div class="pnl-head"><div class="pnl-title"><span class="pnl-ic" style="background:#ff375f">⏳</span>Обратный отсчёт</div></div>
      <p class="cs-hint">Виджет считает до ближайшего события. Когда оно наступит, весь день будет «Сегодня! 🎉», а потом отсчёт сам перейдёт к следующему.</p>
      <div class="cdp-list"></div>
      <div class="pop-add cdp-add"><input type="text" class="ptext" placeholder="Название (ДР Тихона)" maxlength="60"><input type="datetime-local" class="pdate"><button class="padd">＋</button></div>
      <label class="cdp-opt"><input type="checkbox" class="cdp-cal"> Показывать и мои планы из календаря</label>
      <div class="pp-row cdp-style"><span class="pp-l">Вид</span><div class="seg2"><button data-st="flip">Перекидной</button><button data-st="plain">Обычный</button></div></div></div>`;
    const draw = () => {
      const o = getW().opts || {}, list = own().sort((a, b) => new Date(a.date) - new Date(b.date)), now = new Date();
      const LB = root.querySelector('.cdp-list');
      GD.flip(LB, () => { LB.innerHTML = list.length ? list.map((e) => {
        const d = new Date(e.date), days = Math.ceil((d - now) / 864e5), past = d < now && dkey(d) !== dkey(now);
        const rel = past ? 'прошло' : dkey(d) === dkey(now) ? 'сегодня 🎉' : `через ${days} ${GD.plural(days, 'день', 'дня', 'дней')}`;
        return `<div class="cp-ev${past ? ' past' : ''}" style="--c:#ff375f" data-id="${e.id}"><div class="cp-n"><b>${GD.esc(e.title)}</b><span>${d.toLocaleDateString(RU, { day: 'numeric', month: 'long', year: 'numeric' })}${e.date.slice(11) && e.date.slice(11) !== '00:00' ? ', ' + e.date.slice(11, 16) : ''} · ${rel}</span></div><button data-del="${e.id}" title="Удалить">×</button></div>`;
      }).join('') : '<div class="cp-empty">Событий пока нет — добавь первое 👇</div>'; });
      root.querySelectorAll('[data-del]').forEach((b) => b.onclick = () => GD.leave(b.closest('.cp-ev'), () => { api.updateWidget(wid, { opts: { events: own().filter((x) => x.id !== b.dataset.del), title: null, date: null } }); setTimeout(draw, 200); }));
      root.querySelector('.cdp-cal').checked = !!o.cal;
      root.querySelectorAll('[data-st]').forEach((b) => b.classList.toggle('on', (o.style || 'flip') === b.dataset.st));
      root.querySelector('.cdp-style').style.display = getW().size === 'small' ? 'none' : '';
    };
    const t = root.querySelector('.ptext'), d = root.querySelector('.pdate');
    const add = () => {
      if (!t.value.trim()) { t.focus(); return; }
      if (!d.value) { d.focus(); return; }
      api.updateWidget(wid, { opts: { events: [...own(), { id: nid('c'), title: t.value.trim(), date: d.value }], title: null, date: null, cur: null } });
      t.value = ''; d.value = ''; setTimeout(draw, 200);
    };
    root.querySelector('.padd').onclick = add;
    t.onkeydown = d.onkeydown = (e) => { if (e.key === 'Enter') add(); };
    root.querySelector('.cdp-cal').onchange = (e) => { api.updateWidget(wid, { opts: { cal: e.target.checked } }); };
    root.querySelectorAll('[data-st]').forEach((b) => b.onclick = () => { api.updateWidget(wid, { opts: { style: b.dataset.st } }); setTimeout(draw, 200); });
    draw();
    setTimeout(() => t.focus(), 80);
  }, { w: 560, h: 560 });
}

Widgets.countdown = {
  mount(el, w, ctx) {
    let cur = w, pick = (w.opts && w.opts.cur) || null;
    const tick = () => {
      const o = cur.opts || {}, list = cdEvents(o);
      let i = Math.max(0, list.findIndex((e) => e.id === pick));
      const ev = list[i];
      const nav = list.length > 1 ? `<span class="cd-nav"><button data-d="-1">‹</button><span>${i + 1}/${list.length}</span><button data-d="1">›</button></span>` : '';
      if (!ev) {
        el.innerHTML = `<div class="cd"><div class="cd-title">${CD_IC}Обратный отсчёт</div><div class="cd-none">Двойной клик — добавить событие</div></div>`;
        return;
      }
      const target = new Date(ev.date), title = GD.esc(ev.title || 'Событие');
      const ms = Math.max(0, target - new Date());
      const d = Math.floor(ms / 864e5), h = Math.floor(ms / 36e5) % 24, m = Math.floor(ms / 6e4) % 60, s = Math.floor(ms / 1e3) % 60;
      const when = target.toLocaleDateString(RU, { day: 'numeric', month: 'long' });
      const key = ev.id + '|' + cur.size + '|' + (o.style || 'flip') + '|' + list.length + '|' + i;
      const bind = () => el.querySelectorAll('.cd-nav button').forEach((b) => b.onclick = (e) => {
        e.stopPropagation(); const k = (i + +b.dataset.d + list.length) % list.length; pick = list[k].id; el.innerHTML = ''; tick();
        GD.anim(el.querySelector('.cd'), +b.dataset.d > 0 ? 'a-next' : 'a-prev', 500);
      });
      if (ms === 0) { el.innerHTML = `<div class="cd"><div class="cd-title">${CD_IC}<span class="cd-tt">${title}</span>${nav}</div><div class="cd-big cd-today">Сегодня! 🎉</div></div>`; bind(); return; }
      if (cur.size === 'small') {
        const big = d > 0 ? d : h > 0 ? h : m;
        const unit = d > 0 ? GD.plural(d, 'день', 'дня', 'дней') : h > 0 ? GD.plural(h, 'час', 'часа', 'часов') : GD.plural(m, 'минута', 'минуты', 'минут');
        el.innerHTML = `<div class="cd"><div class="cd-title">${CD_IC}<span class="cd-tt">${title}</span>${nav}</div><div class="cd-big">${big}</div><div class="cd-unit">${unit} · до ${when}</div></div>`;
        bind(); return;
      }
      if ((o.style || 'flip') === 'flip') {
        const vals = [d, h, m, s], labels = [GD.plural(d, 'день', 'дня', 'дней'), 'час.', 'мин.', 'сек.'];
        if (el.dataset.key !== key || !el.querySelector('.fl-row')) {
          el.dataset.key = key;
          el.innerHTML = `<div class="cd"><div class="cd-title">${CD_IC}<span class="cd-tt">${title}</span>${nav}<span class="muted cd-when">${when}</span></div><div class="fl-row">${vals.map((v, k) => `<div class="fl"><div class="fl-c" data-v=""><span class="t"></span><span class="b"></span><span class="ft"></span><span class="fb"></span></div><label>${labels[k]}</label></div>`).join('')}</div></div>`;
          bind();
        }
        el.querySelectorAll('.fl').forEach((f, k) => {
          const c = f.querySelector('.fl-c'), nv = String(vals[k]).padStart(2, '0'), ov = c.dataset.v;
          f.querySelector('label').textContent = labels[k];
          if (nv === ov) return;
          c.dataset.v = nv;
          if (!ov) { c.querySelectorAll('span').forEach((x) => x.textContent = nv); return; }
          c.querySelector('.t').textContent = nv; c.querySelector('.b').textContent = ov;
          c.querySelector('.ft').textContent = ov; c.querySelector('.fb').textContent = nv;
          c.classList.remove('go'); void c.offsetWidth; c.classList.add('go');
          setTimeout(() => { c.querySelector('.b').textContent = nv; }, 560);
        });
      } else {
        el.dataset.key = '';
        el.innerHTML = `<div class="cd"><div class="cd-title">${CD_IC}<span class="cd-tt">${title}</span>${nav}<span class="muted cd-when">${when}</span></div><div class="cd-row">
          <div class="cd-cell"><b>${d}</b><span>${GD.plural(d, 'день', 'дня', 'дней')}</span></div>
          <div class="cd-cell"><b>${pad2(h)}</b><span>час.</span></div>
          <div class="cd-cell"><b>${pad2(m)}</b><span>мин.</span></div>
          <div class="cd-cell"><b>${pad2(s)}</b><span>сек.</span></div></div></div>`;
        bind();
      }
    };
    tick();
    ctx.every(tick, w.size === 'small' ? 30000 : 1000);
    return {
      update(nw) { cur = nw; el.dataset.key = ''; el.innerHTML = ''; tick(); },
      open() { countdownPanel(w.id); },
    };
  },
};

/* ---------- Сейчас играет: Spotify, YouTube в браузере, Яндекс Музыка — всё, что Windows видит как музыку/видео ---------- */
const ICO = {
  prev: '<svg viewBox="0 0 24 24"><path d="M6 5h2v14H6zM20 5v14L9 12z" fill="currentColor"/></svg>',
  next: '<svg viewBox="0 0 24 24"><path d="M16 5h2v14h-2zM4 5v14l11-7z" fill="currentColor"/></svg>',
  play: '<svg viewBox="0 0 24 24"><path d="M7 4.5v15l13-7.5z" fill="currentColor"/></svg>',
  pause: '<svg viewBox="0 0 24 24"><rect x="6" y="4.5" width="4.2" height="15" rx="1.2" fill="currentColor"/><rect x="13.8" y="4.5" width="4.2" height="15" rx="1.2" fill="currentColor"/></svg>',
  note: '<svg viewBox="0 0 24 24"><path d="M9 18.5a2.5 2.5 0 1 1-2-2.45V6l11-2v11.5a2.5 2.5 0 1 1-2-2.45V7.3l-7 1.3z" fill="currentColor"/></svg>',
};
const fmtT = (s) => { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

Widgets.music = {
  mount(el, w, ctx) {
    const vinyl = (w.opts && w.opts.style) === 'vinyl';
    const bar = `<div class="mu-bar" title="Перемотать"><i></i><b></b></div><div class="mu-times"><span class="a">0:00</span><span class="b">0:00</span></div>`;
    const ctl = `<div class="mu-ctl"><button data-a="prev" title="Назад">${ICO.prev}</button><button data-a="play" class="pp" title="Пауза / играть">${ICO.play}</button><button data-a="next" title="Дальше">${ICO.next}</button></div>`;
    if (vinyl) {
      el.innerHTML = `<div class="mu ${w.size} vinyl">
      <div class="vy"><div class="vy-rec"><div class="vy-lab"><div class="mu-ph">${ICO.note}</div></div></div><svg class="vy-arm" viewBox="0 0 60 120"><circle cx="46" cy="12" r="8" class="vy-base"/><circle cx="46" cy="12" r="3.2" class="vy-pin"/><path d="M46 12 L40 78 Q38 92 26 102" class="vy-rod"/><rect x="18" y="98" width="13" height="18" rx="3" transform="rotate(38 24 107)" class="vy-head"/></svg></div>
      <div class="mu-info"><div class="mu-app"></div><div class="mu-title">Ничего не играет</div><div class="mu-artist">Включи музыку в Spotify или браузере</div>${bar}${ctl}</div></div>`;
    } else {
      el.innerHTML = `<div class="mu mu2 ${w.size}">
      <div class="mu-art"><div class="mu-ph">${ICO.note}</div></div>
      <div class="mu2-r">
        <div class="mu2-top"><div class="mu2-txt"><span class="mu-app"></span><div class="mu-title">Ничего не играет</div><div class="mu-artist">Включи музыку</div></div>
          <div class="eq"><i></i><i></i><i></i><i></i><i></i></div></div>
        ${bar}${ctl}
      </div></div>`;
    }
    const q = (s) => el.querySelector(s);
    const root = q('.mu');
    el.querySelectorAll('.mu-ctl button').forEach((b) => b.onclick = (e) => { e.stopPropagation(); GD.anim(b, 'a-pop', 400); api.mediaCtl(b.dataset.a); });
    let lastArt = null, m = {}, at = performance.now(), seekTo = null;
    const appName = (id) => {
      id = (id || '').toLowerCase();
      if (id.includes('spotify')) return 'Spotify';
      if (id.includes('chrome')) return 'Chrome';
      if (id.includes('edge')) return 'Edge';
      if (id.includes('firefox')) return 'Firefox';
      if (id.includes('opera')) return 'Opera';
      if (id.includes('yandex')) return 'Яндекс';
      if (id.includes('telegram')) return 'Telegram';
      if (id.includes('zune') || id.includes('media')) return 'Медиаплеер';
      return id ? id.split(/[\\!.]/).filter(Boolean).pop() : '';
    };
    const playing = () => m.status === 'Playing';
    const pos = () => Math.min(m.dur || 0, (m.pos || 0) + (playing() ? (performance.now() - at) / 1000 : 0));
    let lastTa = '', lastTb = '';
    const drawBar = () => {
      const p = seekTo != null ? seekTo : pos();
      if (!m.dur) { q('.mu-bar i').style.transform = 'scaleX(0)'; q('.mu-times .a').textContent = '0:00'; q('.mu-times .b').textContent = '0:00'; lastTa = lastTb = ''; return; }
      q('.mu-bar i').style.transform = `scaleX(${Math.min(1, p / m.dur).toFixed(4)})`;
      // текст меняем, только когда сменилась секунда — иначе лишняя перерисовка каждый кадр
      const ta = fmtT(p), tb = '−' + fmtT(m.dur - p);
      if (ta !== lastTa) { lastTa = ta; q('.mu-times .a').textContent = ta; }
      if (tb !== lastTb) { lastTb = tb; q('.mu-times .b').textContent = tb; }
    };

    /* Перемотка: нажми или протяни по полоске */
    const barEl = q('.mu-bar');
    const frac = (e) => { const r = barEl.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); };
    barEl.addEventListener('pointerdown', (e) => {
      if (GD.editMode || !m.dur || m.canSeek === false) return;
      e.stopPropagation(); barEl.setPointerCapture(e.pointerId); barEl.classList.add('drag');
      seekTo = frac(e) * m.dur; drawBar();
    });
    barEl.addEventListener('pointermove', (e) => { if (seekTo == null) return; seekTo = frac(e) * m.dur; drawBar(); });
    const up = () => {
      if (seekTo == null) return;
      barEl.classList.remove('drag');
      api.mediaSeek && api.mediaSeek(seekTo);
      m.pos = seekTo; at = performance.now(); seekTo = null; drawBar();
    };
    barEl.addEventListener('pointerup', up); barEl.addEventListener('pointercancel', up);

    /* Полоски эквалайзера: плавно, в ритм звука (уровни приходят из Windows ~30 раз в секунду) */
    const bars = [...el.querySelectorAll('.eq i')];
    const lv = bars.map(() => 0.12);
    let raf = 0, t0 = performance.now();
    const frame = () => {
      raf = 0;
      if (!el.isConnected) return;
      const now = performance.now();
      const A = GD.lastAudio && now - GD.lastAudio.at < 700 ? GD.lastAudio.b : null;
      let still = true;
      bars.forEach((b, k) => {
        let tgt;
        if (!playing()) tgt = 0.12;
        else if (A) tgt = 0.12 + 0.88 * (A[k] || 0);
        else { const t = (now - t0) / 1000; tgt = 0.3 + 0.32 * (0.5 + 0.5 * Math.sin(t * (2.1 + k * 0.7) + k * 1.7)) * (0.6 + 0.4 * Math.sin(t * 0.9 + k)) + 0.1 * Math.sin(t * 5.3 + k * 2.3); }
        // быстрый подъём, мягкое опускание — без дёрганья
        lv[k] += (tgt - lv[k]) * (tgt > lv[k] ? 0.42 : 0.14);
        if (Math.abs(tgt - lv[k]) > 0.004) still = false;
        b.style.transform = `scaleY(${Math.max(0.1, Math.min(1, lv[k])).toFixed(3)})`;
      });
      drawBar();
      if (playing() || !still) raf = requestAnimationFrame(frame);
    };
    const kick = () => { if (!raf) raf = requestAnimationFrame(frame); };

    let lastKey = null, lastStatus = null;
    const onMedia = (data) => {
      m = data || {}; at = performance.now();
      const has = !!m.title;
      const tk = (m.title || '') + '|' + (m.artist || '');
      if (lastKey !== null && tk !== lastKey) GD.anim(q('.mu2-txt') || q('.mu-info'), 'a-track', 600);
      lastKey = tk;
      if (lastStatus !== null && m.status !== lastStatus) GD.anim(q('.pp'), 'a-pop', 400);
      lastStatus = m.status;
      el.classList.toggle('mu-idle', !has);
      q('.mu-title').textContent = has ? m.title : 'Ничего не играет';
      q('.mu-artist').textContent = has ? (m.artist || '') : 'Включи музыку в Spotify, YouTube или другом плеере';
      q('.mu-app').textContent = has ? appName(m.app) : '';
      q('.pp').innerHTML = playing() ? ICO.pause : ICO.play;
      root.classList.toggle('playing', playing());
      root.classList.toggle('noseek', m.canSeek === false);
      if (m.artUrl !== lastArt) {
        lastArt = m.artUrl;
        const holder = q('.mu-art') || q('.vy-lab');
        holder.innerHTML = m.artUrl ? `<img src="${m.artUrl}" class="a-art">` : `<div class="mu-ph">${ICO.note}</div>`;
        const card = el.closest('.card');
        if (card) card.style.setProperty('--art', m.artUrl ? `url("${m.artUrl}")` : 'none');
      }
      drawBar(); kick();
    };
    ctx.on('media', onMedia);
    ctx.every(() => { if (!playing()) drawBar(); }, 1000);
    if (GD.lastMedia) onMedia(GD.lastMedia); else kick();
    const style0 = (w.opts && w.opts.style) || 'cover';
    return {
      update(nw) { if (((nw.opts && nw.opts.style) || 'cover') !== style0) { const card = el.closest('.card'); card && card.dispatchEvent(new CustomEvent('remount')); } },
      // двойной клик — открыть само приложение (Spotify, браузер с YouTube...)
      open() { api.mediaFocus && api.mediaFocus(); },
    };
  },
};

/* ---------- Таймеры: два последних на виджете, до 5 сохранённых ---------- */
const TM_IC = `<svg width="13" height="13" viewBox="0 0 16 16"><circle cx="8" cy="9" r="6.2" fill="none" stroke="#ff9f0a" stroke-width="1.8"/><path d="M8 5.5V9l2.2 1.4M6 1.5h4" stroke="#ff9f0a" stroke-width="1.8" stroke-linecap="round" fill="none"/></svg>`;
function normTimers(o) {
  let t = (o && o.timers && o.timers.length) ? o.timers.map((x) => ({ ...x })) : [{ id: 't1', name: 'Таймер 1', min: (o && o.focus) || 25 }, { id: 't2', name: 'Таймер 2', min: (o && o.brk) || 5 }];
  return t.slice(0, 5);
}
const minLabel = (min) => (min >= 60 && min % 60 === 0 ? `${min / 60} ч` : min >= 60 ? `${Math.floor(min / 60)} ч ${min % 60} мин` : `${min} мин`);
function timersPanel(wid, onRun) {
  GD.panel((root, ctl) => {
    const getW = () => (GD.cfg.widgets || []).find((x) => x.id === wid) || { opts: {} };
    let timers = normTimers(getW().opts), t;
    const save = () => { clearTimeout(t); t = setTimeout(() => api.updateWidget(wid, { opts: { timers } }), 300); };
    ctl.onClose = () => { clearTimeout(t); api.updateWidget(wid, { opts: { timers } }); };
    root.innerHTML = `<div class="tmp"><div class="pnl-head"><div class="pnl-title"><span class="pnl-ic" style="background:#ff9f0a">⏱️</span>Таймеры</div></div>
      <p class="cs-hint">На виджете — два последних таймера. Здесь хранятся 5 последних: можно переименовать, поменять время или запустить любой.</p>
      <div class="tmp-list"></div>
      <div class="pop-add tmp-add"><input type="text" class="ptext" placeholder="Название (Уроки, Стирка…)" maxlength="30"><input type="number" class="pmin" min="1" max="600" value="10"><span class="tmp-u">мин</span><button class="padd">＋</button></div></div>`;
    const draw = () => GD.flip(root.querySelector('.tmp-list'), render);
    const render = () => {
      root.querySelector('.tmp-list').innerHTML = timers.map((x, i) => `<div class="tmp-i" data-id="${x.id}"><span class="tmp-n">${i + 1}</span><input class="tn" value="${GD.esc(x.name)}" maxlength="30" spellcheck="false"><input class="tm" type="number" min="1" max="600" value="${x.min}"><span class="tmp-u">мин</span><button class="sbtn blue" data-run>▶ Запустить</button><button class="sbtn red" data-rm title="Удалить">×</button></div>`).join('') || '<div class="cp-empty">Таймеров нет</div>';
      root.querySelectorAll('.tmp-i').forEach((n) => {
        const x = timers.find((y) => y.id === n.dataset.id);
        n.querySelector('.tn').oninput = (e) => { x.name = e.target.value || 'Таймер'; save(); };
        n.querySelector('.tm').oninput = (e) => { x.min = Math.max(1, Math.min(600, +e.target.value || 1)); save(); };
        n.querySelector('[data-run]').onclick = () => { timers = [x, ...timers.filter((y) => y !== x)]; api.updateWidget(wid, { opts: { timers } }); onRun && onRun(x.id); ctl.close(); };
        n.querySelector('[data-rm]').onclick = () => { if (timers.length <= 1) return; GD.leave(n, () => { timers = timers.filter((y) => y !== x); save(); draw(); }); };
      });
    };
    const nm = root.querySelector('.ptext'), mn = root.querySelector('.pmin');
    const add = () => {
      const min = Math.max(1, Math.min(600, +mn.value || 10));
      timers = [{ id: nid('t'), name: nm.value.trim() || `Таймер ${min} мин`, min }, ...timers].slice(0, 5);
      nm.value = ''; save(); draw();
    };
    root.querySelector('.padd').onclick = add;
    nm.onkeydown = mn.onkeydown = (e) => { if (e.key === 'Enter') add(); };
    draw();
  }, { w: 600, h: 500 });
}

Widgets.pomodoro = {
  mount(el, w, ctx) {
    const key = 'gd-tm-' + w.id;
    let timers = normTimers(w.opts);
    let s = lsGet(key, null);
    if (!s || !timers.find((x) => x.id === s.tid)) s = { tid: timers[0].id, left: timers[0].min * 60, end: 0, run: false };
    const save = () => lsSet(key, s);
    const cur = () => timers.find((x) => x.id === s.tid) || timers[0];
    const R = 52, C = 2 * Math.PI * R;
    el.innerHTML = `<div class="po ${w.size}">
      <div class="po-tabs"></div>
      <div class="po-ring"><svg viewBox="0 0 120 120"><circle class="bg" cx="60" cy="60" r="${R}"/><circle class="fg" cx="60" cy="60" r="${R}" stroke-dasharray="${C}"/></svg><div class="po-time">25:00</div></div>
      <div class="po-btns"><button class="go">Старт</button><button class="rs">Сброс</button></div></div>`;
    const q = (x) => el.querySelector(x);
    const total = () => cur().min * 60;
    const remaining = () => (s.run ? Math.max(0, Math.round((s.end - Date.now()) / 1000)) : s.left);
    const tabs = () => {
      const two = timers.slice(0, 2);
      if (!two.find((x) => x.id === s.tid)) two[1] = cur();
      q('.po-tabs').innerHTML = two.filter(Boolean).map((x) => `<span data-id="${x.id}" title="${GD.esc(x.name)} · ${minLabel(x.min)}"><b>${GD.esc(x.name)}</b> ${x.min}</span>`).join('');
      el.querySelectorAll('.po-tabs span').forEach((x) => x.onclick = (e) => { e.stopPropagation(); select(x.dataset.id); });
    };
    const select = (id, start) => {
      if (s.tid !== id) GD.anim(q('.po-time'), 'a-tick', 400);
      s.tid = id; s.run = false; s.left = total();
      if (start) { s.end = Date.now() + s.left * 1000; s.run = true; }
      save(); tabs(); draw();
    };
    const draw = () => {
      let r = remaining();
      if (s.run && r <= 0) {
        s.run = false; s.left = total(); save(); beep(); GD.anim(el.closest('.card'), 'a-ring', 1800);
        api.notify && api.notify(`${cur().name} — время вышло ⏰`, `Прошло ${minLabel(cur().min)}.`);
        r = s.left;
      }
      q('.po-time').textContent = fmtClock(r);
      q('.fg').style.strokeDashoffset = C * (1 - r / total());
      q('.go').textContent = s.run ? 'Пауза' : (r < total() ? 'Дальше' : 'Старт');
      el.querySelectorAll('.po-tabs span').forEach((x) => x.classList.toggle('on', x.dataset.id === s.tid));
      q('.po').classList.toggle('run', s.run);
    };
    q('.go').onclick = (e) => {
      e.stopPropagation();
      if (s.run) { s.left = remaining(); s.run = false; }
      else {
        s.end = Date.now() + remaining() * 1000; s.run = true;
        // запущенный таймер становится «последним использованным»
        if (timers[0].id !== s.tid) { timers = [cur(), ...timers.filter((x) => x.id !== s.tid)]; api.updateWidget(w.id, { opts: { timers } }); tabs(); }
      }
      save(); draw(); GD.anim(q('.po-ring'), 'a-pop', 400);
    };
    q('.rs').onclick = (e) => { e.stopPropagation(); s.run = false; s.left = total(); save(); draw(); GD.anim(q('.po-time'), 'a-tick', 400); };
    tabs(); draw();
    ctx.every(draw, 1000);
    return {
      update(nw) {
        const nt = normTimers(nw.opts);
        if (JSON.stringify(nt) === JSON.stringify(timers)) return;
        const old = cur(); timers = nt;
        const c = timers.find((x) => x.id === s.tid);
        if (!c) { s.tid = timers[0].id; s.run = false; s.left = total(); }
        else if (!s.run && c.min !== old.min) s.left = total();
        save(); tabs(); draw();
      },
      open() { timersPanel(w.id, (id) => select(id, true)); },
    };
  },
};

/* ---------- Таймер и секундомер (бывшие «часы-кольцо»): 60 точек по кругу ---------- */
function rcPanel(wid, st, apply) {
  GD.panel((root) => {
    root.innerHTML = `<div class="rcp"><div class="pnl-head"><div class="pnl-title"><span class="pnl-ic" style="background:#5e5ce6">⏲️</span>Таймер и секундомер</div></div>
      <div class="seg2 rcp-mode"><button data-m="sw">Секундомер</button><button data-m="tm">Таймер</button></div>
      <div class="rcp-tm"><div class="pp-l">Сколько минут</div><div class="rcp-chips">${[1, 3, 5, 10, 15, 20, 30, 45, 60].map((v) => `<button data-v="${v}">${v < 60 ? v : '1 ч'}</button>`).join('')}</div>
        <div class="pop-add"><input type="number" class="pmin" min="1" max="600" placeholder="Своё"><span class="tmp-u">мин</span></div></div>
      <p class="cs-hint">На виджете: нажми в середину — старт и пауза, ↺ — сбросить, значок слева — переключить режим.</p></div>`;
    const draw = () => {
      root.querySelectorAll('[data-m]').forEach((b) => b.classList.toggle('on', b.dataset.m === st.mode));
      root.querySelectorAll('[data-v]').forEach((b) => b.classList.toggle('on', +b.dataset.v === st.min));
      root.querySelector('.rcp-tm').style.display = st.mode === 'tm' ? '' : 'none';
    };
    root.querySelectorAll('[data-m]').forEach((b) => b.onclick = () => { apply({ mode: b.dataset.m }); draw(); });
    root.querySelectorAll('[data-v]').forEach((b) => b.onclick = () => { apply({ mode: 'tm', min: +b.dataset.v }); draw(); });
    const mi = root.querySelector('.pmin');
    mi.onchange = () => { const v = Math.max(1, Math.min(600, +mi.value || 0)); if (v) { apply({ mode: 'tm', min: v }); draw(); } };
    draw();
  }, { w: 480, h: 330 });
}

Widgets.ringclock = {
  mount(el, w, ctx) {
    const key = 'gd-rc-' + w.id;
    let st = lsGet(key, null) || { mode: 'sw', run: false, acc: 0, start: 0, min: 5, left: 300, end: 0 };
    const save = () => lsSet(key, st);
    let dots = '';
    for (let i = 0; i < 60; i++) {
      const a = (i * 6 - 90) * Math.PI / 180, big = i % 5 === 0, r = 88;
      dots += `<circle cx="${100 + r * Math.cos(a)}" cy="${100 + r * Math.sin(a)}" r="${big ? 3.4 : 2.2}" class="${big ? 'b' : ''}"/>`;
    }
    el.innerHTML = `<div class="rc rc2"><svg viewBox="0 0 200 200">${dots}</svg>
      <div class="rc-t"><b></b><span></span></div>
      <button class="rc-b rc-mode" title="Секундомер / таймер"></button><button class="rc-b rc-rs" title="Сбросить">↺</button></div>`;
    const cs = el.querySelectorAll('circle'), b = el.querySelector('.rc-t b'), sp = el.querySelector('.rc-t span'), rc = el.querySelector('.rc');
    const swMs = () => st.acc + (st.run ? Date.now() - st.start : 0);
    const tmLeft = () => (st.run ? Math.max(0, (st.end - Date.now()) / 1000) : st.left);
    let fast = 0;
    const tick = () => {
      if (st.mode === 'sw') {
        const ms = swMs(), sec = Math.floor(ms / 1000);
        const hasTime = ms > 0;
        cs.forEach((c, i) => c.classList.toggle('on', hasTime && i <= sec % 60));
        b.innerHTML = sec >= 3600 ? fmtClock(sec) : `${fmtClock(sec)}<small>,${Math.floor((ms % 1000) / 100)}</small>`;
        sp.textContent = st.run ? 'Секундомер' : hasTime ? 'Пауза' : 'Секундомер';
      } else {
        let left = tmLeft();
        if (st.run && left <= 0) { st.run = false; st.left = st.min * 60; save(); beep(); GD.anim(el.closest('.card'), 'a-ring', 1800); api.notify && api.notify('Таймер ⏰', `Прошло ${minLabel(st.min)}.`); left = st.left; }
        const f = left / (st.min * 60);
        cs.forEach((c, i) => c.classList.toggle('on', i < Math.ceil(f * 60)));
        b.textContent = fmtClock(Math.ceil(left));
        sp.textContent = st.run ? 'Таймер' : left < st.min * 60 ? 'Пауза' : `Таймер · ${minLabel(st.min)}`;
      }
      rc.classList.toggle('run', st.run);
      rc.classList.toggle('tm', st.mode === 'tm');
      el.querySelector('.rc-mode').innerHTML = st.mode === 'sw' ? '⏱' : '⏲';
    };
    // пока секундомер идёт — обновляем 10 раз в секунду, в покое — раз в секунду
    const loop = () => { clearTimeout(fast); if (!el.isConnected) return; tick(); if (st.run && st.mode === 'sw') fast = setTimeout(loop, 100); };
    const toggle = () => {
      if (st.mode === 'sw') { if (st.run) { st.acc += Date.now() - st.start; st.run = false; } else { st.start = Date.now(); st.run = true; } }
      else { if (st.run) { st.left = tmLeft(); st.run = false; } else { st.end = Date.now() + tmLeft() * 1000; st.run = true; } }
      save(); loop(); GD.anim(b, 'a-pop', 400);
    };
    const reset = () => { st.run = false; st.acc = 0; st.left = st.min * 60; save(); loop(); GD.anim(rc, 'a-spin', 600); };
    GD.tap(el.querySelector('.rc-t'), toggle, 200);
    GD.tap(el.querySelector('svg'), toggle, 200);
    el.querySelector('.rc-rs').onclick = (e) => { e.stopPropagation(); reset(); };
    el.querySelector('.rc-mode').onclick = (e) => { e.stopPropagation(); st.mode = st.mode === 'sw' ? 'tm' : 'sw'; st.run = false; save(); loop(); GD.anim(el.querySelector('.rc-t'), 'a-tick', 400); };
    loop();
    ctx.every(() => { if (!(st.run && st.mode === 'sw')) tick(); }, 1000);
    return {
      open() {
        rcPanel(w.id, st, (patch) => {
          if (patch.mode && patch.mode !== st.mode) { st.run = false; }
          Object.assign(st, patch);
          if (patch.min) { st.run = false; st.left = st.min * 60; }
          save(); loop();
        });
      },
    };
  },
};

/* ---------- Надпись (как «peace of mind» с Pinterest) ---------- */
Widgets.text = {
  mount(el, w) {
    const draw = (ww) => {
      const t = (ww.opts && ww.opts.text) || 'peace\nof mind';
      el.innerHTML = `<div class="tx">${t.split('\n').map((l, i) => `<div class="tx-l${i ? ' dim' : ''}">${GD.esc(l)}</div>`).join('')}</div>`;
    };
    draw(w);
    let last = w.opts && w.opts.text;
    return { update(nw) { const t = nw.opts && nw.opts.text; if (t !== last) { last = t; draw(nw); } } };
  },
};

/* ---------- День недели широкими буквами ---------- */
Widgets.dayname = {
  mount(el, w, ctx) {
    let cur = w;
    const tick = () => {
      const en = cur.opts && cur.opts.lang === 'en';
      const n = new Date(), loc = en ? 'en-US' : RU;
      const day = n.toLocaleDateString(loc, { weekday: 'long' }).toUpperCase();
      const date = n.toLocaleDateString(loc, { day: 'numeric', month: 'long', year: 'numeric' }).replace(' г.', '').toUpperCase();
      const time = n.toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' });
      el.innerHTML = `<div class="dn"><div class="dn-d">${day}</div><div class="dn-s">${date}  ·  ${time}</div></div>`;
      const d = el.querySelector('.dn-d');
      // подгоняем размер под ширину
      const fit = () => { let fs = cur.size === 'large' ? 64 : 46; d.style.fontSize = fs + 'px'; while (d.scrollWidth > el.clientWidth - 8 && fs > 18) { fs -= 2; d.style.fontSize = fs + 'px'; } };
      fit();
    };
    tick(); everyMinute(ctx, tick);
    return { update(nw) { cur = nw; tick(); } };
  },
};

/* ---------- Библиотека приложений: превью иконок, двойной клик — вся библиотека ---------- */
Widgets.folder = {
  mount(el, w, ctx) {
    let cur = w;
    const max = () => (cur.size === 'small' ? 4 : 8);
    const draw = async () => {
      let list = [];
      try { list = (await api.appsList()) || []; } catch (e) {}
      let recent = [];
      try { recent = JSON.parse(localStorage.getItem('gd-recent') || '[]'); } catch (e) {}
      const byId = new Map(list.map((a) => [a.id, a]));
      const pick = recent.map((id) => byId.get(id)).filter(Boolean);
      for (const a of list) { if (pick.length >= max()) break; if (!pick.includes(a)) pick.push(a); }
      const ic = (a) => a.icon ? `<img src="${GD.esc(a.icon)}" draggable="false">` : Icons.letterTile(a.name);
      const tiles = pick.slice(0, max()).map((a) => `<div class="fo-a" title="${GD.esc(a.name)}">${ic(a)}<span>${GD.esc(a.name)}</span></div>`).join('');
      el.innerHTML = `<div class="fo lib-w"><div class="fo-g ${cur.size}">${tiles || '<div class="fo-empty">Собираю приложения…</div>'}</div>
        <div class="fo-cap"><svg width="12" height="12" viewBox="0 0 12 12"><rect x="0" y="0" width="5" height="5" rx="1.4" fill="currentColor"/><rect x="7" y="0" width="5" height="5" rx="1.4" fill="currentColor"/><rect x="0" y="7" width="5" height="5" rx="1.4" fill="currentColor"/><rect x="7" y="7" width="5" height="5" rx="1.4" fill="currentColor"/></svg>Все приложения${list.length && cur.size !== 'small' ? ' · ' + list.length : ''}</div></div>`;
    };
    draw();
    ctx.every(draw, 60000);
    return {
      update(nw) { if (nw.size !== cur.size) { cur = nw; draw(); } },
      open() { const f = el.querySelector('.fo'); if (f) { f.classList.add('tap'); setTimeout(() => f.classList.remove('tap'), 250); } api.libraryOpen(); },
    };
  },
};
