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

  /* Значки GlassDesk — одна семья: спокойный тёмный или ледяной тон, белый рисунок, одинаковая толщина линий */
  function app(kind) {
    const id = u();
    const G = (d, w = 5.5) => `<g fill="none" stroke="#fff" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round">${d}</g>`;
    switch (kind) {
      case 'files': return tile(id, '#8fc4ea', '#3f7fb8',
        `<path d="M24 36a6 6 0 0 1 6-6h12.500l6.500 7H70a6 6 0 0 1 6 6v5H24z" fill="#fff" opacity=".55"/><rect x="22" y="43" width="56" height="31" rx="6.500" fill="#fff"/>`);
      case 'settings': return '<img src="../assets/icon.png" alt="" draggable="false">'; // сам GlassDesk
      case 'wsettings': return tile(id, '#5d6b7c', '#2a3340', G('<path d="M26 36h26M68 36h6M26 64h6M48 64h26"/><circle cx="60" cy="36" r="7.500"/><circle cx="40" cy="64" r="7.500"/>'));
      case 'trash': return tile(id, '#5d6b7c', '#2a3340', G('<path d="M28 35h44M43 35v-7h14v7M34 35l3 38h26l3-38M45.500 46v16M54.500 46v16"/>', 5));
      case 'library': return tile(id, '#3b4654', '#1a212b',
        [[27, 27], [53, 27], [27, 53], [53, 53]].map(([x, y], i) => `<rect x="${x}" y="${y}" width="20" height="20" rx="6" fill="${i === 0 ? '#badcf5' : '#fff'}" fill-opacity="${[1, .92, .92, .5][i]}"/>`).join(''));
      case 'add': return tile(id, 'rgba(255,255,255,.35)', 'rgba(255,255,255,.12)', G('<path d="M50 32v36M32 50h36"/>', 7));
      default: return tile(id, '#5d6b7c', '#2a3340', `<text x="50" y="64" text-anchor="middle" font-size="44" font-family="Inter,Segoe UI" font-weight="700" fill="#fff">${(kind || '?')[0].toUpperCase()}</text>`);
    }
  }

  function letterTile(name) {
    const colors = [['#6f86a3', '#3d4f69'], ['#7f8fb8', '#48547e'], ['#6fa3a3', '#36605f'], ['#a38bb0', '#5f4a70'], ['#b0908b', '#6d4f4b'], ['#8fa07c', '#526142']];
    let h = 0; for (const ch of name || '') h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    const [a, b] = colors[h % colors.length];
    const id = u();
    return tile(id, a, b, `<text x="50" y="66" text-anchor="middle" font-size="46" font-family="Inter,Segoe UI" font-weight="700" fill="#fff">${GD.esc((name || '?')[0].toUpperCase())}</text>`);
  }

  /* Единый набор тонких значков для всей программы */
  const LINES = {
    // Lucide, see assets/gallery/lucide.txt
    microphone: "<g fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke-width=\"1.7\"><path d=\"M12 19v3m7-12v2a7 7 0 0 1-14 0v-2\"/><rect width=\"6\" height=\"13\" x=\"9\" y=\"2\" rx=\"3\"/></g>",
    micOff: "<g fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke-width=\"1.7\"><path d=\"M12 19v3m3-12.66V5a3 3 0 0 0-5.68-1.33m7.63 13.28A7 7 0 0 1 5 12v-2m13.89 3.23A7 7 0 0 0 19 12v-2M2 2l20 20\"/><path d=\"M9 9v3a3 3 0 0 0 5.12 2.12\"/></g>",
    headset: "<path fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke-width=\"1.7\" d=\"M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3\"/>",
    up: "<path fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke-width=\"1.7\" d=\"m18 15l-6-6l-6 6\"/>",
    layers: "<g fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke-width=\"1.7\"><path d=\"M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z\"/><path d=\"M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12\"/><path d=\"M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17\"/></g>",
    screen: "<g fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke-width=\"1.7\"><rect width=\"20\" height=\"14\" x=\"2\" y=\"3\" rx=\"2\"/><path d=\"M8 21h8m-4-4v4\"/></g>",
    clipboard: "<g fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke-width=\"1.7\"><rect width=\"8\" height=\"4\" x=\"8\" y=\"2\" rx=\"1\" ry=\"1\"/><path d=\"M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2\"/></g>",
    terminal: "<path fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke-width=\"1.7\" d=\"M12 19h8M4 17l6-6l-6-6\"/>",
    activity: "<path fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke-width=\"1.7\" d=\"M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2\"/>",
    mixer: "<path fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke-width=\"1.7\" d=\"M10 5H3m9 14H3M14 3v4m2 10v4m5-9h-9m9 7h-5m5-14h-7m-6 5v4m0-2H3\"/>",
    top: "<g fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke-width=\"1.7\"><rect width=\"18\" height=\"18\" x=\"3\" y=\"3\" rx=\"2\"/><path d=\"M3 9h18\"/></g>",
    grid: "<g fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke-width=\"1.7\"><rect width=\"7\" height=\"7\" x=\"3\" y=\"3\" rx=\"1\"/><rect width=\"7\" height=\"7\" x=\"14\" y=\"3\" rx=\"1\"/><rect width=\"7\" height=\"7\" x=\"14\" y=\"14\" rx=\"1\"/><rect width=\"7\" height=\"7\" x=\"3\" y=\"14\" rx=\"1\"/></g>",
    previous: "<path fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke-width=\"1.7\" d=\"m15 18l-6-6l6-6\"/>",
    next: "<path fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke-width=\"1.7\" d=\"m9 18l6-6l-6-6\"/>",
    cursor: "<path fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke-width=\"1.7\" d=\"M13.97 15.76a3 3 0 0 1 1.8-1.8l5.71-2.08a1 1 0 0 0-.1-1.8l-17-7a1 1 0 0 0-1.3 1.3l7 17a1 1 0 0 0 1.86-.04z\"/>",
    windowIcon: "<g fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke-width=\"1.7\"><rect width=\"20\" height=\"16\" x=\"2\" y=\"4\" rx=\"2\"/><path d=\"M14 4v4m4-4v4M2 8h20\"/></g>",
    chosen: "<g fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke-width=\"1.7\"><circle cx=\"12\" cy=\"12\" r=\"10\"/><path d=\"m16 9l-5.5 5.5L8 12\"/></g>",
    palette: "<g fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke-width=\"1.7\"><path d=\"M12 22a1 1 0 0 1 0-20a10 9 0 0 1 10 9a5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8z\"/><circle cx=\"13.5\" cy=\"6.5\" r=\".5\" fill=\"currentColor\"/><circle cx=\"17.5\" cy=\"10.5\" r=\".5\" fill=\"currentColor\"/><circle cx=\"6.5\" cy=\"12.5\" r=\".5\" fill=\"currentColor\"/><circle cx=\"8.5\" cy=\"7.5\" r=\".5\" fill=\"currentColor\"/></g>",
    menuSettings: "<g fill=\"none\" stroke=\"currentColor\" stroke-linecap=\"round\" stroke-linejoin=\"round\" stroke-width=\"1.7\"><path d=\"M14 17H5M19 7h-9\"/><circle cx=\"17\" cy=\"17\" r=\"3\"/><circle cx=\"7\" cy=\"7\" r=\"3\"/></g>",
    wifi1: '<path d="M3.800 9.800a12 12 0 0 1 16.400 0M6.700 13a7.700 7.700 0 0 1 10.600 0" opacity=".3"/><path d="M9.600 16.100a3.500 3.500 0 0 1 4.800 0"/><path d="M12 19h.01" stroke-width="2.600"/>',
    wifi2: '<path d="M3.800 9.800a12 12 0 0 1 16.400 0" opacity=".3"/><path d="M6.700 13a7.700 7.700 0 0 1 10.600 0M9.600 16.100a3.500 3.500 0 0 1 4.800 0"/><path d="M12 19h.01" stroke-width="2.600"/>',
    head: '<path d="M4.500 15v-3a7.500 7.500 0 0 1 15 0v3"/><rect x="3.500" y="13.500" width="4" height="6.500" rx="1.800"/><rect x="16.500" y="13.500" width="4" height="6.500" rx="1.800"/>',
    crop: '<path d="M7 3v14h14M3 7h14v14"/>',
    leaf: '<path d="M5.500 18.500C3.500 10 9 4.500 19.500 4.500c.6 10-4.500 15.500-12 13.500"/><path d="M4.500 20.500c2-5 5-8 9.500-10.500"/>',
    moon: '<path d="M19.500 14.200A8 8 0 0 1 9.800 4.500a8 8 0 1 0 9.700 9.700z"/>',
    vol0: '<path d="M4 9.6h3l4.6-3.8v12.4L7 14.400H4z"/><path d="m15.500 10 4 4M19.500 10l-4 4"/>',
    vol1: '<path d="M4 9.6h3l4.6-3.8v12.4L7 14.400H4z"/><path d="M14.800 9.700a3.300 3.300 0 0 1 0 4.600"/>',
    vol2: '<path d="M4 9.6h3l4.6-3.8v12.4L7 14.400H4z"/><path d="M14.800 9.700a3.300 3.300 0 0 1 0 4.600M17.300 7.300a6.700 6.700 0 0 1 0 9.400"/>',
    bt: '<path d="m7 8 10 8-5 4V4l5 4L7 16"/>',
    wifi: '<path d="M3.800 9.800a12 12 0 0 1 16.400 0M6.700 13a7.700 7.700 0 0 1 10.600 0M9.600 16.100a3.500 3.500 0 0 1 4.800 0"/><path d="M12 19h.01" stroke-width="2.600"/>',
    wifi0: '<path d="M3.800 9.800a12 12 0 0 1 16.400 0M6.700 13a7.700 7.700 0 0 1 10.600 0M9.600 16.100a3.500 3.500 0 0 1 4.800 0" opacity=".45"/><path d="m4.500 4.500 15 15"/>',
    lan: '<rect x="4" y="5" width="16" height="11" rx="2.200"/><path d="M12 16v3.500M8.500 19.500h7"/>',
    bell: '<path d="M6.500 16.500V11a5.500 5.500 0 0 1 11 0v5.500l1.500 1.500H5z"/><path d="M10.300 20.500h3.400"/>',
    tray: '<rect x="4" y="5" width="16" height="14" rx="2.600"/><path d="M4 14.500h16M14.500 16.800h2.500"/>',
    bar: '<rect x="3.500" y="5" width="17" height="14" rx="2.500"/><path d="M3.500 9h17M16 7h1.500"/>',
    home: '<path d="M4 11.2 12 4.5l8 6.7V19a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19z"/><path d="M9.5 20.5v-6h5v6"/>',
    widgets: '<rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="16" height="7" rx="2"/>',
    glass: '<path d="M12 3.8c3.4 4.1 5.8 7.1 5.8 10.2a5.8 5.8 0 0 1-11.6 0c0-3.1 2.4-6.1 5.8-10.2z"/><path d="M9.2 14.4a2.9 2.9 0 0 0 2.4 2.7"/>',
    wallpaper: '<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><circle cx="8.6" cy="9.8" r="1.5"/><path d="m4 17 5-4.6 3.6 3.2 3-2.6 4.9 4"/>',
    dock: '<rect x="3" y="13" width="18" height="6.5" rx="2.4"/><path d="M7 16.2h.01M12 16.2h.01M17 16.2h.01" stroke-width="2.4"/><path d="M12 4.5v5M9.8 7.4 12 9.5l2.2-2.1"/>',
    snow: '<path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9"/><path d="m9.7 4.6 2.3 2 2.3-2M9.7 19.4l2.3-2 2.3 2M4.6 11l2.9-1L6.9 7M17.1 17l-.6-3 2.9-1M4.6 13l2.9 1-.6 3M17.1 7l-.6 3 2.9 1"/>',
    pointer: '<path d="M4 3l4 17 4-7 8-3z"/>',
    packs: '<rect x="3" y="3" width="7" height="7" rx="2"/><circle cx="17.5" cy="6.5" r="3.5"/><rect x="14" y="14" width="7" height="7" rx="2"/><path d="M6.5 13l4 7h-8z"/>',
    system: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.1"/><circle cx="9" cy="17" r="2.1"/>',
    search: '<circle cx="10.8" cy="10.8" r="6"/><path d="m15.4 15.4 4.4 4.4"/>',
    sidebar: '<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><path d="M9.5 5v14"/>',
    clock: '<circle cx="12" cy="12" r="8.2"/><path d="M12 7.4V12l3 2"/>',
    analog: '<circle cx="12" cy="12" r="8.2"/><path d="M12 7v5l-2.8 2.4M12 3.8v1M12 19.2v1M3.8 12h1M19.2 12h1"/>',
    calendar: '<rect x="4" y="5.2" width="16" height="14.8" rx="2.6"/><path d="M4 9.8h16M8.4 3.6v3M15.6 3.6v3"/>',
    weather: '<path d="M7.2 18.6h9.2a3.9 3.9 0 0 0 .6-7.7 5.6 5.6 0 0 0-10.7-1 4.4 4.4 0 0 0 .9 8.7z"/>',
    notes: '<path d="M6.5 4h11A1.5 1.5 0 0 1 19 5.5V15l-5 5H6.5A1.5 1.5 0 0 1 5 18.5v-13A1.5 1.5 0 0 1 6.5 4z"/><path d="M8.6 8.6h6.8M8.6 12.2h4.4M14 20v-5h5"/>',
    todo: '<circle cx="12" cy="12" r="8.2"/><path d="m8.5 12.3 2.4 2.4 4.7-5"/>',
    photo: '<rect x="4" y="4.5" width="16" height="15" rx="2.6"/><circle cx="9" cy="9.4" r="1.4"/><path d="m4.6 17 4.7-4.4 3.3 3 2.6-2.2 4.3 3.7"/>',
    countdown: '<path d="M7 3.8h10M7 20.2h10M8 3.8c0 4 4 5 4 8.2 0-3.2 4-4.2 4-8.2M8 20.2c0-4 4-5 4-8.2 0 3.2 4 4.2 4 8.2"/>',
    music: '<path d="M9.4 17.4V6.2l9.2-1.9v11"/><circle cx="7" cy="17.4" r="2.4"/><circle cx="16.2" cy="15.3" r="2.4"/>',
    text: '<path d="M5 7V5h14v2M12 5v14M9.4 19h5.2"/>',
    pomodoro: '<circle cx="12" cy="13.4" r="7"/><path d="M12 9.6v3.8l2.4 1.5M9.6 3.6h4.8"/>',
    ringclock: '<circle cx="12" cy="12" r="8" stroke-dasharray="1.2 2.95" stroke-width="2.2"/><path d="M12 8.6V12l2.2 1.4"/>',
    dayname: '<path d="M4 7.5h16M4 12h10M4 16.5h13"/>',
    folder: '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M8.6 8.6h.01M15.4 8.6h.01M8.6 15.4h.01M15.4 15.4h.01" stroke-width="3"/>',
    ball: '<circle cx="12" cy="14" r="6.6"/><path d="M6.4 11.2a5.8 5.8 0 0 1 11.2 0z"/><circle cx="12" cy="4.2" r="1.3"/><path d="M10 14.6h.01M14 14.600h.01" stroke-width="2.200"/>',
    dust: '<path d="M7 8h.01M13 5h.01M18 10h.01M10 13h.01M15.500 16h.01M6 18h.01" stroke-width="2.800"/>',
    comet: '<path d="M19 5 11 13M20 11l-5 5M13 4 8 9"/><circle cx="7.500" cy="16.500" r="2.600"/>',
    rain: '<path d="M7.2 14.6h9.2a3.6 3.6 0 0 0 .6-7.1 5.4 5.4 0 0 0-10.4-.9 4 4 0 0 0 .6 8z"/><path d="m8.6 17.6-.9 2.4M12.6 17.6l-.9 2.4M16.6 17.6l-.9 2.4"/>',
    fog: '<path d="M4 8.5h12M7 12h13M4 15.5h9M16 15.5h4"/>',
    stars: '<path d="m11 4 1.7 4.7 4.8 1.7-4.8 1.7L11 16.8l-1.7-4.7-4.8-1.7 4.8-1.7zM18.4 15.6l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/>',
    aurora: '<path d="M4 18c2-7 3.4-11 5-11s1.4 7 3 7 1.8-9 3.6-9S18.600 11 20 18"/>',
    sun: '<circle cx="12" cy="12" r="3.8"/><path d="M12 3.6v2M12 18.400v2M3.600 12h2M18.400 12h2M6 6l1.400 1.400M16.600 16.600 18 18M6 18l1.400-1.400M16.600 7.400 18 6"/>',
    chev: '<path d="m9.500 6 6 6-6 6"/>',
    back: '<path d="m14.500 6-6 6 6 6"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    check: '<path d="m5.500 12.500 4.200 4.200L18.500 7.500"/>',
    close: '<path d="M6.500 6.500l11 11M17.500 6.500l-11 11"/>',
    expand: '<path d="M14 4.500h5.500V10M10 19.500H4.500V14M19 5l-5.500 5.500M5 19l5.500-5.500"/>',
    edit: '<path d="M4.500 19.500l1-4L16 5a2 2 0 0 1 3 3L8.500 18.500z"/>',
    trash: '<path d="M5 7h14M10 7V4.500h4V7M7 7l.8 12.500h8.400L17 7"/>',
    refresh: '<path d="M19 6v4.500h-4.500M5 18v-4.500h4.500"/><path d="M18.600 10.500A7 7 0 0 0 6.400 8M5.400 13.500A7 7 0 0 0 17.600 16"/>',
    key: '<rect x="3.500" y="7" width="17" height="10.500" rx="2.400"/><path d="M7 10.500h.01M10.300 10.500h.01M13.700 10.500h.01M17 10.500h.01M8.500 14h7"/>',
    power: '<path d="M12 4v7.500"/><path d="M7.400 7a7 7 0 1 0 9.200 0"/>',
    play: '<path d="M8 5.500v13l10.500-6.500z"/>'
  };
  const line = (n, s = 18) => `<svg class="li" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${LINES[n] || ''}</svg>`;

  return { weather, wmo, app, letterTile, line };
})();
