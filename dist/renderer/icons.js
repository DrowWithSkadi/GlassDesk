/* Иконки: погода и встроенные значки дока (все нарисованы с нуля) */
const Icons = (() => {
  let n = 0;
  const u = () => 'i' + (++n) + Math.random().toString(36).slice(2, 5);

  const cloudPath = 'M19 50h29a11 11 0 0 0 1.6-21.9A15 15 0 0 0 21 25.5 12.3 12.3 0 0 0 19 50z';

  function sun(id, cx = 32, cy = 32, r = 13) {
    return `<defs><radialGradient id="${id}s" cx="40%" cy="35%" r="70%"><stop offset="0" stop-color="#fff6a8"/><stop offset=".55" stop-color="#ffd23a"/><stop offset="1" stop-color="#ff9f0a"/></radialGradient></defs>
      <circle cx="${cx}" cy="${cy}" r="${r + 5}" fill="#ffcc33" opacity=".22"/>
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#${id}s)"/>`;
  }
  function moon(id, cx = 32, cy = 30, r = 13) {
    return `<defs><linearGradient id="${id}m" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fffbe6"/><stop offset="1" stop-color="#d8d2b8"/></linearGradient>
      <mask id="${id}mm"><rect width="64" height="64" fill="#fff"/><circle cx="${cx + 8}" cy="${cy - 6}" r="${r}" fill="#000"/></mask></defs>
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="url(#${id}m)" mask="url(#${id}mm)"/>`;
  }
  function cloud(id, dark, dx = 0, dy = 0, s = 1) {
    const a = dark ? '#c9ced8' : '#ffffff', b = dark ? '#8f96a3' : '#d9dee8';
    return `<defs><linearGradient id="${id}c" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs>
      <path transform="translate(${dx} ${dy}) scale(${s})" d="${cloudPath}" fill="url(#${id}c)"/>`;
  }
  function drops(color = '#4fb4ff') {
    return [[22, 55], [32, 57], [42, 55]].map(([x, y]) => `<path d="M${x} ${y}l-2.6 6" stroke="${color}" stroke-width="3.2" stroke-linecap="round"/>`).join('');
  }
  function flakes() {
    return [[22, 56], [32, 59], [42, 56]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.6" fill="#fff"/>`).join('');
  }

  function weather(kind, day = true) {
    const id = u();
    let body = '';
    switch (kind) {
      case 'clear': body = day ? sun(id) : moon(id); break;
      case 'partly': body = (day ? sun(id, 24, 24, 11) : moon(id, 26, 24, 11)) + cloud(id, false, 4, 4, 0.92); break;
      case 'cloudy': body = cloud(id + 'b', true, -6, -6, 0.75) + cloud(id, false, 2, 2, 0.95); break;
      case 'fog': body = cloud(id, true, 0, -6, 0.9) + [44, 50, 56].map((y, i) => `<rect x="${12 + i * 3}" y="${y}" width="${38 - i * 6}" height="3.4" rx="1.7" fill="#d6dbe4" opacity=".9"/>`).join(''); break;
      case 'rain': body = cloud(id, true, 0, -6) + drops(); break;
      case 'snow': body = cloud(id, false, 0, -6) + flakes(); break;
      case 'thunder': body = cloud(id, true, 0, -8) + `<path d="M34 42l-8 12h6l-3 9 10-13h-6l3-8z" fill="#ffd60a"/>`; break;
      default: body = cloud(id, false);
    }
    return `<svg viewBox="0 0 64 64" class="wx-ic">${body}</svg>`;
  }

  // WMO-коды Open-Meteo -> вид + подпись
  function wmo(code) {
    if (code === 0) return ['clear', 'Ясно'];
    if (code === 1) return ['partly', 'Преим. ясно'];
    if (code === 2) return ['partly', 'Переменная облачность'];
    if (code === 3) return ['cloudy', 'Пасмурно'];
    if (code === 45 || code === 48) return ['fog', 'Туман'];
    if (code >= 51 && code <= 57) return ['rain', 'Морось'];
    if (code >= 61 && code <= 67) return ['rain', 'Дождь'];
    if (code >= 71 && code <= 77) return ['snow', 'Снег'];
    if (code >= 80 && code <= 82) return ['rain', 'Ливень'];
    if (code === 85 || code === 86) return ['snow', 'Снегопад'];
    if (code >= 95) return ['thunder', 'Гроза'];
    return ['cloudy', '—'];
  }

  function gear(cx, cy, ro, ri, teeth) {
    let d = '';
    const steps = teeth * 4;
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2;
      const r = (i % 4 < 2) ? ro : ri;
      d += (i ? 'L' : 'M') + (cx + r * Math.cos(a)).toFixed(2) + ' ' + (cy + r * Math.sin(a)).toFixed(2);
    }
    return d + 'Z';
  }

  function tile(id, c1, c2, inner) {
    return `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg"><defs>
      <linearGradient id="${id}g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient>
      <linearGradient id="${id}h" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/></linearGradient></defs>
      <rect x="2" y="2" width="96" height="96" rx="23" fill="url(#${id}g)"/>
      ${inner}
      <rect x="2.5" y="2.5" width="95" height="95" rx="22.5" fill="none" stroke="url(#${id}h)" stroke-width="1.4"/></svg>`;
  }

  function app(kind) {
    const id = u();
    switch (kind) {
      case 'files': return tile(id, '#5ac8fa', '#0a6cff',
        `<path d="M22 34a6 6 0 0 1 6-6h14l6 6h24a6 6 0 0 1 6 6v28a6 6 0 0 1-6 6H28a6 6 0 0 1-6-6z" fill="#fff" opacity=".35"/>
         <path d="M22 42a6 6 0 0 1 6-6h44a6 6 0 0 1 6 6v26a6 6 0 0 1-6 6H28a6 6 0 0 1-6-6z" fill="#fff"/>`);
      case 'settings': return tile(id, '#a1a1aa', '#52525b',
        `<path d="${gear(50, 50, 30, 25, 12)}" fill="#e4e4e7"/><circle cx="50" cy="50" r="18" fill="#71717a"/><circle cx="50" cy="50" r="10" fill="#e4e4e7"/>`);
      case 'wsettings': return tile(id, '#64748b', '#1e293b',
        `<path d="${gear(50, 50, 28, 23, 10)}" fill="none" stroke="#fff" stroke-width="5" stroke-linejoin="round"/><circle cx="50" cy="50" r="9" fill="none" stroke="#fff" stroke-width="5"/>`);
      case 'trash': return `<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg"><defs>
          <linearGradient id="${id}t" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset=".5" stop-color="#fff" stop-opacity=".22"/><stop offset="1" stop-color="#fff" stop-opacity=".5"/></linearGradient></defs>
          <path d="M24 26h52l-5 62a6 6 0 0 1-6 5H35a6 6 0 0 1-6-5z" fill="url(#${id}t)" stroke="#fff" stroke-opacity=".85" stroke-width="2"/>
          <rect x="20" y="16" width="60" height="9" rx="4.5" fill="#fff" fill-opacity=".8"/>
          <path d="M40 38v44M50 38v44M60 38v44" stroke="#fff" stroke-opacity=".7" stroke-width="2.5" stroke-linecap="round"/></svg>`;
      case 'library': return tile(id, '#3a3a40', '#1c1c20',
        `<rect x="22" y="22" width="24" height="24" rx="7" fill="#ff9f0a"/><rect x="54" y="22" width="24" height="24" rx="7" fill="#30d158"/>
         <rect x="22" y="54" width="24" height="24" rx="7" fill="#0a84ff"/><rect x="54" y="54" width="24" height="24" rx="7" fill="#ff375f"/>`);
      case 'add': return tile(id, 'rgba(255,255,255,.35)', 'rgba(255,255,255,.12)', `<path d="M50 30v40M30 50h40" stroke="#fff" stroke-width="7" stroke-linecap="round"/>`);
      default: return tile(id, '#8e8e93', '#48484a', `<text x="50" y="64" text-anchor="middle" font-size="44" font-family="Inter,Segoe UI" font-weight="700" fill="#fff">${(kind || '?')[0].toUpperCase()}</text>`);
    }
  }

  function letterTile(name) {
    const colors = [['#ff6b6b', '#c92a2a'], ['#ffa94d', '#e8590c'], ['#69db7c', '#2b8a3e'], ['#4dabf7', '#1864ab'], ['#b197fc', '#6741d9'], ['#f783ac', '#c2255c']];
    let h = 0; for (const ch of name || '') h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    const [a, b] = colors[h % colors.length];
    const id = u();
    return tile(id, a, b, `<text x="50" y="66" text-anchor="middle" font-size="46" font-family="Inter,Segoe UI" font-weight="700" fill="#fff">${GD.esc((name || '?')[0].toUpperCase())}</text>`);
  }

  return { weather, wmo, app, letterTile };
})();
