// Начальные настройки, размеры и список виджетов (то же, что было в defaults.js)
use serde_json::{json, Value};
use std::path::Path;

pub const GAP: i64 = 24;

pub fn sizes() -> Value {
    json!({ "small": [170, 170], "medium": [364, 170], "large": [364, 364], "xl": [752, 364] })
}

pub fn size_of(size: &str) -> (i64, i64) {
    match size {
        "medium" => (364, 170),
        "large" => (364, 364),
        "xl" => (752, 364),
        _ => (170, 170),
    }
}

pub fn types() -> Value {
    json!({
        "clock":     { "name": "Часы",            "sizes": ["small", "medium"] },
        "analog":    { "name": "Аналоговые часы", "sizes": ["small"] },
        "calendar":  { "name": "Календарь",       "sizes": ["small", "medium", "large"] },
        "weather":   { "name": "Погода",          "sizes": ["small", "medium", "large"] },
        "notes":     { "name": "Заметки",         "sizes": ["small", "medium", "large"] },
        "todo":      { "name": "Задачи",          "sizes": ["small", "medium", "large"] },
        "photo":     { "name": "Фото",            "sizes": ["small", "medium", "large", "xl"] },
        "countdown": { "name": "Обратный отсчёт", "sizes": ["small", "medium"] },
        "music":     { "name": "Сейчас играет",   "sizes": ["small", "medium"] },
        "text":      { "name": "Надпись",         "sizes": ["small", "medium", "large"] },
        "pomodoro":  { "name": "Таймеры",         "sizes": ["small", "medium"] },
        "ringclock": { "name": "Таймер и секундомер", "sizes": ["small"] },
        "dayname":   { "name": "День недели",     "sizes": ["medium", "large"] },
        "folder":    { "name": "Библиотека",           "sizes": ["small", "medium"] }
    })
}

pub fn presets() -> Value {
    json!({
        "apple":   { "name": "Чистое",     "style": "clear", "lens": "edge", "blur": 0, "refraction": 50, "tint": 0, "shine": 55, "saturation": 108, "radius": 18, "noise": 0, "glare": 0, "shade": 22 },
        "atmo":    { "name": "Атмосфера", "style": "dark", "lens": "full",  "blur": 26, "refraction": 18, "tint": 26, "shine": 38,  "saturation": 110, "radius": 22, "noise": 14, "glare": 12 },
        "window":  { "name": "Окно",      "style": "clear", "lens": "full", "blur": 1,  "refraction": 70, "tint": 0,  "shine": 85,  "saturation": 110, "radius": 18, "noise": 0,  "glare": 60, "shade": 8 },
        "liquid":  { "name": "Жидкое",    "style": "clear", "lens": "full", "blur": 12, "refraction": 60, "tint": 12, "shine": 80,  "saturation": 170, "radius": 28, "noise": 0,  "glare": 45 },
        "hybrid":  { "name": "Гибрид",    "style": "dark", "lens": "full",  "blur": 22, "refraction": 40, "tint": 8,  "shine": 60,  "saturation": 150, "radius": 24, "noise": 30, "glare": 30 },
        "acrylic": { "name": "Акрил",     "style": "dark", "lens": "full",  "blur": 34, "refraction": 6,  "tint": 16, "shine": 28,  "saturation": 130, "radius": 12, "noise": 60, "glare": 8 },
        "night":   { "name": "Ночь",      "style": "dark", "lens": "full",  "blur": 26, "refraction": 30, "tint": 42, "shine": 40,  "saturation": 120, "radius": 26, "noise": 20, "glare": 25 },
        "fog":     { "name": "Туман",     "style": "light", "lens": "full", "blur": 30, "refraction": 25, "tint": 0,  "shine": 45,  "saturation": 70,  "radius": 26, "noise": 25, "glare": 15 }
    })
}

static mut SEQ: u64 = 0;
pub fn uid(prefix: &str) -> String {
    let t = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    let n = unsafe { SEQ += 1; SEQ };
    format!("{}{:x}{:x}{:x}", prefix, t, n, (t as u64).wrapping_mul(2654435761) % 4096)
}

fn next_new_year() -> String {
    // год берём из системного времени (без лишних зависимостей): 1970 + секунды / средний год
    let secs = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    let year = 1970 + (secs as f64 / 31_556_952.0) as i64;
    format!("{}-01-01T00:00", year + 1)
}

fn env(k: &str) -> String { std::env::var(k).unwrap_or_default() }

pub fn detect_apps() -> Vec<Value> {
    let p = { let v = env("ProgramFiles"); if v.is_empty() { "C:\\Program Files".into() } else { v } };
    let p86 = { let v = env("ProgramFiles(x86)"); if v.is_empty() { "C:\\Program Files (x86)".into() } else { v } };
    let la = env("LOCALAPPDATA");
    let ra = env("APPDATA");
    let cands: Vec<(&str, Vec<String>, Option<Vec<&str>>, Option<&str>)> = vec![
        ("Chrome", vec![format!("{p}\\Google\\Chrome\\Application\\chrome.exe"), format!("{p86}\\Google\\Chrome\\Application\\chrome.exe"), format!("{la}\\Google\\Chrome\\Application\\chrome.exe")], None, None),
        ("Edge", vec![format!("{p86}\\Microsoft\\Edge\\Application\\msedge.exe"), format!("{p}\\Microsoft\\Edge\\Application\\msedge.exe")], None, Some("Chrome")),
        ("Telegram", vec![format!("{ra}\\Telegram Desktop\\Telegram.exe")], None, None),
        ("Discord", vec![format!("{la}\\Discord\\Update.exe")], Some(vec!["--processStart", "Discord.exe"]), None),
        ("Steam", vec![format!("{p86}\\Steam\\steam.exe"), format!("{p}\\Steam\\steam.exe")], None, None),
        ("Spotify", vec![format!("{ra}\\Spotify\\Spotify.exe")], None, None),
        ("VS Code", vec![format!("{la}\\Programs\\Microsoft VS Code\\Code.exe"), format!("{p}\\Microsoft VS Code\\Code.exe")], None, None),
    ];
    let mut out = vec![];
    let mut names: Vec<&str> = vec![];
    for (name, paths, args, if_missing) in cands {
        if let Some(m) = if_missing { if names.contains(&m) { continue; } }
        if let Some(path) = paths.iter().find(|x| !x.starts_with('\\') && Path::new(x).exists()) {
            names.push(name);
            out.push(json!({ "id": uid("a"), "name": name, "path": path, "args": args, "icon": null }));
        }
    }
    out
}

/// wa = рабочая область экрана в логических пикселях (x, y, w, h)
pub fn default_config(wa: (i64, i64, i64, i64)) -> Value {
    let (wx, wy, ww, _wh) = wa;
    let (l, t, r) = (wx + 48, wy + 48, wx + ww - 48);
    let (s, m, h) = (170i64, 364i64, 170i64);
    let c = wx + ww / 2;
    let mut glass = presets()["apple"].clone();
    glass.as_object_mut().unwrap().remove("name");
    glass["preset"] = json!("apple");
    let mut items = vec![json!({ "id": "lib", "name": "Библиотека приложений", "builtin": "library" }), json!({ "id": "files", "name": "Проводник", "builtin": "files" })];
    items.extend(detect_apps());
    items.push(json!({ "id": "wset", "name": "Параметры Windows", "path": "ms-settings:", "builtin": "wsettings" }));
    items.push(json!({ "id": "gd", "name": "GlassDesk", "builtin": "settings" }));
    json!({
        "schema": 9,
        "widgets": [
            { "id": uid("w"), "type": "calendar", "size": "large", "x": l, "y": t + h + GAP, "opts": {} },
            { "id": uid("w"), "type": "photo", "size": "medium", "x": l, "y": t + h + GAP + 364 + GAP, "opts": { "files": [] } },
            { "id": uid("w"), "type": "countdown", "size": "medium", "x": l + m + GAP, "y": t + h + GAP + 364 + GAP, "opts": { "events": [{ "id": uid("c"), "title": "Новый год", "date": next_new_year() }], "style": "flip" } },
            { "id": uid("w"), "type": "dayname", "size": "medium", "x": c - 182, "y": t, "opts": { "bare": true } },
            { "id": uid("w"), "type": "music", "size": "medium", "x": r - m, "y": t, "opts": { "style": "cover" } },
            { "id": uid("w"), "type": "notes", "size": "medium", "x": r - m, "y": t + h + GAP, "opts": { "notes": [{ "id": uid("n"), "title": "", "text": "", "updated": 0 }], "cur": 0 } },
            { "id": uid("w"), "type": "todo", "size": "medium", "x": r - m, "y": t + 2 * (h + GAP), "opts": { "items": [] } },
            { "id": uid("w"), "type": "pomodoro", "size": "small", "x": r - m, "y": t + 3 * (h + GAP), "opts": { "timers": [{ "id": uid("t"), "name": "Таймер 1", "min": 25 }, { "id": uid("t"), "name": "Таймер 2", "min": 5 }] } },
            { "id": uid("w"), "type": "weather", "size": "small", "x": r - s, "y": t + 3 * (h + GAP), "opts": {} }
        ],
        "glass": glass,
        "events": [],
        "wallpaper": { "mode": "system", "file": null },
        "dock": { "style":"glass", "enabled": true, "size": 54, "magnify": 1.4, "mode": "smart", "showTrash": true, "items": items },
        "effects": { "tilt": false, "light": true, "appear": true, "jiggle": true, "snow": false, "snowAmount": 40, "snowSettle": true, "snowman": true,
                     "rain": false, "rainAmount": 50, "fog": false, "fogAmount": 45, "stars": false, "starsAmount": 50, "shooting": false, "shootingAmount": 50,
                     "aurora": false, "auroraAmount": 55, "rays": false, "raysAmount": 50, "dust": false, "dustAmount": 50 },
        "look": { "accent": "ice" },
        "iconPack": "original", "pointerPack": "system", "pointerSize":40, "scrollSpeed":"200", "customIcons": {},
        "dockAnimation": true, "dockPreview": true, "widgetOpacity": 100, "dockOpacity": 100,
        "bar": { "mode":"auto", "style":"glass", "enabled": true, "app": true, "percent": true, "lang": true, "clock": false, "opacity": 92, "pw": true, "wifi": true, "bt": true, "bri": true, "vol": true, "bat": true, "bell": true, "prefs": false, "quick":["tray","search","tasks","manager"] },
        "system": { "displayMode": "auto", "hideTaskbar": false, "autostart": !cfg!(debug_assertions), "autoUpdate": !cfg!(debug_assertions), "previewAutoUpdate": true, "updateRepo": "DrowWithSkadi/GlassDesk" },
        "weather": { "city": "Йыхви", "name": "Йыхви", "lat": 59.3592, "lon": 27.4211 }
    })
}

/// Глубокое слияние: объекты сливаются, всё остальное (в т.ч. массивы) заменяется
pub fn merge(a: &mut Value, b: &Value) {
    match (a, b) {
        (Value::Object(ao), Value::Object(bo)) => {
            for (k, v) in bo {
                match ao.get_mut(k) {
                    Some(existing) if existing.is_object() && v.is_object() => merge(existing, v),
                    _ => { ao.insert(k.clone(), v.clone()); }
                }
            }
        }
        (a, b) => *a = b.clone(),
    }
}
