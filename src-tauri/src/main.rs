// GlassDesk 2 — Rust + Tauri. Окна, трей, горячие клавиши, Windows API, обновления.
#![windows_subsystem = "windows"]

mod apps;
mod audio;
mod mixer;
mod activity;
mod sys;
mod bar;
mod net;
mod preview;
mod tahvel;
mod defaults;
mod media;
mod cursor_file;
mod win;
mod wallpaper;
mod preview_update;
mod screens;
mod displays;
use screens::Mon;
use displays::Display;

use serde::Deserialize;
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering::SeqCst};
use std::sync::mpsc::{channel, Sender};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, RunEvent, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_dialog::DialogExt;

const AUMID: &str = "com.glassdesk.app";
const VERSION: &str = env!("CARGO_PKG_VERSION");

#[derive(Deserialize, Clone, Copy, Debug, Default)]
struct Rect { x: f64, y: f64, w: f64, h: f64 }

struct St {
    cfg: Mutex<Value>,
    data: PathBuf,
    edit: AtomicBool,
    hidden: AtomicBool,
    snow_active: AtomicBool,
    taskbar_hidden: AtomicBool,
    displays: Mutex<displays::Displays>,
    recovering: AtomicBool,
    library: AtomicUsize,
    pv_owner: AtomicUsize,
    quitting: AtomicBool,
    hits: Mutex<HashMap<String, Vec<Rect>>>,
    inside: Mutex<HashMap<String, bool>>,
    geo: Mutex<HashMap<String, (i32, i32, f64)>>,
    wall: Mutex<(String, u128)>,
    apps: Mutex<Vec<Value>>,
    apps_at: Mutex<Option<Instant>>,
    apps_busy: AtomicBool,
    update: Mutex<Value>,
    manifest: Mutex<Option<Value>>,
    preview_release: Mutex<Option<preview_update::Release>>,
    media_tx: Mutex<Option<Sender<String>>>,
    last_media: Mutex<Value>,
    audio_on: Arc<AtomicBool>,
    audio_quit: Arc<AtomicBool>,
    run: Mutex<HashMap<String, isize>>,
    last_fg: Mutex<isize>,
    opened: Mutex<Vec<Value>>,
    sys_tx: Mutex<Option<Sender<String>>>,
    last_sys: Mutex<Value>,
    bar_vis: AtomicBool,
    alarm: Mutex<Option<String>>,
    wins: Mutex<HashMap<String, Vec<isize>>>,
    pv_want: AtomicBool,
    bt_scan: AtomicBool,
    bt_ans: Mutex<Option<Sender<bool>>>,
}
/// Живой фон панели: спрятана ли она из снимков, когда последний раз спрашивали и какой был кадр
#[derive(Default)]
struct Back { excl: bool, at: Option<Instant>, sum: u64, size: (i32, i32) }
type S = Arc<St>;

fn st(app: &AppHandle) -> S { app.state::<S>().inner().clone() }

/* ---------------- Пути и утилиты ---------------- */
fn enc_uri(s: &str) -> String {
    let mut o = String::new();
    for b in s.as_bytes() {
        match *b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'!' | b'~' | b'*' | b'\'' | b'(' | b')' => o.push(*b as char),
            _ => o.push_str(&format!("%{:02X}", b)),
        }
    }
    o
}
/// Локальный файл → адрес, который понимает WebView (asset-протокол Tauri)
fn asset_url(p: &Path) -> String { format!("http://asset.localhost/{}", enc_uri(&p.to_string_lossy())) }
fn mtime(p: &Path) -> u128 { std::fs::metadata(p).and_then(|m| m.modified()).ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_millis()).unwrap_or(0) }
fn now_ms() -> u128 { std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0) }

fn install_dir() -> PathBuf { PathBuf::from(std::env::var("LOCALAPPDATA").unwrap_or_default()).join("Programs").join("GlassDesk") }
fn start_menu_lnk() -> PathBuf { PathBuf::from(std::env::var("APPDATA").unwrap_or_default()).join("Microsoft\\Windows\\Start Menu\\Programs\\GlassDesk.lnk") }
fn desktop_lnk() -> PathBuf { PathBuf::from(std::env::var("USERPROFILE").unwrap_or_default()).join("Desktop\\GlassDesk.lnk") }

/* ---------------- Монитор ---------------- */
fn mon(app: &AppHandle) -> Mon {
    displays::detect(app).into_iter().next().map(|(_,m)|m)
        .unwrap_or(Mon { x: 0, y: 0, w: 1920, h: 1080, scale: 1.0, work_bottom: 1080 })
}
fn work_area_logical(app: &AppHandle) -> (i64, i64, i64, i64) {
    let m = mon(app);
    let (x, y, w, h) = win::work_area();
    let s = m.scale;
    ((x as f64 / s) as i64, (y as f64 / s) as i64, (w as f64 / s) as i64, (h as f64 / s) as i64)
}

/* ---------------- Конфиг ---------------- */
fn cfg_path(s: &St) -> PathBuf { s.data.join("config.json") }
fn save(s: &St) {
    let txt = serde_json::to_string_pretty(&*s.cfg.lock().unwrap()).unwrap_or_default();
    let tmp = s.data.join("config.json.tmp");
    if std::fs::write(&tmp, txt).is_ok() { let _ = std::fs::rename(&tmp, cfg_path(s)); }
}
fn load_cfg(data: &Path, wa: (i64, i64, i64, i64)) -> (Value, bool) {
    let mut d = defaults::default_config(wa);
    match std::fs::read_to_string(data.join("config.json")).ok().and_then(|t| serde_json::from_str::<Value>(&t).ok()) {
        Some(saved) => {
            defaults::merge(&mut d, &saved);
            // v4: новое стекло «Окно» — скругление 18 px и прозрачнее
            if d["schema"].as_i64().unwrap_or(1) < 4 {
                if d["glass"]["preset"] == "window" { let mut g = defaults::presets()["window"].clone(); g.as_object_mut().unwrap().remove("name"); g["preset"] = json!("window"); d["glass"] = g; }
                d["schema"] = json!(4);
            }
            // v5: новый вид музыки — обложка и полоски вместо винила
            if d["schema"].as_i64().unwrap_or(1) < 5 {
                if let Some(ws) = d["widgets"].as_array_mut() { for w in ws.iter_mut() { if w["type"] == "music" { w["opts"]["style"] = json!("cover"); } } }
                d["schema"] = json!(5);
            }
            // v6: убираем дублирующие большие часы, стекло «Apple» (тонкий край), таймеры вместо «Фокус/Перерыв»
            if d["schema"].as_i64().unwrap_or(1) < 6 {
                if let Some(ws) = d["widgets"].as_array_mut() {
                    ws.retain(|w| !(w["type"] == "clock" && w["opts"]["bare"] == json!(true)));
                    for w in ws.iter_mut() {
                        if w["type"] == "pomodoro" && w["opts"]["timers"].is_null() {
                            let f = w["opts"]["focus"].as_i64().unwrap_or(25); let b = w["opts"]["brk"].as_i64().unwrap_or(5);
                            w["opts"]["timers"] = json!([{ "id": defaults::uid("t"), "name": "Таймер 1", "min": f }, { "id": defaults::uid("t"), "name": "Таймер 2", "min": b }]);
                        }
                    }
                }
                if d["glass"]["preset"] == "window" { let mut g = defaults::presets()["apple"].clone(); g.as_object_mut().unwrap().remove("name"); g["preset"] = json!("apple"); d["glass"] = g; }
                d["schema"] = json!(6);
            }
            // v7: новый вид — виджеты не наклоняются (снег лежит ровно), иконки берём заново в чётком качестве
            if d["schema"].as_i64().unwrap_or(1) < 7 {
                d["effects"]["tilt"] = json!(false);
                if let Some(items) = d["dock"]["items"].as_array_mut() {
                    for it in items.iter_mut() {
                        if it["icon"].as_str().map(|i| i.contains("-custom")).unwrap_or(false) || !it["builtin"].is_null() { continue; }
                        it["icon"] = Value::Null;
                        if let Some(o) = it.as_object_mut() { o.remove("noIcon"); }
                    }
                }
                let _ = std::fs::remove_dir_all(data.join("appicons"));
                let _ = std::fs::remove_file(data.join("apps.json"));
                d["schema"] = json!(7);
            }
            if d["schema"].as_i64().unwrap_or(1) < 8 {
                if let Some(keys) = d["bar"]["quick"].as_array_mut() {
                    if !keys.contains(&json!("tray")) { keys.insert(0,json!("tray")); }
                }
                if matches!(d["pointerPack"].as_str(), Some("frost"|"plum"|"lime"|"ink"|"pearl"|"ember"|"pastel"|"pixel"|"halo"|"aqua"|"quill"|"bolt"|"enamel"|"moss"|"coral")) {
                    d["pointerPack"] = json!("system");
                    d["globalPointer"] = json!(false);
                }
                if matches!(d["iconPack"].as_str(),Some("noir"|"ice"|"pop")) { d["iconPack"]=json!("original"); }
                d["schema"] = json!(8);
            }
            if d["schema"].as_i64().unwrap_or(1)<9 {
                // Older CUR files were created from unrelated decorative symbols.
                d["globalPointer"]=json!(false);
                d["pointerPack"]=json!("system");
                d["schema"]=json!(9);
            }
            (d, false)
        }
        None => (d, true),
    }
}
fn cfg_get(app: &AppHandle) -> Value { st(app).cfg.lock().unwrap().clone() }
fn broadcast_cfg(app: &AppHandle) { let _ = app.emit("config", cfg_get(app)); }

/* ---------------- Обои ---------------- */
fn wall_state(app: &AppHandle, d: &Display) -> Value {
    let s = st(app);
    let url = s.wall.lock().unwrap().0.clone();
    let mode = s.cfg.lock().unwrap()["wallpaper"]["mode"].clone();
    let count = s.displays.lock().unwrap().len();
    json!({ "url": url, "display": d.logical(), "mode": mode, "screens": count })
}
fn settings_wall(app: &AppHandle, displays: &displays::Displays) -> Value {
    let mut wall = wall_state(app, &displays[0]);
    wall["slots"] = json!(displays.iter().map(|d| d.id).collect::<Vec<_>>());
    wall
}
fn emit_wall(app: &AppHandle) {
    let list = displays::all(&st(app));
    for d in list.iter().filter(|d|d.surface.load(SeqCst)) {
        let wall = wall_state(app, d);
        let _ = app.emit_to(d.desktop.as_str(), "wallpaper", &wall);
        if d.panels.load(SeqCst) {
            for label in [&d.dock, &d.bar] { let _ = app.emit_to(label.as_str(), "wallpaper", &wall); }
        }
    }
    let _ = app.emit_to("settings", "wallpaper", settings_wall(app, &list));
}
fn refresh_wall(app: &AppHandle) {
    let s = st(app);
    let (mode, file) = { let c = s.cfg.lock().unwrap(); (c["wallpaper"]["mode"].as_str().unwrap_or("system").to_string(), c["wallpaper"]["file"].as_str().map(PathBuf::from)) };
    let dir = s.data.join("wall");
    let _ = std::fs::create_dir_all(&dir);
    let mut url = String::new();
    if mode == "file" { if let Some(f) = file.filter(|f| f.exists()) { url = format!("{}?v={}", asset_url(&f), mtime(&f)); } }
    if url.is_empty() {
        let sys = PathBuf::from(std::env::var("APPDATA").unwrap_or_default()).join("Microsoft\\Windows\\Themes\\TranscodedWallpaper");
        if sys.exists() {
            let mt = mtime(&sys);
            let dst = dir.join("system.jpg");
            let prev = s.wall.lock().unwrap().1;
            if mt != prev || !dst.exists() { let _ = std::fs::copy(&sys, &dst); s.wall.lock().unwrap().1 = mt; }
            url = format!("{}?v={}", asset_url(&dst), mt);
        }
    }
    if url.is_empty() { url = "../assets/wallpapers/dusk.svg".into(); }
    let changed = { let mut w = s.wall.lock().unwrap(); if w.0 != url { w.0 = url; true } else { false } };
    if changed { emit_wall(app); }
}
mod themes;
static WALL_WRITE: std::sync::Mutex<()> = std::sync::Mutex::new(());
fn set_wall_bytes(app: &AppHandle, bytes: &[u8], ext: &str) -> Result<(), String> {
    let s = st(app);
    let dir = s.data.join("wall");
    let _ = std::fs::create_dir_all(&dir);
    let _guard = WALL_WRITE.lock().map_err(|_| "Wallpaper lock")?;
    let dst = dir.join(format!("custom-{}.{}", now_ms(), ext));
    std::fs::write(&dst, bytes).map_err(|e| e.to_string())?;
    if let Err(e) = wallpaper::apply(&dst) {
        let _ = std::fs::remove_file(&dst);
        return Err(e);
    }
    let previous = {
        let mut c = s.cfg.lock().unwrap();
        let old = c["wallpaper"]["file"].as_str().map(PathBuf::from);
        c["wallpaper"] = json!({ "mode": "file", "file": dst.to_string_lossy() });
        old
    };
    save(&s);
    if let Some(old) = previous {
        if old != dst && old.parent() == Some(dir.as_path()) && old.file_name().is_some_and(|n| n.to_string_lossy().starts_with("custom-")) {
            let _ = std::fs::remove_file(old);
        }
    }
    refresh_wall(app);
    broadcast_cfg(app);
    Ok(())
}
fn set_wall_path(app: &AppHandle, file: &str) {
    let p = PathBuf::from(file);
    let ext = p.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_else(|| "jpg".into());
    if let Ok(b) = std::fs::read(&p) { let _ = set_wall_bytes(app, &b, &ext); }
}

/* ---------------- Окна ---------------- */
fn emit_pos(app: &AppHandle, w: &WebviewWindow) {
    if let Ok(p) = w.outer_position() {
        let sc = w.scale_factor().unwrap_or(1.0);
        st(app).geo.lock().unwrap().insert(w.label().to_string(), (p.x, p.y, sc));
        let _ = app.emit_to(w.label(), "win:pos", json!({ "x": p.x as f64 / sc, "y": p.y as f64 / sc }));
    }
}
fn hwnd_of(w: &WebviewWindow) -> Option<windows::Win32::Foundation::HWND> { w.hwnd().ok().map(|h| win::hwnd_from(h.0 as isize)) }
fn pin(w: &WebviewWindow) { if let Some(h) = hwnd_of(w) { win::pin_to_desktop(h); } }

fn desktop_geom(m: Mon) -> (i32,i32,u32,u32) {
    // One pixel short of fullscreen so Windows leaves the taskbar accessible.
    (m.x, m.y, m.w as u32, (m.h - 1).max(1) as u32)
}
fn bar_geom(m: Mon) -> (i32,i32,u32,u32) {
    (m.x, m.y, m.w as u32, ((520.0 * m.scale).round() as u32).min(m.h as u32))
}

fn place_desktop(app: &AppHandle, w: &WebviewWindow, m: Mon) {
    let (x,y,width,height) = desktop_geom(m);
    let _ = w.set_position(PhysicalPosition::new(x, y));
    let _ = w.set_size(PhysicalSize::new(width, height));
    emit_pos(app, w);
}

fn create_desktop(app: &AppHandle) {
    let s = st(app);
    for d in displays::all(&s).iter() {
        if d.surface.load(SeqCst) { create_desktop_for(app, d); }
        else if app.get_webview_window(&d.desktop).is_some() { displays::clear_window(app, &s, &d.desktop); }
    }
}

fn create_desktop_for(app: &AppHandle, d: &Display) {
    let s = st(app);
    if let Some(w) = app.get_webview_window(&d.desktop) {
        place_desktop(app, &w, d.mon);
        if !s.hidden.load(SeqCst) {
            if w.is_minimized().unwrap_or(false) { let _ = w.unminimize(); }
            if !w.is_visible().unwrap_or(true) { let _ = w.show(); }
        }
        if !s.edit.load(SeqCst) { pin(&w); }
        return;
    }
    let w = match WebviewWindowBuilder::new(app, d.desktop.as_str(), WebviewUrl::App("renderer/desktop.html".into()))
        .title("GlassDesk").transparent(true).decorations(false).skip_taskbar(true).shadow(false)
        .resizable(false).focused(false).visible(false).disable_drag_drop_handler().build() { Ok(w) => w, Err(_) => return };
    place_desktop(app, &w, d.mon);
    let edit = s.edit.load(SeqCst);
    let _ = w.set_ignore_cursor_events(!edit);
    if !s.hidden.load(SeqCst) { let _ = w.show(); }
    if edit { let _ = w.set_always_on_top(true); } else { pin(&w); }
    { let w3 = w.clone(); let _ = app.run_on_main_thread(move || if let Some(h) = hwnd_of(&w3) { win::keep_at_bottom(h); }); }
    let a = app.clone();
    let w2 = w.clone();
    w.on_window_event(move |e| match e {
        WindowEvent::Moved(_) | WindowEvent::ScaleFactorChanged { .. } => emit_pos(&a, &w2),
        WindowEvent::Focused(false) => { if !st(&a).edit.load(SeqCst) { pin(&w2); } }
        _ => {}
    });
}

fn dock_geom(s: &St, m: Mon) -> (i32, i32, u32, u32) {
    let c = s.cfg.lock().unwrap();
    m.dock(c["dock"]["size"].as_f64().unwrap_or(54.0), c["dock"]["magnify"].as_f64().unwrap_or(1.6), s.taskbar_hidden.load(SeqCst))
}

fn sync_dock(app: &AppHandle) {
    let s = st(app);
    let enabled = s.cfg.lock().unwrap()["dock"]["enabled"].as_bool().unwrap_or(true);
    for d in displays::all(&s).iter() {
        if enabled && d.panels.load(SeqCst) {
            if !d.library(&s) { sync_dock_for(app, &s, d); }
        } else {
            if !enabled { s.library.store(usize::MAX, SeqCst); }
            if app.get_webview_window(&d.dock).is_none() { continue; }
            displays::clear_window(app, &s, &d.dock);
            *d.back.lock().unwrap() = Back::default();
        }
    }
}

fn sync_dock_for(app: &AppHandle, s: &St, d: &Display) {
    let existing = app.get_webview_window(&d.dock);
    let (x, y, w, h) = dock_geom(s,d.work_area());
    if let Some(win) = existing {
        let _ = win.set_position(PhysicalPosition::new(x, y));
        let _ = win.set_size(PhysicalSize::new(w, h));
        emit_pos(app, &win);
        return;
    }
    let Ok(win) = WebviewWindowBuilder::new(app, d.dock.as_str(), WebviewUrl::App("renderer/dock.html".into()))
        .title("GlassDesk Dock").transparent(true).decorations(false).skip_taskbar(true).shadow(false)
        .resizable(false).focused(false).visible(false).always_on_top(true).disable_drag_drop_handler().build() else { return };
    let _ = win.set_position(PhysicalPosition::new(x, y));
    let _ = win.set_size(PhysicalSize::new(w, h));
    let _ = win.set_ignore_cursor_events(true);
    if *d.fg.lock().unwrap() != "full" { let _ = win.show(); }
    emit_pos(app, &win);
    let a = app.clone();
    let w2 = win.clone();
    win.on_window_event(move |e| match e {
        WindowEvent::Moved(_) | WindowEvent::ScaleFactorChanged { .. } => emit_pos(&a, &w2),
        WindowEvent::Focused(false) => { if st(&a).library.load(SeqCst) == screens::index(w2.label()) { let _ = a.emit_to(w2.label(), "library", false); } }
        _ => {}
    });
}

/* ---------------- Верхняя полоска ---------------- */
fn bar_on(s: &St) -> bool { s.alarm.lock().unwrap().is_some() || s.cfg.lock().unwrap()["bar"]["enabled"].as_bool().unwrap_or(true) }
fn sync_bar(app: &AppHandle) {
    let s = st(app);
    let enabled = bar_on(&s);
    for d in displays::all(&s).iter() {
        if enabled && d.panels.load(SeqCst) { sync_bar_for(app, d); }
        else {
            if app.get_webview_window(&d.bar).is_none() { continue; }
            bar_keys(app, d, false);
            displays::clear_window(app, &s, &d.bar);
            d.bar_open.store(false, SeqCst);
            *d.bar_seq.lock().unwrap() = 0.0;
            *d.bar_state.lock().unwrap() = bar::Bar::new();
        }
    }
    if !enabled { s.bar_vis.store(false, SeqCst); }
}
fn sync_bar_for(app: &AppHandle, d: &Display) {
    let existing = app.get_webview_window(&d.bar);
    let (x,y,width,h) = bar_geom(d.mon);
    let place = |w: &WebviewWindow| { let _ = w.set_position(PhysicalPosition::new(x, y)); let _ = w.set_size(PhysicalSize::new(width, h)); emit_pos(app, w); };
    if let Some(w) = existing { place(&w); return; }
    // окно всё время спрятано и ничего не тратит; показывает его поток курсора, когда мышь у верхнего края
    let Ok(w) = WebviewWindowBuilder::new(app, d.bar.as_str(), WebviewUrl::App("renderer/bar.html".into()))
        .title("GlassDesk Bar").transparent(true).decorations(false).skip_taskbar(true).shadow(false)
        .resizable(false).focused(false).focusable(false).visible(false).always_on_top(true).disable_drag_drop_handler().build() else { return };
    let _ = w.set_ignore_cursor_events(true);
    place(&w);
}
/// Прячем панель задач: переводим её в «прятаться самой» (Windows отдаёт место окнам) и убираем совсем.
/// Файл-пометка помнит, что это включили мы, — чтобы потом вернуть как было
fn taskbar_mark(s: &St) -> PathBuf { s.data.join("taskbar-autohide") }
fn hide_taskbar(app: &AppHandle) {
    let s = st(app);
    if !win::taskbar_autohide() { let _ = std::fs::write(taskbar_mark(&s), "1"); win::set_taskbar_autohide(true); std::thread::sleep(Duration::from_millis(350)); }
    if s.taskbar_hidden.load(SeqCst) { win::taskbar(false); }
}
fn restore_taskbar(app: &AppHandle) {
    let s = st(app);
    win::taskbar(true);
    if taskbar_mark(&s).exists() { win::set_taskbar_autohide(false); let _ = std::fs::remove_file(taskbar_mark(&s)); }
}
/// Проводник иногда возвращает панель задач сам — убираем снова, но не пока открыт «Пуск»
fn keep_taskbar(app: &AppHandle, shell: bool) {
    let s = st(app);
    if !s.taskbar_hidden.load(SeqCst) || shell { return; }
    if win::taskbar_visible() { win::taskbar(false); }
}
/// Разовая поправка места под окна (после версии 2.6.0 сверху могла остаться пустая полоса). Только один раз при запуске:
/// каждое такое изменение Windows рассылает всем программам
fn fix_area(app: &AppHandle) {
    let m = mon(app);
    let bottom = if st(app).taskbar_hidden.load(SeqCst) { m.y + m.h } else { win::taskbar_top(m.y + m.h) };
    let (x, y, w, h) = win::work_area();
    if y > m.y || (y + h - bottom).abs() > 2 || x > m.x || w < m.w { win::set_work_area((m.x, m.y, m.x + m.w, bottom)); }
}
#[tauri::command]
fn bar_open(app: AppHandle, window: WebviewWindow, v: bool, n: f64) {
    // сообщения из окна могут прийти не по порядку — слушаем только самое новое
    let s = st(&app);
    let d = displays::for_window(&s, window.label());
    let mut last = d.bar_seq.lock().unwrap();
    if n <= *last { return; }
    *last = n; d.bar_open.store(v, SeqCst);
    drop(last);
    if !v { s.bt_scan.store(false, SeqCst); bar_keys(&app, &d, false); }
}
/// Клавиатура для поля с паролем; потом фокус возвращается программе, где работали
fn bar_keys(app: &AppHandle, d: &Display, v: bool) {
    let s = st(app);
    if d.bar_key.swap(v, SeqCst) == v { return; }
    let Some(w) = app.get_webview_window(&d.bar) else { return };
    let Some(h) = hwnd_of(&w) else { return };
    let back = !v && win::fg_hwnd() == h.0 as isize;
    win::allow_focus(h, v);
    if v { let wv: &tauri::Webview = w.as_ref(); let _ = wv.set_focus(); }
    else if back { win::activate(*s.last_fg.lock().unwrap()); }
}
#[tauri::command]
fn bar_focus(app: AppHandle, window: WebviewWindow, v: bool) { bar_keys(&app, &displays::for_window(&st(&app),window.label()), v); }
async fn heavy<T: Send + 'static>(f: impl FnOnce() -> T + Send + 'static) -> Option<T> {
    tauri::async_runtime::spawn_blocking(move || { unsafe { let _ = windows::Win32::System::Com::CoInitializeEx(None, windows::Win32::System::Com::COINIT_MULTITHREADED); } f() }).await.ok()
}
fn poke(app: &AppHandle) { if let Some(tx) = st(app).sys_tx.lock().unwrap().as_ref() { let _ = tx.send("poll".into()); } }
#[tauri::command]
async fn wifi_list(scan: bool) -> Value { heavy(move || net::wifi_list(scan)).await.unwrap_or(Value::Null) }
#[tauri::command]
async fn wifi_connect(app: AppHandle, ssid: String, pass: String) -> Value { let r = heavy(move || net::wifi_connect(&ssid, &pass)).await.unwrap_or(Value::Null); poke(&app); r }
#[tauri::command]
async fn wifi_off(app: AppHandle) { heavy(|| { net::wifi_disconnect(); std::thread::sleep(Duration::from_millis(700)); }).await; poke(&app); }
#[tauri::command]
async fn bt_list() -> Value { heavy(net::bt_list).await.unwrap_or(json!([])) }
#[tauri::command]
async fn bt_connect(id: String, on: bool) -> Value { heavy(move || net::bt_connect(&id, on)).await.unwrap_or(Value::Null) }
#[tauri::command]
async fn bt_scan(app: AppHandle, on: bool) {
    if st(&app).bt_scan.swap(on, SeqCst) || !on { return; }
    let (a, b) = (app.clone(), app.clone());
    heavy(move || net::bt_scan(|l| { let _ = a.emit("bt:found", l); }, || !st(&b).bt_scan.load(SeqCst))).await;
    st(&app).bt_scan.store(false, SeqCst);
    let _ = app.emit("bt:done", ());
}
#[tauri::command]
async fn bt_pair(app: AppHandle, id: String) -> Value {
    st(&app).bt_scan.store(false, SeqCst);
    heavy(move || net::bt_pair(&id, move |pin, confirm| {
        let (tx, rx) = channel::<bool>();
        *st(&app).bt_ans.lock().unwrap() = Some(tx);
        let _ = app.emit("bt:pin", json!({ "pin": pin, "ask": confirm }));
        !confirm || rx.recv_timeout(Duration::from_secs(40)).unwrap_or(false)
    })).await.unwrap_or(Value::Null)
}
#[tauri::command]
fn bt_answer(app: AppHandle, v: bool) { if let Some(tx) = st(&app).bt_ans.lock().unwrap().take() { let _ = tx.send(v); } }
#[tauri::command]
fn sys_state(app: AppHandle) -> Value {
    let s = st(&app);
    let mut v = s.last_sys.lock().unwrap().clone();
    if v.is_object() { v["alarm"] = json!(*s.alarm.lock().unwrap()); }
    v
}
/// Таймер зазвонил (имя) или его выключили (None)
#[tauri::command]
async fn alarm_set(app: AppHandle, name: Option<String>) {
    let changed = { let s = st(&app); let mut a = s.alarm.lock().unwrap(); let c = *a != name; *a = name.clone(); c };
    if !changed { return; }
    let _ = app.emit("alarm", name);
    sync_bar(&app);
}
#[tauri::command]
fn sys_do(app: AppHandle, action: String) {
    let s = st(&app);
    match action.as_str() {
        "pw:off" | "pw:restart" => { save(&s); sys::power_off(action == "pw:restart"); }
        "pw:sleep" => {
            let h = app.get_webview_window(&displays::at_cursor(&s).desktop).and_then(|w| hwnd_of(&w)).map(|h| h.0 as isize).unwrap_or(0);
            // чуть ждём: отпущенная кнопка мыши не должна тут же разбудить ноутбук
            std::thread::spawn(move || { std::thread::sleep(Duration::from_millis(900)); if !sys::sleep(h) { win::toast(AUMID, "GlassDesk", "На этом компьютере спящий режим выключен в настройках Windows"); } });
        }
        "alarm" => { let _ = app.emit("alarm:stop", ()); }
        "start" => sys::win_key(None),
        "manager" => { win::shell_open("taskmgr.exe"); }
        "clipboard" => sys::win_key(Some(0x56)),
        "run" => sys::win_key(Some(0x52)),
        "tasks" => sys::win_key(Some(0x09)),
        "search" => sys::win_key(Some(0x53)),
        "explore" => sys::win_key(Some(0x45)),
        "desktop" => sys::win_key(Some(0x44)),
        "notify" => sys::win_key(Some(0x4E)),
        "lang" => { std::thread::spawn(move || {
            let h = *s.last_fg.lock().unwrap();
            sys::next_lang(h);
            if let Some(tx) = s.sys_tx.lock().unwrap().as_ref() { let _ = tx.send("lang".into()); }
        }); }
        "lib" => open_library(&app),
        "wifi" => { win::shell_open("ms-settings:network-wifi"); }
        "wifis" => { win::shell_open("ms-availablenetworks:"); }
        "loc" => { win::shell_open("ms-settings:privacy-location"); }
        "bt" => { win::shell_open("ms-settings:bluetooth"); }
        "power" => { win::shell_open("ms-settings:batterysaver"); }
        _ => { if let Some(tx) = s.sys_tx.lock().unwrap().as_ref() { let _ = tx.send(action); } }
    }
}

fn open_library(app: &AppHandle) {
    let s = st(app);
    if !s.cfg.lock().unwrap()["dock"]["enabled"].as_bool().unwrap_or(true) {
        s.cfg.lock().unwrap()["dock"]["enabled"] = json!(true);
        save(&s); sync_dock(app);
        let a = app.clone();
        std::thread::spawn(move || { std::thread::sleep(Duration::from_millis(900)); open_library(&a); });
        return;
    }
    if s.recovering.load(SeqCst) { return; }
    let d = displays::at_cursor(&s);
    if !d.panels.load(SeqCst) {
        let a = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(850));
            if displays::at_cursor(&st(&a)).panels.load(SeqCst) { open_library(&a); }
        });
        return;
    }
    let Some(w) = app.get_webview_window(&d.dock) else { return };
    if s.library.compare_exchange(usize::MAX, d.id, SeqCst, SeqCst).is_err() { return; }
    let m = d.mon;
    let _ = w.show();
    let _ = w.set_position(PhysicalPosition::new(m.x, m.y));
    let _ = w.set_size(PhysicalSize::new(m.w as u32, m.h as u32));
    let _ = w.set_ignore_cursor_events(false);
    let _ = w.set_focus();
    emit_pos(app, &w);
    let _ = app.emit_to(d.dock.as_str(), "library", true);
    scan_apps(app, false);
}
fn close_library(app: &AppHandle) {
    let owner = st(app).library.load(SeqCst);
    if owner != usize::MAX { let _ = app.emit_to(screens::label("dock",owner).as_str(), "library", false); }
}
fn library_closed(app: &AppHandle, window: WebviewWindow) {
    let s = st(app);
    let d = displays::for_window(&s, window.label());
    if s.library.compare_exchange(d.id, usize::MAX, SeqCst, SeqCst).is_err() { return; }
    s.inside.lock().unwrap().insert(d.dock.clone(), true);
    sync_dock(app);
    if *d.fg.lock().unwrap() == "full" { let _ = window.hide(); }
}

fn set_edit_mode(app: &AppHandle, v: bool) {
    let s = st(app);
    s.edit.store(v, SeqCst);
    win::DESK_FREE.store(v, SeqCst);
    let show = v && s.hidden.swap(false, SeqCst);
    let focus = displays::at_cursor(&s).id;
    for d in displays::all(&s).iter() {
        let Some(w) = app.get_webview_window(&d.desktop) else { continue };
        if show { let _ = w.show(); let _ = app.emit_to(d.desktop.as_str(),"desk:covered",d.covered.load(SeqCst)||!d.panels.load(SeqCst)); }
        let _ = w.set_always_on_top(v);
        let _ = w.set_ignore_cursor_events(!v);
        if v {
            if focus == d.id { let _ = w.set_focus(); }
        } else {
            s.inside.lock().unwrap().insert(d.desktop.clone(), false);
            pin(&w);
        }
    }
    let _ = app.emit("edit", v);
    update_tray(app);
}

fn set_widgets_hidden(app: &AppHandle, v: bool) {
    st(app).hidden.store(v, SeqCst);
    for d in displays::all(&st(app)).iter() {
        if let Some(w) = app.get_webview_window(&d.desktop) { if v { let _ = w.hide(); } else { let _ = w.show(); pin(&w); }
            let _ = app.emit_to(d.desktop.as_str(),"desk:covered",v || d.covered.load(SeqCst) || !d.panels.load(SeqCst));
        }
    }
    update_tray(app);
}

fn open_settings(app: &AppHandle, section: Option<String>) {
    if let Some(w) = app.get_webview_window("settings") {
        let _ = w.unminimize(); let _ = w.show(); let _ = w.set_focus();
        if let Some(sec) = section { let _ = app.emit_to("settings", "settings:section", sec); }
        return;
    }
    if st(app).edit.load(SeqCst) { set_edit_mode(app, false); }
    let sec = section.unwrap_or_default();
    let _ = WebviewWindowBuilder::new(app, "settings", WebviewUrl::App("renderer/settings.html".into()))
        .title("GlassDesk — Настройки").decorations(false).inner_size(1120.0, 760.0).min_inner_size(760.0, 560.0)
        .center().resizable(true).background_color(tauri::window::Color(20, 20, 26, 255))
        .initialization_script(format!("window.__GD_SECTION = {};", serde_json::to_string(&sec).unwrap_or("\"\"".into())))
        .disable_drag_drop_handler().build()
        .map(|w| {
            let a = app.clone();
            let w2 = w.clone();
            w.on_window_event(move |e| if let WindowEvent::Moved(_) = e { emit_pos(&a, &w2) });
        });
}

/* ---------------- Трей ---------------- */
fn update_tray(app: &AppHandle) {
    let s = st(app);
    let Some(tray) = app.tray_by_id("main") else { return };
    let upd = s.update.lock().unwrap().clone();
    let upd_label = if upd["status"] == "available" { format!("Обновить до {}", upd["version"].as_str().unwrap_or("")) } else { "Проверить обновления".into() };
    let edit_label = if s.edit.load(SeqCst) { "Готово (выйти из правки)" } else { "Изменить рабочий стол" };
    let hide_label = if s.hidden.load(SeqCst) { "Показать виджеты" } else { "Скрыть виджеты" };
    let items: Vec<(String, String)> = vec![
        ("tray:settings".into(), "Настройки GlassDesk".into()), ("tray:lib".into(), "Библиотека приложений".into()),
        ("tray:update".into(), upd_label), ("tray:restore".into(), "Восстановить экраны".into()),
        ("tray:edit".into(), edit_label.into()), ("tray:hide".into(), hide_label.into()),
    ];
    if let Ok(menu) = Menu::new(app) {
        for (id, label) in items { if let Ok(i) = MenuItem::with_id(app, id, label, true, None::<&str>) { let _ = menu.append(&i); } }
        if let Ok(sep) = PredefinedMenuItem::separator(app) { let _ = menu.append(&sep); }
        if let Ok(q) = MenuItem::with_id(app, "tray:quit", "Выход", true, None::<&str>) { let _ = menu.append(&q); }
        let _ = tray.set_menu(Some(menu));
    }
}

/* ---------------- Запуск программ ---------------- */
fn launch_app_value(a: &Value) {
    let launch = a["launch"].as_str().unwrap_or("");
    if a["kind"] == "uwp" { win::spawn_detached("explorer.exe", &[format!("shell:AppsFolder\\{launch}")]); }
    else if !launch.is_empty() { win::shell_open(launch); }
}
fn launch_item(app: &AppHandle, it: &Value) {
    match it["builtin"].as_str() {
        Some("settings") => return open_settings(app, None),
        Some("library") => return open_library(app),
        Some("files") => return win::spawn_detached("explorer.exe", &[]),
        Some("trash") => return win::spawn_detached("explorer.exe", &["shell:RecycleBinFolder".into()]),
        _ => {}
    }
    if it["kind"] == "uwp" { return launch_app_value(it); }
    let Some(p) = it["path"].as_str() else { return };
    let args: Vec<String> = it["args"].as_array().map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default();
    if !args.is_empty() { win::spawn_detached(p, &args); } else { win::shell_open(p); }
}

fn icon_for(s: &St, id: &str, orig: &str, src: &str, idx: i32) -> Option<String> {
    let dir = s.data.join("icons");
    let _ = std::fs::create_dir_all(&dir);
    let out = dir.join(format!("{id}.png"));
    if (!orig.is_empty() && win::shell_icon_png(orig, &out)) || (!src.is_empty() && win::extract_icon_png(src, idx, &out)) { Some(format!("{}?v={}", asset_url(&out), now_ms())) } else { None }
}

fn add_dock_paths(app: &AppHandle, paths: Vec<String>) {
    let s = st(app);
    win::com_init();
    for p in paths {
        let pb = PathBuf::from(&p);
        let name = pb.file_stem().map(|x| x.to_string_lossy().to_string()).unwrap_or_else(|| p.clone());
        let id = defaults::uid("a");
        let (mut src, mut idx) = (p.clone(), 0);
        if p.to_lowercase().ends_with(".lnk") {
            if let Some((t, i, ix)) = win::read_lnk(&p) { if !i.is_empty() { src = i; idx = ix; } else if !t.is_empty() { src = t; } }
        }
        let icon = icon_for(&s, &id, &p, &src, idx);
        let item = json!({ "id": id, "name": name, "path": p, "args": null, "icon": icon });
        let mut c = s.cfg.lock().unwrap();
        let items = c["dock"]["items"].as_array_mut().unwrap();
        let at = items.iter().position(|x| x["builtin"] == "settings").unwrap_or(items.len());
        items.insert(at, item);
    }
    save(&s);
    broadcast_cfg(app);
}

fn ensure_dock_icons(app: &AppHandle) {
    let s = st(app);
    let todo: Vec<(usize, String, String)> = {
        let c = s.cfg.lock().unwrap();
        c["dock"]["items"].as_array().map(|a| a.iter().enumerate().filter(|(_, it)| it["builtin"].is_null() && it["icon"].is_null() && (it["path"].is_string() || it["launch"].is_string()) && it["noIcon"].is_null())
            .map(|(i, it)| (i, it["id"].as_str().unwrap_or("x").to_string(), it["path"].as_str().map(String::from).unwrap_or_else(|| format!("shell:AppsFolder\\{}", it["launch"].as_str().unwrap_or(""))))).collect()).unwrap_or_default()
    };
    if todo.is_empty() { return; }
    win::com_init();
    for (i, id, path) in todo {
        let icon = icon_for(&s, &id, &path, if path.starts_with("shell:") { "" } else { &path }, 0);
        let mut c = s.cfg.lock().unwrap();
        if let Some(it) = c["dock"]["items"].get_mut(i) { if it["id"] == json!(id) { if let Some(ic) = icon { it["icon"] = json!(ic); } else { it["noIcon"] = json!(true); } } }
    }
    save(&s);
    broadcast_cfg(app);
}

/* ---------------- Библиотека приложений ---------------- */
fn apps_for_js(s: &St) -> Value {
    let list = s.apps.lock().unwrap().clone();
    Value::Array(list.into_iter().map(|mut a| {
        let icon = a["iconFile"].as_str().map(|f| asset_url(Path::new(f)));
        a["icon"] = json!(icon);
        a
    }).collect())
}
fn scan_apps(app: &AppHandle, force: bool) {
    let s = st(app);
    let fresh = s.apps_at.lock().unwrap().map(|t| t.elapsed() < Duration::from_secs(300)).unwrap_or(false);
    if (fresh && !force) || s.apps_busy.swap(true, SeqCst) { if fresh { let _ = app.emit("apps", apps_for_js(&s)); } return; }
    let a = app.clone();
    std::thread::spawn(move || {
        let s = st(&a);
        let old = s.apps.lock().unwrap().clone();
        let list = apps::scan(&old);
        *s.apps.lock().unwrap() = list;
        *s.apps_at.lock().unwrap() = Some(Instant::now());
        let _ = a.emit("apps", apps_for_js(&s));
        // иконки — по одной, без спешки
        let dir = s.data.join("appicons");
        let _ = std::fs::create_dir_all(&dir);
        let n = s.apps.lock().unwrap().len();
        let mut done = 0;
        for i in 0..n {
            let item = s.apps.lock().unwrap().get(i).cloned();
            let Some(item) = item else { break };
            if item["iconFile"].is_string() { continue; }
            let id = item["id"].as_str().unwrap_or("x").to_string();
            let out = dir.join(format!("{id}.png"));
            let launch = item["launch"].as_str().unwrap_or("");
            let ok = if item["kind"] == "uwp" { win::shell_icon_png(&format!("shell:AppsFolder\\{launch}"), &out) }
                else { win::shell_icon_png(launch, &out) || win::extract_icon_png(item["iconSrc"].as_str().unwrap_or(""), item["iconIndex"].as_i64().unwrap_or(0) as i32, &out) };
            if ok { if let Some(it) = s.apps.lock().unwrap().get_mut(i) { it["iconFile"] = json!(out.to_string_lossy()); } }
            done += 1;
            if done % 12 == 0 { let _ = a.emit("apps", apps_for_js(&s)); }
        }
        let _ = std::fs::write(s.data.join("apps.json"), serde_json::to_string(&*s.apps.lock().unwrap()).unwrap_or_default());
        let _ = a.emit("apps", apps_for_js(&s));
        s.apps_busy.store(false, SeqCst);
    });
}

/* ---------------- Свободное место для нового виджета ---------------- */
fn free_spot(app: &AppHandle, size: &str, d: &Display) -> (i64, i64) {
    // Widget positions are local logical pixels, independent of monitor order and DPI.
    let m = d.work_area();
    let (wx, wy, ww, wh) = if m.x == 0 && m.y == 0 { work_area_logical(app) } else {
        (0, 0, (m.w as f64 / m.scale) as i64, ((m.work_bottom-m.y) as f64 / m.scale) as i64)
    };
    let (cw, ch) = defaults::size_of(size);
    let rects: Vec<(i64, i64, i64, i64)> = st(app).cfg.lock().unwrap()["widgets"].as_array().map(|a| a.iter().filter(|w| w["screen"].as_u64().unwrap_or(0) == d.id as u64).map(|w| {
        let (a2, b2) = defaults::size_of(w["size"].as_str().unwrap_or("small"));
        (w["x"].as_i64().unwrap_or(0), w["y"].as_i64().unwrap_or(0), a2, b2)
    }).collect()).unwrap_or_default();
    let hit = |x: i64, y: i64| rects.iter().any(|r| x < r.0 + r.2 + 12 && x + cw + 12 > r.0 && y < r.1 + r.3 + 12 && y + ch + 12 > r.1);
    let mut y = wy + 48;
    while y + ch < wy + wh - 120 {
        let mut x = wx + 48;
        while x + cw < wx + ww - 48 { if !hit(x, y) { return (x, y); } x += 24; }
        y += 24;
    }
    (wx + ww / 2 - cw / 2, wy + wh / 2 - ch / 2)
}

fn widget_mut<F: FnOnce(&mut Value)>(app: &AppHandle, id: &str, f: F) {
    let s = st(app);
    {
        let mut c = s.cfg.lock().unwrap();
        if let Some(w) = c["widgets"].as_array_mut().and_then(|a| a.iter_mut().find(|w| w["id"] == json!(id))) { f(w); }
    }
    save(&s);
    broadcast_cfg(app);
}

fn add_photos(app: &AppHandle, id: &str, paths: Vec<String>) {
    let s = st(app);
    let dir = s.data.join("photos");
    let _ = std::fs::create_dir_all(&dir);
    let mut urls = vec![];
    for (k, p) in paths.iter().enumerate() {
        let pb = PathBuf::from(p);
        let ext = pb.extension().map(|e| e.to_string_lossy().to_string()).unwrap_or_else(|| "jpg".into());
        let dst = dir.join(format!("{id}-{}-{k}.{ext}", now_ms()));
        if std::fs::copy(&pb, &dst).is_ok() { urls.push(json!(asset_url(&dst))); }
    }
    widget_mut(app, id, |w| {
        let mut files = w["opts"]["files"].as_array().cloned().unwrap_or_default();
        files.extend(urls);
        if !w["opts"].is_object() { w["opts"] = json!({}); }
        w["opts"]["files"] = Value::Array(files);
    });
}

/* ---------------- Обновления ---------------- */
fn cmp_ver(a: &str, b: &str) -> i32 {
    let pa: Vec<i64> = a.split('.').map(|x| x.parse().unwrap_or(0)).collect();
    let pb: Vec<i64> = b.split('.').map(|x| x.parse().unwrap_or(0)).collect();
    for i in 0..3 { let d = pa.get(i).unwrap_or(&0) - pb.get(i).unwrap_or(&0); if d != 0 { return d.signum() as i32; } }
    0
}
fn repo(app: &AppHandle) -> String { st(app).cfg.lock().unwrap()["system"]["updateRepo"].as_str().unwrap_or("DrowWithSkadi/GlassDesk").to_string() }
fn raw_url(app: &AppHandle, f: &str) -> String { format!("https://raw.githubusercontent.com/{}/main/{}", repo(app), f) }
fn curl(args: &[&str]) -> Option<Vec<u8>> {
    use std::os::windows::process::CommandExt;
    let o = std::process::Command::new("curl.exe").args(args).creation_flags(win::NO_WINDOW).output().ok()?;
    if o.status.success() { Some(o.stdout) } else { None }
}
fn set_update(app: &AppHandle, v: Value) {
    let mut v = v;
    v["current"] = match preview_update::build() {
        Some(n) => json!(format!("Preview {n}")),
        None => json!(VERSION),
    };
    *st(app).update.lock().unwrap() = v.clone();
    let _ = app.emit("update", v);
    update_tray(app);
}
// Keep stable and Preview independent. The preview_release mutex serializes
// checks and installation. It is never required to read status or draw settings.
fn check_preview(app: &AppHandle, silent: bool) -> Value {
    let s = st(app);
    let Some(current) = preview_update::build() else { return json!({"status":"idle"}) };
    let Ok(mut release) = s.preview_release.try_lock() else { return s.update.lock().unwrap().clone() };
    if s.quitting.load(SeqCst) { return json!({"status":"idle"}); }
    if !silent { set_update(app,json!({"status":"checking"})); }
    let Some(latest) = preview_update::check() else {
        // A temporary network error must not discard an already available update.
        if !silent || s.update.lock().unwrap()["status"] == "idle" { set_update(app,json!({"status":"offline"})); }
        return json!({"status":"offline"});
    };
    let checked = now_ms() as u64;
    let state = if latest.number > current {
        let v = json!({"status":"available", "version":latest.version(), "number":latest.number, "size":latest.size, "checked":checked});
        *release = Some(latest);
        v
    } else {
        *release = None;
        json!({"status":"latest","checked":checked})
    };
    set_update(app,state.clone());
    state
}

fn install_preview(app: &AppHandle, number: u64) -> Value {
    let s = st(app);
    let Ok(guard) = s.preview_release.lock() else { return json!({"status":"error","error":"Повтори проверку."}) };
    if s.quitting.load(SeqCst) { return json!({"status":"restarting"}); }
    let Some(release) = guard.as_ref().filter(|r| r.number == number) else {
        return s.update.lock().unwrap().clone();
    };
    let version = release.version();
    set_update(app,json!({"status":"downloading","version":version,"size":release.size}));
    let result = preview_update::install(release, || {
        if s.quitting.load(SeqCst) { return false; }
        set_update(app,json!({"status":"installing","version":version}));
        true
    });
    match result {
        Ok(()) => {
            set_update(app,json!({"status":"restarting","version":version}));
            quit(app);
        }
        Err(msg) => set_update(app,json!({"status":"error","version":version,"number":number,"error":msg})),
    }
    let state = s.update.lock().unwrap().clone();
    state
}

fn update_check(app: &AppHandle, silent: bool) -> Value {
    if cfg!(debug_assertions) { return check_preview(app,silent); }
    // уже качается или скачано — не сбиваем
    if silent { let u = st(app).update.lock().unwrap().clone(); if u["status"] == "downloading" || u["status"] == "ready" { return u; } }
    if !silent { set_update(app, json!({ "status": "checking" })); }
    let url = format!("{}?t={}", raw_url(app, "update.json"), now_ms());
    let res = curl(&["-fsSL", "--max-time", "20", &url]).and_then(|b| serde_json::from_slice::<Value>(&b).ok());
    let st_v = match res {
        Some(m) => {
            let ver = m["version"].as_str().unwrap_or("0").to_string();
            *st(app).manifest.lock().unwrap() = Some(m.clone());
            if cmp_ver(&ver, VERSION) > 0 && m["exe"].is_string() { json!({ "status": "available", "version": ver, "notes": m["notes"], "checked": now_ms() as u64 }) }
            else { json!({ "status": "latest", "checked": now_ms() as u64 }) }
        }
        None if silent => return json!({ "status": "offline" }), // тихо: на экране остаётся прошлый ответ
        None => json!({ "status": "offline" }),
    };
    set_update(app, st_v.clone());
    st(app).update.lock().unwrap().clone()
}
fn update_download(app: &AppHandle) -> Value {
    if cfg!(debug_assertions) { return json!({"status":"idle","current":VERSION}); }
    let Some(m) = st(app).manifest.lock().unwrap().clone() else { return st(app).update.lock().unwrap().clone() };
    let ver = m["version"].as_str().unwrap_or("").to_string();
    set_update(app, json!({ "status": "downloading", "version": ver }));
    let exe = std::env::current_exe().unwrap_or_default();
    let tmp = exe.with_extension("exe.new");
    let file = m["exe"].as_str().unwrap_or("GlassDesk.exe");
    let url = if file.starts_with("http") { file.to_string() } else { raw_url(app, file) };
    let tmp_s = tmp.to_string_lossy().to_string();
    let ok = curl(&["-fsSL", "--max-time", "300", "-o", &tmp_s, &url]).is_some();
    let good = ok && match m["sha256"].as_str() {
        Some(h) => { use sha2::{Digest, Sha256}; std::fs::read(&tmp).map(|b| format!("{:x}", Sha256::digest(&b)) == h).unwrap_or(false) }
        None => true,
    };
    if good { set_update(app, json!({ "status": "ready", "version": ver })); }
    else { let _ = std::fs::remove_file(&tmp); set_update(app, json!({ "status": "error", "error": "не удалось скачать, попробуй ещё раз" })); }
    st(app).update.lock().unwrap().clone()
}
fn update_apply(app: &AppHandle) {
    if cfg!(debug_assertions) { return; }
    let exe = std::env::current_exe().unwrap_or_default();
    let tmp = exe.with_extension("exe.new");
    let script = format!("ping 127.0.0.1 -n 3 >nul & move /y \"{}\" \"{}\" >nul & start \"\" \"{}\" --updated", tmp.display(), exe.display(), exe.display());
    run_cmd_later(&script);
    quit(app);
}
fn run_cmd_later(script: &str) {
    use std::os::windows::process::CommandExt;
    let _ = std::process::Command::new("cmd.exe").raw_arg(format!("/d /s /c \"{script}\"")).creation_flags(win::NO_WINDOW | 0x0000_0008).spawn();
}

fn quit(app: &AppHandle) {
    let s = st(app);
    s.quitting.store(true, SeqCst);
    s.audio_quit.store(true, SeqCst);
    save(&s);
    if s.taskbar_hidden.swap(false, SeqCst) { restore_taskbar(app); }
    app.exit(0);
}

/* ---------------- Применить настройки ---------------- */
fn apply_all(app: &AppHandle) {
    let s = st(app);
    if !s.recovering.load(SeqCst) { sync_dock(app); sync_bar(app); }
    s.snow_active.store(s.cfg.lock().unwrap()["effects"]["snow"].as_bool().unwrap_or(false), SeqCst);
    let (hide_tb, autostart) = { let c = s.cfg.lock().unwrap(); (c["system"]["hideTaskbar"].as_bool().unwrap_or(false), c["system"]["autostart"].as_bool().unwrap_or(true)) };
    if hide_tb != s.taskbar_hidden.load(SeqCst) {
        s.taskbar_hidden.store(hide_tb, SeqCst);
        let a = app.clone();
        std::thread::spawn(move || { win::com_init(); if hide_tb { hide_taskbar(&a); } else { restore_taskbar(&a); } std::thread::sleep(Duration::from_millis(300)); if !st(&a).recovering.load(SeqCst) { sync_dock(&a); } });
    }
    #[cfg(not(debug_assertions))]
    if let Ok(exe) = std::env::current_exe() { win::set_autostart(autostart, &exe); }
    #[cfg(debug_assertions)]
    let _ = autostart;
}

/* ================= Команды для JS ================= */
#[tauri::command]
fn get_state(app: AppHandle, window: WebviewWindow) -> Value {
    let s = st(&app);
    let pos = window.outer_position().map(|p| { let sc = window.scale_factor().unwrap_or(1.0); json!({ "x": p.x as f64 / sc, "y": p.y as f64 / sc }) }).unwrap_or(json!({ "x": 0, "y": 0 }));
    let installed = std::env::current_exe().map(|e| e.starts_with(install_dir())).unwrap_or(false);
    let d = displays::for_window(&s, window.label());
    let wall = if window.label() == "settings" { settings_wall(&app,&displays::all(&s)) } else { wall_state(&app,&d) };
    json!({ "config": cfg_get(&app), "wallpaper": wall, "screen": d.id,
            "covered": d.covered.load(SeqCst) || !d.panels.load(SeqCst) || s.hidden.load(SeqCst),
            "previewNumber": preview_update::build(), "winPos": pos, "editMode": s.edit.load(SeqCst),
            "sizes": defaults::sizes(), "types": defaults::types(), "presets": defaults::presets(), "version": VERSION, "preview": cfg!(debug_assertions), "installed": installed })
}
#[tauri::command]
async fn config_set(app: AppHandle, patch: Value) -> Value {
    let s = st(&app);
    { let mut c = s.cfg.lock().unwrap(); defaults::merge(&mut c, &patch); }
    save(&s);
    if ["dock", "bar", "system", "effects"].iter().any(|k| patch.get(*k).is_some()) {
        apply_all(&app);
    }
    broadcast_cfg(&app);
    cfg_get(&app)
}
#[tauri::command]
fn widget_add(app: AppHandle, window: WebviewWindow, kind: String, size: String, opts: Option<Value>, screen: Option<usize>) -> String {
    let types = defaults::types();
    let Some(t) = types.get(&kind) else { return String::new() };
    let sizes: Vec<String> = t["sizes"].as_array().unwrap().iter().filter_map(|x| x.as_str().map(String::from)).collect();
    let size = if sizes.contains(&size) { size } else { sizes[0].clone() };
    let s = st(&app);
    let id = screen.unwrap_or_else(|| displays::for_window(&s,window.label()).id);
    let Some(d) = displays::all(&s).iter().find(|d|d.id == id).cloned() else { return String::new() };
    let (x,y) = free_spot(&app, &size, &d);
    let mut opts = opts.unwrap_or(json!({}));
    if kind == "countdown" && opts["events"].is_null() { opts = json!({ "events": [{ "id": defaults::uid("c"), "title": "Новый год", "date": "2027-01-01T00:00" }], "style": "flip" }); }
    if kind == "pomodoro" && opts["timers"].is_null() { opts = json!({ "timers": [{ "id": defaults::uid("t"), "name": "Таймер 1", "min": 25 }, { "id": defaults::uid("t"), "name": "Таймер 2", "min": 5 }] }); }
    if kind == "notes" && opts["notes"].is_null() { opts = json!({ "notes": [{ "id": defaults::uid("n"), "title": "", "text": "", "updated": 0 }], "cur": 0 }); }
    if kind == "text" && opts["text"].is_null() { opts = json!({ "text": "peace\nof mind" }); }
    if kind == "music" && opts["style"].is_null() { opts["style"] = json!("cover"); }
    let id = defaults::uid("w");
    s.cfg.lock().unwrap()["widgets"].as_array_mut().unwrap().push(json!({ "id": id, "type": kind, "size": size, "screen": d.id, "x": x, "y": y, "opts": opts }));
    save(&s);
    broadcast_cfg(&app);
    id
}
#[tauri::command]
fn widget_update(app: AppHandle, id: String, patch: Value) { widget_mut(&app, &id, |w| defaults::merge(w, &patch)); }
#[tauri::command]
fn widget_remove(app: AppHandle, id: String) {
    let s = st(&app);
    s.cfg.lock().unwrap()["widgets"].as_array_mut().unwrap().retain(|w| w["id"] != json!(id));
    save(&s);
    broadcast_cfg(&app);
}
#[tauri::command]
fn widget_photo(app: AppHandle, id: String) {
    let a = app.clone();
    app.dialog().file().set_title("Выбери фото (можно несколько)").add_filter("Изображения", &["jpg", "jpeg", "png", "webp", "gif", "bmp"]).pick_files(move |files| {
        if let Some(files) = files {
            let paths: Vec<String> = files.into_iter().filter_map(|f| f.into_path().ok()).map(|p| p.to_string_lossy().to_string()).collect();
            add_photos(&a, &id, paths);
        }
    });
}
#[tauri::command]
fn photos_add(app: AppHandle, id: String, paths: Vec<String>) { add_photos(&app, &id, paths); }
#[tauri::command]
fn photos_clear(app: AppHandle, id: String) { widget_mut(&app, &id, |w| { w["opts"]["files"] = json!([]); }); }
#[tauri::command]
fn restore_screens() {
    win::DISPLAY_EVENTS.fetch_or(screens::MANUAL,SeqCst);
}
#[tauri::command]
fn set_edit_mode_cmd(app: AppHandle, v: bool) { set_edit_mode(&app, v); }
#[tauri::command]
async fn open_settings_cmd(app: AppHandle, section: Option<String>) { open_settings(&app, section); }
#[tauri::command]
fn win_close(window: WebviewWindow) { let _ = window.close(); }
#[tauri::command]
fn win_min(window: WebviewWindow) { let _ = window.minimize(); }
#[tauri::command]
fn win_max(window: WebviewWindow) { if window.is_maximized().unwrap_or(false) { let _ = window.unmaximize(); } else { let _ = window.maximize(); } }
#[tauri::command]
fn pointer_set(app: AppHandle, name: String, pixels: Vec<u8>, hotspot: [u8;2], size:u8) -> Result<(),String> {
    let s = st(&app);
    if name == "system" {
        win::reset_pointer()?;
    } else {
        if name.len()>24 || !name.bytes().all(|b| b.is_ascii_lowercase()) { return Err("Invalid name".into()); }
        let path = s.data.join("pointer.cur");
        std::fs::write(&path,cursor_file::cursor_file(&pixels,hotspot,size)?).map_err(|e|e.to_string())?;
        win::set_pointer(&path)?;
    }
    let mut c = s.cfg.lock().unwrap();
    if name!="system" { c["pointerSize"]=json!(size); }
    c["pointerPack"] = json!(name);
    c["globalPointer"] = json!(name!="system");
    drop(c);
    save(&s); broadcast_cfg(&app);
    Ok(())
}
#[tauri::command]
fn app_quit(app: AppHandle) { quit(&app); }
#[tauri::command]
fn media_ctl(app: AppHandle, action: String) { if let Some(tx) = st(&app).media_tx.lock().unwrap().as_ref() { let _ = tx.send(action); } }
#[tauri::command]
fn set_hit_rects(app: AppHandle, window: WebviewWindow, rects: Vec<Rect>) { st(&app).hits.lock().unwrap().insert(window.label().to_string(), rects); }
#[tauri::command]
async fn dock_launch(app: AppHandle, window: WebviewWindow, id: String, target: Option<(f64, f64)>) {
    let s = st(&app);
    preview_off(&app);
    // программа уже открыта — показываем её окно (или сворачиваем, если оно и так впереди), а не запускаем вторую
    let open = s.run.lock().unwrap().get(&id).cloned();
    if let Some(h) = open.filter(|h| *h != 0) {
        let front = *s.last_fg.lock().unwrap() == h;
        if front && s.cfg.lock().unwrap()["dockAnimation"].as_bool().unwrap_or(true) {
            let geo = s.geo.lock().unwrap().get(window.label()).cloned();
            if let (Some((wx, wy, scale)), Some((x, y))) = (geo, target) {
                let dest = (wx + (x * scale).round() as i32, wy + (y * scale).round() as i32);
                std::thread::spawn(move || {
                    if !preview::minimize(h, dest) { win::toggle_window(h, true); }
                });
                return;
            }
        }
        win::toggle_window(h, front);
        return;
    }
    let it = { let c = s.cfg.lock().unwrap(); c["dock"]["items"].as_array().and_then(|a| a.iter().find(|x| x["id"] == json!(id)).cloned()) };
    if let Some(it) = it { launch_item(&app, &it); } else if id == "trash" { launch_item(&app, &json!({ "builtin": "trash" })); }
}
fn preview_off(app: &AppHandle) {
    let s = st(app);
    s.pv_want.store(false, SeqCst);
    if preview::visible() { preview::hide(); }
    let name = screens::label("dock",s.pv_owner.load(SeqCst));
    let _ = app.emit_to(name.as_str(), "dock:hold", false);
}
/// Навели на значок открытой программы — показываем её окна. x — середина значка, y — низ окошка (в точках страницы)
#[tauri::command]
fn dock_preview(app: AppHandle, window: WebviewWindow, id: Option<String>, x: f64, y: f64) {
    let s = st(&app);
    let d = displays::for_window(&s, window.label());
    if d.id != s.pv_owner.load(SeqCst) {
        if id.is_none() { return; }
        preview_off(&app);
        s.pv_owner.store(d.id, SeqCst);
    }
    let on = s.cfg.lock().unwrap()["dockPreview"].as_bool().unwrap_or(true) && !d.library(&s);
    let list: Vec<isize> = match &id { Some(i) if on => s.wins.lock().unwrap().get(i).cloned().unwrap_or_default().into_iter().filter(|h| win::alive(*h)).collect(), _ => vec![] };
    let geo = s.geo.lock().unwrap().get(window.label()).cloned();
    let (Some((wx, wy, sc)), false) = (geo, list.is_empty()) else { s.pv_want.store(false, SeqCst); return };
    let m = d.mon;
    s.pv_want.store(true, SeqCst);
    preview::show(list.into_iter().map(|h| (h, win::window_title(h))).collect(), wx + (x * sc).round() as i32, wy + (y * sc).round() as i32, sc, m.x, m.x + m.w);
    let _ = app.emit_to(window.label(), "dock:hold", true);
}
/// Картинка того, что под панелью. Ответ: [вид, ширина, высота] + RGBA. Вид: 0 — нельзя, 1 — не изменилось, 2 — новый кадр
#[tauri::command]
async fn dock_backdrop(app: AppHandle, window: WebviewWindow, rect: Rect) -> tauri::ipc::Response {
    let head = |k: u32, w: i32, h: i32| { let mut v = Vec::with_capacity(12); for x in [k, w as u32, h as u32] { v.extend_from_slice(&x.to_le_bytes()); } v };
    let no = || tauri::ipc::Response::new(head(0, 0, 0));
    let s = st(&app);
    let Some((wx, wy, sc)) = s.geo.lock().unwrap().get(window.label()).cloned() else { return no() };
    let d = displays::for_window(&s, window.label());
    let fresh = { let mut b = d.back.lock().unwrap(); b.at = Some(Instant::now()); !b.excl };
    if fresh {
        let Some(h) = hwnd_of(&window) else { return no() };
        if !win::exclude_from_capture(h, true) { return no(); }
        { let mut b = d.back.lock().unwrap(); b.excl = true; b.sum = 0; }
        std::thread::sleep(Duration::from_millis(45)); // Windows нужно пару кадров, чтобы убрать панель из снимка
    }
    let (x, y, w, h) = ((wx as f64 + rect.x * sc).round() as i32, (wy as f64 + rect.y * sc).round() as i32, (rect.w * sc).round() as i32, (rect.h * sc).round() as i32);
    let Some(px) = win::grab(x, y, w, h) else { return no() };
    let mut sum: u64 = 0xcbf29ce484222325;
    for c in px.chunks_exact(8).step_by(3) { sum = (sum ^ u64::from_le_bytes([c[0], c[1], c[2], c[3], c[4], c[5], c[6], c[7]])).wrapping_mul(0x100000001b3); }
    { let mut b = d.back.lock().unwrap(); if b.sum == sum && b.size == (w, h) { return tauri::ipc::Response::new(head(1, w, h)); } b.sum = sum; b.size = (w, h); }
    let mut out = head(2, w, h);
    out.extend_from_slice(&px);
    tauri::ipc::Response::new(out)
}
#[tauri::command]
fn dock_context(app: AppHandle, window: WebviewWindow, id: Option<String>) {
    let s = st(&app);
    let it = id.as_ref().and_then(|id| { let c = s.cfg.lock().unwrap(); c["dock"]["items"].as_array().and_then(|a| a.iter().find(|x| x["id"] == json!(id)).cloned()) });
    let Ok(menu) = Menu::new(&app) else { return };
    let running = id.as_ref().map(|i| s.run.lock().unwrap().contains_key(i)).unwrap_or(false);
    let add = |mid: String, label: &str| { if let Ok(i) = MenuItem::with_id(&app, mid, label, true, None::<&str>) { let _ = menu.append(&i); } };
    if let Some(i) = id.as_ref().filter(|i| i.starts_with("r-")) {
        add(format!("dctx:pin:{i}"), "Закрепить на панели");
        add(format!("dctx:close:{i}"), "Закрыть окно");
        if let Ok(sep) = PredefinedMenuItem::separator(&app) { let _ = menu.append(&sep); }
    }
    if let Some(it) = &it {
        let iid = it["id"].as_str().unwrap_or("");
        add(format!("dctx:open:{iid}"), "Открыть");
        if it["path"].as_str().map(|p| p.len() > 2 && &p[1..2] == ":").unwrap_or(false) { add(format!("dctx:folder:{iid}"), "Показать в папке"); }
        if it["builtin"].is_null() || it["builtin"] == "wsettings" { add(format!("dctx:icon:{iid}"), "Сменить иконку…"); }
        if it["builtin"] != "settings" { add(format!("dctx:remove:{iid}"), "Открепить от панели"); }
        if running { add(format!("dctx:close:{iid}"), "Закрыть окно"); }
        if let Ok(sep) = PredefinedMenuItem::separator(&app) { let _ = menu.append(&sep); }
    }
    add("dctx:lib:".into(), "Библиотека приложений");
    add("dctx:add:".into(), "Закрепить программу…");
    add("dctx:settings:".into(), "Настройки панели");
    let _ = window.popup_menu(&menu);
}
#[tauri::command]
fn dock_add(app: AppHandle, paths: Vec<String>) { std::thread::spawn(move || add_dock_paths(&app, paths)); }
#[tauri::command]
fn dock_pick(app: AppHandle) { pick_dock_apps(&app); }
fn pick_dock_apps(app: &AppHandle) {
    let a = app.clone();
    app.dialog().file().set_title("Добавить приложение в док").add_filter("Программы и ярлыки", &["exe", "lnk", "url", "bat", "cmd"]).pick_files(move |files| {
        if let Some(files) = files {
            let paths: Vec<String> = files.into_iter().filter_map(|f| f.into_path().ok()).map(|p| p.to_string_lossy().to_string()).collect();
            let a2 = a.clone();
            std::thread::spawn(move || add_dock_paths(&a2, paths));
        }
    });
}
#[tauri::command]
fn dock_remove(app: AppHandle, id: String) {
    let s = st(&app);
    s.cfg.lock().unwrap()["dock"]["items"].as_array_mut().unwrap().retain(|x| x["id"] != json!(id));
    save(&s); broadcast_cfg(&app);
}
#[tauri::command]
fn dock_move(app: AppHandle, id: String, to: i64) {
    let s = st(&app);
    {
        let mut c = s.cfg.lock().unwrap();
        let items = c["dock"]["items"].as_array_mut().unwrap();
        if let Some(from) = items.iter().position(|x| x["id"] == json!(id)) {
            let it = items.remove(from);
            let to = to.clamp(0, items.len() as i64) as usize;
            items.insert(to, it);
        }
    }
    save(&s); broadcast_cfg(&app);
}
#[tauri::command]
async fn library_open(app: AppHandle) { open_library(&app); }
#[tauri::command]
fn library_close(app: AppHandle) { close_library(&app); }
#[tauri::command]
fn library_closed_cmd(app: AppHandle, window: WebviewWindow) { library_closed(&app,window); }
#[tauri::command]
fn apps_list(app: AppHandle) -> Value { scan_apps(&app, false); apps_for_js(&st(&app)) }
#[tauri::command]
fn apps_rescan(app: AppHandle) -> Value { scan_apps(&app, true); apps_for_js(&st(&app)) }
#[tauri::command]
fn apps_launch(app: AppHandle, id: String) {
    let a = st(&app).apps.lock().unwrap().iter().find(|x| x["id"] == json!(id)).cloned();
    if let Some(a) = a { launch_app_value(&a); }
    close_library(&app);
}
#[tauri::command]
fn apps_context(app: AppHandle, window: WebviewWindow, id: String) {
    let Ok(menu) = Menu::new(&app) else { return };
    for (mid, label) in [(format!("actx:open:{id}"), "Открыть"), (format!("actx:dock:{id}"), "Закрепить на панели"), (format!("actx:folder:{id}"), "Показать в папке")] {
        if let Ok(i) = MenuItem::with_id(&app, mid, label, true, None::<&str>) { let _ = menu.append(&i); }
    }
    let _ = window.popup_menu(&menu);
}
#[tauri::command]
fn launch_app(app_v: Value) { launch_app_value(&app_v); }
#[tauri::command]
async fn wall_catalog(topic: String, page: u32) -> Result<Value, String> {
    if topic.len()>160 || !topic.chars().all(|c| c.is_alphanumeric() || matches!(c,' '|'-'|'_')) || !(1..=1000).contains(&page) {
        return Err("Invalid selection".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let topic = match topic.as_str() {
            "mist" => "forest%20fog",
            "koi" => "koi%20fish",
            "sakura" => "cherry%20blossom",
            other => other,
        };
        let topic: String = topic.bytes().map(|b| if b.is_ascii_alphanumeric() || b == b'%' { (b as char).to_string() } else { format!("%{b:02X}") }).collect();
        let url = format!("https://wallhaven.cc/api/v1/search?q={topic}&categories=110&purity=100&atleast=1920x1080&ratios=landscape&sorting=favorites&page={page}");
        let bytes = curl(&["-q","-fsS","--max-time","18","--max-filesize","1048576",&url]).ok_or("Wallhaven unavailable")?;
        let data: Value = serde_json::from_slice(&bytes).map_err(|_| "Bad response")?;
        let mut items = Vec::new();
        for row in data["data"].as_array().ok_or("Missing list")?.iter().take(24) {
            let id = row["id"].as_str().unwrap_or("");
            if id.len()!=6 || !id.bytes().all(|c| c.is_ascii_alphanumeric()) || row["purity"]!="sfw" { continue; }
            let ext = match row["file_type"].as_str() { Some("image/jpeg")=>"jpg", Some("image/png")=>"png", _=>continue };
            items.push(json!({"id":id,"ext":ext,"w":row["dimension_x"],"h":row["dimension_y"]}));
        }
        Ok::<Value,String>(json!({"items":items, "last":data["meta"]["last_page"]}))
    }).await.map_err(|e| e.to_string())?
}
#[tauri::command]
fn wall_art(app: AppHandle, request: tauri::ipc::Request<'_>) -> Result<(), String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else { return Err("JPEG required".into()) };
    if bytes.len() > 16 * 1024 * 1024 || !bytes.starts_with(&[255,216,255]) || !bytes.ends_with(&[255,217]) {
        return Err("Invalid JPEG".into());
    }
    set_wall_bytes(&app, bytes, "jpg")
}
#[tauri::command]
fn wall_file(app: AppHandle, file: Option<String>) {
    match file {
        Some(f) => { std::thread::spawn(move || set_wall_path(&app, &f)); }
        None => {
            let a = app.clone();
            app.dialog().file().set_title("Выбери обои").add_filter("Изображения", &["jpg", "jpeg", "png", "webp", "bmp"]).pick_file(move |f| {
                if let Some(p) = f.and_then(|f| f.into_path().ok()) { let a2 = a.clone(); std::thread::spawn(move || set_wall_path(&a2, &p.to_string_lossy())); }
            });
        }
    }
}
#[tauri::command]
fn wall_system(app: AppHandle) {
    let s = st(&app);
    s.cfg.lock().unwrap()["wallpaper"] = json!({ "mode": "system", "file": null });
    s.wall.lock().unwrap().1 = 0;
    save(&s);
    refresh_wall(&app);
    broadcast_cfg(&app);
}
#[tauri::command]
fn wall_fit(app: AppHandle) {
    let Ok(_guard) = WALL_WRITE.lock() else { return };
    let s = st(&app);
    let (mode, file) = { let c = s.cfg.lock().unwrap(); (c["wallpaper"]["mode"].as_str().unwrap_or("").to_string(), c["wallpaper"]["file"].as_str().map(String::from)) };
    let p = if mode == "file" { file.map(PathBuf::from) } else { Some(s.data.join("wall").join("system.jpg")) };
    if let Some(p) = p.filter(|p| p.exists()) {
        if mode == "file" { let _ = wallpaper::apply(&p); }
        else { let dst = s.data.join("wall").join(format!("fit-{}.jpg", now_ms())); if std::fs::copy(&p, &dst).is_ok() { let _ = wallpaper::apply(&dst); } }
    }
    refresh_wall(&app);
}
#[tauri::command]
async fn reset_all(app: AppHandle) {
    let _ = win::reset_pointer();
    let s = st(&app);
    *s.cfg.lock().unwrap() = defaults::default_config(work_area_logical(&app));
    save(&s);
    set_edit_mode(&app, false);
    apply_all(&app);
    broadcast_cfg(&app);
    refresh_wall(&app);
    let a = app.clone();
    std::thread::spawn(move || ensure_dock_icons(&a));
}
#[tauri::command]
fn uninstall(app: AppHandle) {
    if cfg!(debug_assertions) { quit(&app); return; }
    let s = st(&app);
    if let Ok(exe) = std::env::current_exe() { win::set_autostart(false, &exe); }
    let _ = std::fs::remove_file(start_menu_lnk());
    let _ = std::fs::remove_file(desktop_lnk());
    if s.taskbar_hidden.swap(false, SeqCst) { restore_taskbar(&app); }
    let mut dirs = vec![s.data.clone()];
    if std::env::current_exe().map(|e| e.starts_with(install_dir())).unwrap_or(false) { dirs.push(install_dir()); }
    let cmd = format!("ping 127.0.0.1 -n 4 >nul & {}", dirs.iter().map(|d| format!("rmdir /s /q \"{}\"", d.display())).collect::<Vec<_>>().join(" & "));
    run_cmd_later(&cmd);
    s.quitting.store(true, SeqCst);
    app.exit(0);
}
#[tauri::command]
fn update_state(app: AppHandle) -> Value { st(&app).update.lock().unwrap().clone() }
#[tauri::command]
async fn update_check_cmd(app: AppHandle) -> Value {
    tauri::async_runtime::spawn_blocking(move || update_check(&app,false)).await.unwrap_or_else(|_|json!({"status":"offline"}))
}
#[tauri::command]
async fn preview_install_cmd(app: AppHandle, window: WebviewWindow, number: u64) -> Value {
    if window.label() != "settings" || preview_update::build().is_none() {
        return json!({"status":"error","error":"Установка Preview недоступна в этой сборке."});
    }
    tauri::async_runtime::spawn_blocking(move || install_preview(&app,number)).await
        .unwrap_or_else(|_|json!({"status":"error","error":"Не удалось установить обновление."}))
}
#[tauri::command]
async fn update_download_cmd(app: AppHandle) -> Value { update_download(&app) }
#[tauri::command]
fn update_apply_cmd(app: AppHandle) { update_apply(&app); }
#[tauri::command]
fn media_seek(app: AppHandle, pos: f64) { if let Some(tx) = st(&app).media_tx.lock().unwrap().as_ref() { let _ = tx.send(format!("seek:{pos}")); } }
#[tauri::command]
fn media_focus(app: AppHandle) -> bool {
    let id = st(&app).last_media.lock().unwrap()["app"].as_str().unwrap_or("").to_string();
    win::focus_app(&id)
}
fn cal_file(app: &AppHandle, id: &str) -> PathBuf {
    let safe: String = id.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_').collect();
    st(app).data.join("calendars").join(format!("{safe}.ics"))
}
/// Скачать расписание по ссылке (iCal / .ics / webcal://) и сохранить — потом работает и без интернета
#[tauri::command]
async fn cal_fetch(app: AppHandle, id: String, url: String) -> Result<String, String> {
    let mut u = url.trim().to_string();
    if let Some(rest) = u.strip_prefix("webcal://") { u = format!("https://{rest}"); }
    let keep = |text: &str| { let f = cal_file(&app, &id); let _ = std::fs::create_dir_all(f.parent().unwrap()); let _ = std::fs::write(&f, text); };
    if let Some(src) = tahvel::source(&u) {
        // школьное расписание: собираем все страницы ответа в один список
        let src = src?;
        let mut all: Vec<Value> = vec![];
        for page in 0..12 {
            let v = curl(&["-fsSL", "--max-time", "30", "-A", "Mozilla/5.0 GlassDesk", "-H", "Accept: application/json", &tahvel::page_url(&src, now_ms(), page)])
                .and_then(|b| serde_json::from_slice::<Value>(&b).ok()).ok_or_else(|| "Сайт школы не ответил. Попробуй позже".to_string())?;
            let Some(l) = v["content"].as_array() else { return Err("Сайт школы ответил непонятно".into()) };
            all.extend(l.iter().map(|e| json!({ "id": e["id"], "date": e["date"], "from": e["timeStart"], "to": e["timeEnd"], "ru": e["nameRu"], "et": e["nameEt"], "note": e["addInfo"],
                "rooms": e["rooms"].as_array().map(|r| r.iter().map(|x| x["roomCode"].clone()).collect::<Vec<_>>()), "teachers": e["teachers"].as_array().map(|r| r.iter().map(|x| x["name"].clone()).collect::<Vec<_>>()),
                "group": e["studentGroups"].as_array().and_then(|g| g.iter().find(|x| x["uuid"].as_str().map(|u| u.eq_ignore_ascii_case(&src.group)).unwrap_or(false))).map(|x| x["code"].clone()) })));
            if v["last"].as_bool().unwrap_or(true) || l.is_empty() { break; }
        }
        let text = json!({ "tahvel": all }).to_string();
        keep(&text);
        return Ok(text);
    }
    if !u.starts_with("http://") && !u.starts_with("https://") { return Err("Ссылка должна начинаться с https://".into()); }
    let bytes = curl(&["-fsSL", "--max-time", "30", "-A", "Mozilla/5.0 GlassDesk", &u]).ok_or_else(|| "Не получилось скачать — проверь ссылку и интернет".to_string())?;
    let text = String::from_utf8_lossy(&bytes).to_string();
    if !text.contains("BEGIN:VCALENDAR") { return Err("На этой странице нет расписания, которое я умею читать. Подойдёт Tahvel (страница группы) или ссылка .ics".into()); }
    keep(&text);
    Ok(text)
}
#[tauri::command]
fn cal_cached(app: AppHandle, id: String) -> Option<String> { std::fs::read_to_string(cal_file(&app, &id)).ok() }
#[tauri::command]
fn cal_remove(app: AppHandle, id: String) { let _ = std::fs::remove_file(cal_file(&app, &id)); }

#[tauri::command]
fn notify(title: String, body: String) { win::toast(AUMID, &title, &body); }
#[tauri::command]
fn open_url(url: String) { if url.starts_with("http") { win::shell_open(&url); } }

/* ---------------- Меню (док, библиотека, трей) ---------------- */
fn on_menu(app: &AppHandle, id: &str) {
    let mut parts = id.splitn(3, ':');
    let (kind, action, arg) = (parts.next().unwrap_or(""), parts.next().unwrap_or(""), parts.next().unwrap_or("").to_string());
    let s = st(app);
    match (kind, action) {
        ("tray", "settings") => open_settings(app, None),
        ("tray", "lib") => open_library(app),
        ("tray", "update") => {
            open_settings(app, Some("system".into()));
            if preview_update::build().is_some() && s.update.lock().unwrap()["status"] != "available" {
                let a = app.clone();
                std::thread::spawn(move || { update_check(&a,false); });
            }
        }
        ("tray", "restore") => restore_screens(),
        ("tray", "edit") => { let v = !s.edit.load(SeqCst); set_edit_mode(app, v); }
        ("tray", "hide") => { let v = !s.hidden.load(SeqCst); set_widgets_hidden(app, v); }
        ("tray", "quit") => quit(app),
        ("dctx", a) => {
            let it = { let c = s.cfg.lock().unwrap(); c["dock"]["items"].as_array().and_then(|x| x.iter().find(|i| i["id"] == json!(arg)).cloned()) };
            match a {
                "open" => if let Some(it) = it { launch_item(app, &it); },
                "folder" => if let Some(p) = it.as_ref().and_then(|i| i["path"].as_str()) { win::show_in_folder(p); },
                "remove" => { s.cfg.lock().unwrap()["dock"]["items"].as_array_mut().unwrap().retain(|x| x["id"] != json!(arg)); save(&s); broadcast_cfg(app); }
                "icon" => {
                    let a2 = app.clone();
                    app.dialog().file().set_title("Иконка").add_filter("Картинки", &["png", "jpg", "jpeg", "webp", "ico"]).pick_file(move |f| {
                        let Some(p) = f.and_then(|f| f.into_path().ok()) else { return };
                        let s = st(&a2);
                        let dir = s.data.join("icons"); let _ = std::fs::create_dir_all(&dir);
                        let dst = dir.join(format!("{arg}-custom.{}", p.extension().map(|e| e.to_string_lossy().to_string()).unwrap_or("png".into())));
                        if std::fs::copy(&p, &dst).is_ok() {
                            let mut c = s.cfg.lock().unwrap();
                            if let Some(it) = c["dock"]["items"].as_array_mut().and_then(|x| x.iter_mut().find(|i| i["id"] == json!(arg))) {
                                it["icon"] = json!(format!("{}?v={}", asset_url(&dst), now_ms()));
                                if it["builtin"] == "wsettings" { it["builtin"] = Value::Null; }
                            }
                            drop(c); save(&s); broadcast_cfg(&a2);
                        }
                    });
                }
                "pin" => pin_opened(app, &arg, None),
                "close" => if let Some(h) = s.run.lock().unwrap().get(&arg).cloned() { win::close_window(h); },
                "lib" => open_library(app),
                "add" => pick_dock_apps(app),
                "settings" => open_settings(app, Some("dock".into())),
                _ => {}
            }
        }
        ("actx", a) => {
            let item = s.apps.lock().unwrap().iter().find(|x| x["id"] == json!(arg)).cloned();
            let Some(item) = item else { return };
            match a {
                "open" => { launch_app_value(&item); close_library(&app); }
                "folder" => if item["kind"] == "file" { win::show_in_folder(item["launch"].as_str().unwrap_or("")); },
                "dock" => pin_app(app, &item, None),
                _ => {}
            }
        }
        _ => {}
    }
}

/* ---------------- Фоновые потоки ---------------- */
fn update_hit_tests(app: &AppHandle, s: &St, d: &Display, cx: i32, cy: i32) {
    for label in d.labels() {
        let bar = label == d.bar;
        if (label == d.desktop && (s.edit.load(SeqCst) || s.hidden.load(SeqCst))) ||
           (label == d.dock && d.library(s)) { continue; }
        let Some((wx,wy,sc)) = s.geo.lock().unwrap().get(label).copied() else { continue };
        let inside = d.mon.contains(cx,cy) && s.hits.lock().unwrap().get(label).into_iter().flatten().any(|r| {
            let (x,y) = ((cx - wx) as f64/sc, (cy - wy) as f64/sc);
            x >= r.x && x <= r.x+r.w && y >= r.y && y <= r.y+r.h
        });
        let prev = s.inside.lock().unwrap().get(label).copied().unwrap_or(false);
        if inside == prev || (bar && prev && sys::mouse_down()) { continue; }
        s.inside.lock().unwrap().insert(label.into(), inside);
        if let Some(w) = app.get_webview_window(label) {
            if bar { if let Some(h) = hwnd_of(&w) { win::click_through(h,!inside); } }
            else { let _ = w.set_ignore_cursor_events(!inside); }
        }
        let _ = app.emit_to(label, "hit", inside);
    }
}

fn update_bar(app: &AppHandle, s: &St, d: &Display, x: i32, y: i32) -> bool {
    let label = d.bar.as_str();
    let Some(w) = app.get_webview_window(label) else { return false };
    let h = hwnd_of(&w);
    let ring = s.alarm.lock().unwrap().is_some();
    let full = !ring && (*d.fg.lock().unwrap() == "full" || d.library(s));
    let inside = s.inside.lock().unwrap().get(label).copied().unwrap_or(false);
    let force = ring || (!full && s.cfg.lock().unwrap()["bar"]["mode"] == "always");
    let input = bar::In { y: d.mon.bar_distance(x,y), inside, down:sys::mouse_down(), full,
        force, open:d.bar_open.load(SeqCst), real:h.map(win::is_visible).unwrap_or(false) };
    let (actions,shown) = {
        let mut state = d.bar_state.lock().unwrap();
        (state.step(input),state.shown())
    };
    for act in actions {
        if act != bar::Act::SlideIn { d.bar_open.store(false, SeqCst); }
        match act {
            bar::Act::Show => {
                if let Some(h) = h { win::show_quiet(h,true); }
                let _ = app.emit_to(label, "bar:vis", true);
                poke(app);
            }
            bar::Act::SlideIn => { let _ = app.emit_to(label, "bar:vis", true); }
            bar::Act::ClosePanel => { let _ = app.emit_to(label, "bar:close", ()); }
            bar::Act::SlideOut => { let _ = app.emit_to(label, "bar:vis", false); }
            bar::Act::Gone => {
                if let Some(h) = h { win::show_quiet(h,false); }
                let _ = app.emit_to(label, "bar:vis", false);
            }
        }
    }
    if shown { if let Some(h) = h { win::click_through(h,!inside); } }
    shown
}

fn start_threads(app: &AppHandle) {
    // 1) Где мышь: включаем «ловлю» кликов только над виджетами и доком
    let a = app.clone();
    let mut last_cur = (i32::MIN, i32::MIN);
    let mut pv_away = 0u32;
    { let a = app.clone(); preview::start(move |e| { match e { preview::Ev::Open(h) => win::raise(h), preview::Ev::Close(h) => win::close_window(h) } preview_off(&a); }); }
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_millis(35));
        let s = st(&a);
        if s.quitting.load(SeqCst) { break; }
        if s.recovering.load(SeqCst) { last_cur = (i32::MIN,i32::MIN); continue; }
        let (cx, cy) = win::cursor();
        let displays = displays::all(&s);
        let moved = (cx, cy) != last_cur;
        last_cur = (cx, cy);
        let mut bar_visible = false;
        let forced = s.alarm.lock().unwrap().is_some() || s.cfg.lock().unwrap()["bar"]["mode"] == "always";
        let snow = moved && s.snow_active.load(SeqCst) && !s.hidden.load(SeqCst);
        for d in displays.iter().filter(|d|d.surface.load(SeqCst)) {
            let here = d.mon.contains(cx,cy);
            let was = d.hover.swap(here,SeqCst);
            let panels = d.panels.load(SeqCst);
            if here || was {
                // Send one exit coordinate, and release any captured control on mouse-up.
                if !here && sys::mouse_down() { d.hover.store(true,SeqCst); }
                if snow && panels && !d.covered.load(SeqCst) {
                    let pos = s.geo.lock().unwrap().get(&d.desktop).copied();
                    if let Some((wx,wy,sc)) = pos {
                        let _ = a.emit_to(d.desktop.as_str(), "cursor", ((cx-wx) as f64/sc, (cy-wy) as f64/sc));
                    }
                }
                update_hit_tests(&a,&s,d,cx,cy);
            }
            let need_bar = panels && (here || was || forced || d.bar_state.lock().unwrap().shown());
            if need_bar { bar_visible |= update_bar(&a,&s,d,cx,cy); }
        }
        s.bar_vis.store(bar_visible, SeqCst);
        if let Some((l,t,r,b)) = preview::rect() {
            let d = displays.iter().find(|d|d.id == s.pv_owner.load(SeqCst)).unwrap_or(&displays[0]);
            let gap = (34.0 * d.mon.scale) as i32;
            let on = s.pv_want.load(SeqCst) || (cx >= l - 8 && cx <= r + 8 && cy >= t - 8 && cy <= b + gap);
            pv_away = if on && !d.library(&s) && *d.fg.lock().unwrap() != "full" { 0 } else { pv_away + 1 };
            if pv_away >= 7 { pv_away = 0; preview_off(&a); }
        } else { pv_away = 0; }
    });

    // 2) Окна: игра на весь экран — прячем панель; окно под панелью — «умное» скрытие и живой фон стекла
    let a = app.clone();
    std::thread::spawn(move || {
        win::com_init();
        let mut tick: u32 = 0;
        let mut was_shell = false;
        let mut exes: HashMap<u32, String> = HashMap::new();
        let mut targets: HashMap<String, String> = HashMap::new();
        let mut last_run = Value::Null;
        loop {
            std::thread::sleep(Duration::from_millis(180));
            tick += 1;
            let s = st(&a);
            if s.quitting.load(SeqCst) { break; }
            if s.recovering.load(SeqCst) { continue; }
            let fg = win::foreground();
            let own = fg.as_ref().map(|f| f.pid == std::process::id()).unwrap_or(true);
            if !own { *s.last_fg.lock().unwrap() = win::fg_hwnd(); }
            let (n,size,zoom) = { let c = s.cfg.lock().unwrap(); ((c["dock"]["items"].as_array().map(|x| x.len()).unwrap_or(4) + s.opened.lock().unwrap().len()) as f64 + 1.0, c["dock"]["size"].as_f64().unwrap_or(54.0), c["dock"]["magnify"].as_f64().unwrap_or(1.6)) };
            let shell = fg.as_ref().is_some_and(|f| matches!(f.class.as_str(), "Windows.UI.Core.CoreWindow" | "XamlExplorerHostIslandWindow" | "MultitaskingViewFrame" | "ForegroundStaging"));
            if shell != was_shell { was_shell = shell; let _ = a.emit("dock:start",shell); }
            if tick % 6 == 0 { keep_taskbar(&a,shell); }
            let game = fg.as_ref().filter(|f| !own && !shell && !f.iconic &&
                !matches!(f.class.as_str(), "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd") &&
                !win::zoomed(win::fg_hwnd()));
            // Enumerate once per tick, independent of the number of displays.
            let windows = win::windows_list(false);
            let maximized: Vec<_> = windows.iter().filter(|w| !w.iconic && win::zoomed(w.h)).map(|w|w.rect).collect();
            let mut programs = None;
            for d in displays::all(&s).iter().filter(|d|d.panels.load(SeqCst)) {
                let m = d.work_area();
                {
                    let mut b = d.back.lock().unwrap();
                    if b.excl && b.at.map(|t| t.elapsed() > Duration::from_millis(1500)).unwrap_or(true) {
                        b.excl = false; b.sum = 0;
                        drop(b);
                        if let Some(h) = a.get_webview_window(&d.dock).as_ref().and_then(hwnd_of) { win::exclude_from_capture(h,false); }
                    }
                }
                if d.library(&s) { continue; }
                let (dx,dy,dw,dh) = m.dock(size,zoom,s.taskbar_hidden.load(SeqCst));
                let half = ((((size+8.0)*n+40.0)*m.scale/2.0) as i32).min(dw as i32/2);
                let (cx,bottom) = (dx+dw as i32/2,dy+dh as i32);
                let (pl,pr,pt) = (cx-half,cx+half,bottom-((size+32.0)*m.scale) as i32);
                let near = |w: &win::Win| !w.iconic && w.rect.0 < pr && w.rect.2 > pl && w.rect.1 < bottom && w.rect.3 > pt;
                let over = windows.iter().any(near);
                let full = game.is_some_and(|f| m.covered_by(f.rect));
                let covered = full || maximized.iter().any(|rect|m.center_in(*rect));
                if covered != d.covered.swap(covered,SeqCst) || tick % 56 == 0 {
                    let _ = a.emit_to(d.desktop.as_str(), "desk:covered",covered || s.hidden.load(SeqCst));
                }
                let state = if full { "full" }
                    else if over && programs.get_or_insert_with(||win::windows_list(true)).iter().any(near) { "overlap" }
                    else { "none" };
                let prev = std::mem::replace(&mut *d.fg.lock().unwrap(),state);
                if prev != state || tick % 28 == 0 {
                    if let Some(w) = a.get_webview_window(&d.dock) {
                        if full && prev != state { let _ = w.hide(); }
                        else if !full && prev == "full" { let _ = w.show(); let _ = w.set_always_on_top(true); }
                    }
                    let _ = a.emit_to(d.dock.as_str(),"dock:smart",state=="overlap");
                }
                if over != d.over.swap(over,SeqCst) || tick % 28 == 0 { let _ = a.emit_to(d.dock.as_str(),"dock:over",over); }
            }
            // какие программы открыты — точки в панели
            if tick % 5 == 0 {
                let list = programs.unwrap_or_else(||win::windows_list(true));
                exes.retain(|p, _| list.iter().any(|w| w.pid == *p));
                for w in &list { exes.entry(w.pid).or_insert_with(|| win::exe_of(w.pid)); }
                let items = { let c = s.cfg.lock().unwrap(); c["dock"]["items"].as_array().cloned().unwrap_or_default() };
                let front = *s.last_fg.lock().unwrap();
                let mut map = HashMap::new();
                let mut js = serde_json::Map::new();
                let mut used: Vec<isize> = vec![];
                let mut wins: HashMap<String, Vec<isize>> = HashMap::new(); // все окна каждой программы — для картинок при наведении
                for it in &items {
                    let id = it["id"].as_str().unwrap_or("").to_string();
                    if it["builtin"] == "settings" { if a.get_webview_window("settings").is_some() { js.insert(id, json!(1)); } continue; }
                    let hit: Vec<&win::Win> = list.iter().filter(|w| runs(it, w, exes.get(&w.pid).map(|x| x.as_str()).unwrap_or(""), &mut targets)).collect();
                    used.extend(hit.iter().map(|w| w.h));
                    if !hit.is_empty() { wins.insert(id.clone(), hit.iter().map(|w| w.h).collect()); }
                    if let Some(f) = hit.first() {
                        let act = !own && hit.iter().any(|w| w.h == front && !w.iconic);
                        map.insert(id.clone(), if hit.iter().any(|w| w.h == front) { front } else { f.h });
                        js.insert(id, json!(if act { 2 } else { 1 }));
                    }
                }
                // открытые программы, которых на панели нет: показываем их справа, чтобы можно было закрепить
                let mut open: Vec<Value> = vec![];
                for w in list.iter().filter(|w| !used.contains(&w.h)) {
                    let exe = exes.get(&w.pid).cloned().unwrap_or_default();
                    let Some(it) = opened_item(&s, w, &exe) else { continue };
                    let id = it["id"].as_str().unwrap_or("").to_string();
                    let act = !own && w.h == front && !w.iconic;
                    wins.entry(id.clone()).or_default().push(w.h);
                    if open.iter().any(|x| x["id"] == it["id"]) { if act { map.insert(id.clone(), w.h); js.insert(id, json!(2)); } continue; }
                    if open.len() >= 10 { break; }
                    map.insert(id.clone(), w.h); js.insert(id, json!(if act { 2 } else { 1 }));
                    open.push(it);
                }
                // порядок не прыгает: кто был раньше, тот и стоит раньше
                { let mut o = s.opened.lock().unwrap(); let old: Vec<Value> = o.iter().map(|x| x["id"].clone()).collect();
                  open.sort_by_key(|x| old.iter().position(|i| *i == x["id"]).unwrap_or(99));
                  if *o != open || tick % 60 == 0 { *o = open.clone(); drop(o); let _ = a.emit("dock:open", open); } }
                *s.run.lock().unwrap() = map;
                *s.wins.lock().unwrap() = wins;
                let v = Value::Object(js);
                if v != last_run || tick % 60 == 0 { last_run = v.clone(); let _ = a.emit("dock:running", v); }
            }
        }
    });

    // 3) Музыка: опрос раз в 2.5 с, только если есть виджет «Сейчас играет»
    let a = app.clone();
    let (tx, rx) = channel::<String>();
    *st(app).media_tx.lock().unwrap() = Some(tx);
    std::thread::spawn(move || {
        unsafe { let _ = windows::Win32::System::Com::CoInitializeEx(None, windows::Win32::System::Com::COINIT_MULTITHREADED); }
        let mut m = media::Media::new();
        loop {
            let act = rx.recv_timeout(Duration::from_millis(2500));
            let s = st(&a);
            if s.quitting.load(SeqCst) { break; }
            if let Ok(action) = act { m.control(&action); std::thread::sleep(Duration::from_millis(350)); }
            let need = s.cfg.lock().unwrap()["widgets"].as_array().map(|w| w.iter().any(|x| x["type"] == "music")).unwrap_or(false);
            if !need || s.hidden.load(SeqCst) { s.audio_on.store(false, SeqCst); continue; }
            let mut v = m.poll(&s.data.join("media"));
            s.audio_on.store(v["status"] == "Playing", SeqCst);
            if let Some(p) = v["artPath"].as_str().map(String::from) { v["artUrl"] = json!(asset_url(Path::new(&p))); }
            if *s.last_media.lock().unwrap() != v { *s.last_media.lock().unwrap() = v.clone(); }
            let _ = a.emit("media", v);
        }
    });

    // 3б) Уровни звука для полосок в музыке — работает, только пока что-то играет
    let a = app.clone();
    let (on, q) = (st(app).audio_on.clone(), st(app).audio_quit.clone());
    std::thread::spawn(move || audio::run(on, q, move |b| { let _ = a.emit("audio", b); }));

    // 3в) Заряд, громкость, яркость, Bluetooth и сеть для верхней полоски
    let a = app.clone();
    let (tx, rx) = channel::<String>();
    *st(app).sys_tx.lock().unwrap() = Some(tx);
    std::thread::spawn(move || {
        unsafe { let _ = windows::Win32::System::Com::CoInitializeEx(None, windows::Win32::System::Com::COINIT_MULTITHREADED); }
        let mut br = sys::Bright::new();
        let (mut tick, mut slow) = (0u32, json!({}));
        loop {
            let vis = st(&a).bar_vis.load(SeqCst);
            // полоска спрятана — ничего не опрашиваем, просто ждём
            let mut acts: Vec<String> = if tick == 0 { vec!["poll".into()] } else { rx.recv_timeout(Duration::from_millis(if vis { 900 } else { 5000 })).into_iter().collect() };
            while let Ok(x) = rx.try_recv() { acts.push(x); }
            let s = st(&a);
            if s.quitting.load(SeqCst) { break; }
            // ползунок шлёт много значений подряд — берём последнее каждого вида
            let last = |k: &str| acts.iter().rev().find(|x| x.starts_with(k)).and_then(|x| x[k.len()..].parse::<f32>().ok());
            if let Some(v) = last("vol:") { sys::set_volume(v); }
            if let Some(v) = last("bri:") { br.set(v as i32); }
            if let Some(v) = last("es:") { let e = sys::set_saver(&s.data.join("energy-saver"), v > 0.0).err().unwrap_or(""); let _ = a.emit("es", e); }
            if let Some(v) = last("bt:") { sys::set_radio(true, v > 0.0); }
            if let Some(v) = last("wf:") { sys::set_radio(false, v > 0.0); }
            if acts.iter().any(|x| x == "mute") { sys::toggle_mute(); }
            if !bar_on(&s) { tick = tick.max(1); continue; }
            if acts.is_empty() && !s.bar_vis.load(SeqCst) { continue; }
            let sliding = !acts.is_empty() && acts.iter().all(|x| x.starts_with("vol:") || x.starts_with("bri:"));
            if !sliding && (tick % 6 == 0 || !acts.is_empty()) {
                slow = json!({ "bri": br.get(), "bt": sys::radio_state(true), "wifi": sys::radio_state(false), "net": sys::network(), "bat": sys::battery() });
                if slow["bat"].is_object() { slow["bat"]["es"] = json!(sys::saver_state(&s.data.join("energy-saver"))); }
            }
            if let Some(v) = last("bri:") { slow["bri"] = json!(v as i32); }
            tick += 1;
            let mut v = slow.clone();
            v["vol"] = sys::volume();
            let h = *s.last_fg.lock().unwrap();
            v["lang"] = json!(sys::lang(if h != 0 { h } else { win::fg_hwnd() }));
            v["app"] = match win::foreground() {
                Some(f) if f.pid == std::process::id() => s.last_sys.lock().unwrap()["app"].clone(),
                Some(f) if !matches!(f.class.as_str(), "Progman" | "WorkerW") && h != 0 => json!(app_title(&a, h)),
                _ => json!(""),
            };
            if *s.last_sys.lock().unwrap() != v { *s.last_sys.lock().unwrap() = v.clone(); let _ = a.emit("sys", v); }
        }
    });

    // 4) Напоминания о планах и обои
    let a = app.clone();
    std::thread::spawn(move || {
        let mut tick: u64 = 0;
        loop {
            std::thread::sleep(Duration::from_secs(5));
            tick += 1;
            let s = st(&a);
            if s.quitting.load(SeqCst) { break; }
            if tick % 3 == 0 { refresh_wall(&a); }
            if tick % 4 == 0 { check_events(&a); }
        }
    });

    // Keep network waits off the UI and reminder threads. A Preview is only
    // downloaded and installed after a deliberate click in Settings.
    if cfg!(debug_assertions) && preview_update::build().is_none() { return; }
    let a = app.clone();
    std::thread::spawn(move || {
        let preview = cfg!(debug_assertions);
        let key = if preview { "previewAutoUpdate" } else { "autoUpdate" };
        let interval = if preview { 120_000 } else { 1_800_000 };
        let on_open = if preview { 60_000 } else { 300_000 };
        let (mut next, mut last_check, mut told, mut was_set) = (0u128, 0u128, String::new(), false);
        let started = Instant::now();
        loop {
            std::thread::sleep(Duration::from_secs(3));
            let s = st(&a);
            if s.quitting.load(SeqCst) { break; }
            if !s.cfg.lock().unwrap()["system"][key].as_bool().unwrap_or(true) { next = 0; continue; }
            if !preview && started.elapsed() < Duration::from_secs(30) { continue; }
            let now = now_ms();
            let set = a.get_webview_window("settings").is_some();
            if set && !was_set && now >= last_check + on_open { next = 0; }
            was_set = set;
            if now < next && next <= now + 3_600_000 { continue; }
            let v = update_check(&a,true);
            last_check = now;
            next = now + if v["status"] == "offline" { 120_000 } else { interval };
            let ver = v["version"].as_str().unwrap_or("");
            if v["status"] == "available" && ver != told {
                win::toast(AUMID,"GlassDesk",&format!("Доступна версия {ver}. Открой настройки GlassDesk для обновления."));
                told = ver.to_string();
            }
        }
    });
}

/// Это окно — программа из панели?
fn runs(it: &Value, w: &win::Win, exe: &str, targets: &mut HashMap<String, String>) -> bool {
    if it["builtin"] == "files" { return w.class == "CabinetWClass"; }
    if it["builtin"] == "wsettings" { return w.class == "ApplicationFrameWindow" && matches!(w.title.as_str(), "Параметры" | "Settings" | "Sätted"); }
    if !it["builtin"].is_null() { return false; }
    if it["kind"] == "uwp" { return if w.class == "ApplicationFrameWindow" { it["name"].as_str().map(|n| !n.is_empty() && w.title.contains(n)).unwrap_or(false) } else { it["exe"].as_str().map(|e| exe.contains("\\windowsapps\\") && exe.ends_with(e)).unwrap_or(false) }; }
    let Some(p) = it["path"].as_str() else { return false };
    if exe.is_empty() { return false; }
    let t = targets.entry(p.to_string()).or_insert_with(|| {
        let x = if p.to_lowercase().ends_with(".lnk") { win::read_lnk(p).map(|l| l.0).unwrap_or_default() } else { p.to_string() };
        win::expand_env(&x).to_lowercase()
    });
    if t.is_empty() { return false; }
    if exe == t { return true; }
    // окно часто открывает соседний файл той же программы (Steam, Discord) — считаем, что это она
    match t.rfind('\\') {
        Some(i) => { let dir = &t[..i + 1]; !dir.contains("\\windows\\") && dir.matches('\\').count() >= 3 && !dir.ends_with("\\desktop\\") && !dir.ends_with("\\downloads\\") && exe.starts_with(dir) }
        None => false,
    }
}

/// Открытая программа → значок для панели (имя, картинка, как её запускать)
fn opened_item(s: &St, w: &win::Win, exe: &str) -> Option<Value> {
    if w.class == "ApplicationFrameWindow" {
        let apps = s.apps.lock().unwrap();
        let a = apps.iter().filter(|a| a["kind"] == "uwp" && a["name"].as_str().map(|n| n.len() > 2 && w.title.contains(n)).unwrap_or(false)).max_by_key(|a| a["name"].as_str().map(|n| n.len()).unwrap_or(0))?;
        return Some(json!({ "id": format!("r-{}", a["id"].as_str().unwrap_or("")), "name": a["name"], "kind": "uwp", "launch": a["launch"], "icon": a["iconFile"].as_str().map(|f| format!("{}?v=1", asset_url(Path::new(f)))) }));
    }
    if exe.is_empty() || w.class == "CabinetWClass" || exe.contains("\\windows\\") { return None; }
    let id = format!("r-{:x}", exe.bytes().fold(0xcbf29ce484222325u64, |h, b| (h ^ b as u64).wrapping_mul(0x100000001b3)));
    if let Some(o) = s.opened.lock().unwrap().iter().find(|x| x["id"] == json!(id)) { return Some(o.clone()); }
    let icon = icon_for(s, &id, exe, exe, 0);
    let name = win::exe_name(exe);
    // программа из Microsoft Store: запускать её надо через меню «Пуск», а не по файлу
    if exe.contains("\\windowsapps\\") {
        let apps = s.apps.lock().unwrap();
        if let Some(a) = apps.iter().find(|a| a["kind"] == "uwp" && a["name"].as_str().map(|n| n.eq_ignore_ascii_case(&name) || w.title.contains(n)).unwrap_or(false)) {
            let file = format!("\\{}", exe.rsplit('\\').next().unwrap_or(""));
            return Some(json!({ "id": id, "name": a["name"], "kind": "uwp", "launch": a["launch"], "exe": file, "icon": a["iconFile"].as_str().map(|f| format!("{}?v=1", asset_url(Path::new(f)))).or(icon) }));
        }
    }
    Some(json!({ "id": id, "name": name, "path": exe, "args": null, "icon": icon }))
}
fn pin_opened(app: &AppHandle, id: &str, to: Option<usize>) {
    let s = st(app);
    let Some(mut it) = s.opened.lock().unwrap().iter().find(|x| x["id"] == json!(id)).cloned() else { return };
    s.opened.lock().unwrap().retain(|x| x["id"] != json!(id));
    let nid = defaults::uid("a");
    { let mut r = s.run.lock().unwrap(); if let Some(h) = r.remove(id) { r.insert(nid.clone(), h); } }
    // Discord и похожие живут в папке с номером версии — закрепляем их запускатор, а не файл, который исчезнет после обновления
    if let Some(p) = it["path"].as_str().map(PathBuf::from) {
        if let (Some(dir), Some(f)) = (p.parent(), p.file_name()) {
            let up = dir.parent().map(|d| d.join("Update.exe")).filter(|u| u.exists());
            if dir.file_name().map(|d| d.to_string_lossy().to_lowercase().starts_with("app-")).unwrap_or(false) { if let Some(u) = up { it["args"] = json!(["--processStart", f.to_string_lossy()]); it["path"] = json!(u.to_string_lossy()); } }
        }
    }
    it["id"] = json!(nid);
    {
        let mut c = s.cfg.lock().unwrap();
        let items = c["dock"]["items"].as_array_mut().unwrap();
        let at = to.unwrap_or_else(|| items.iter().position(|x| x["builtin"] == "wsettings" || x["builtin"] == "settings").unwrap_or(items.len())).min(items.len());
        items.insert(at, it);
    }
    save(&s);
    let open = s.opened.lock().unwrap().clone();
    let _ = app.emit("dock:open", open);
    broadcast_cfg(app);
}
/// Как называется программа, чьё окно сейчас впереди
fn app_title(app: &AppHandle, h: isize) -> String {
    let s = st(app);
    let id = s.run.lock().unwrap().iter().find(|(_, v)| **v == h).map(|(k, _)| k.clone());
    if let Some(id) = id {
        let find = |a: &[Value]| a.iter().find(|x| x["id"] == json!(id)).and_then(|x| x["name"].as_str().map(String::from));
        if let Some(n) = find(&s.opened.lock().unwrap()) { return n; }
        if let Some(n) = s.cfg.lock().unwrap()["dock"]["items"].as_array().and_then(|a| find(a)) { return n; }
    }
    win::window_title(h)
}
/// Программу из библиотеки — на панель. Если она там уже есть, просто переставляем
fn pin_app(app: &AppHandle, item: &Value, to: Option<usize>) {
    let s = st(app);
    let icon = item["iconFile"].as_str().map(|f| format!("{}?v=1", asset_url(Path::new(f))));
    let uwp = item["kind"] == "uwp";
    let mut it = if uwp { json!({ "id": defaults::uid("a"), "name": item["name"], "kind": "uwp", "launch": item["launch"], "icon": icon }) }
                 else { json!({ "id": defaults::uid("a"), "name": item["name"], "path": item["launch"], "icon": icon }) };
    {
        let mut c = s.cfg.lock().unwrap();
        let items = c["dock"]["items"].as_array_mut().unwrap();
        let mut to = to;
        if let Some(i) = items.iter().position(|x| if uwp { x["launch"] == item["launch"] } else { x["path"] == item["launch"] }) {
            if to.is_none() { return; }
            it = items.remove(i);
            to = to.map(|t| if t > i { t - 1 } else { t });
        }
        let at = to.unwrap_or_else(|| items.iter().position(|x| x["builtin"] == "wsettings" || x["builtin"] == "settings").unwrap_or(items.len())).min(items.len());
        items.insert(at, it);
    }
    save(&s); broadcast_cfg(app);
}
#[tauri::command]
fn apps_pin(app: AppHandle, id: String, to: Option<usize>) {
    let item = st(&app).apps.lock().unwrap().iter().find(|x| x["id"] == json!(id)).cloned();
    if let Some(item) = item { pin_app(&app, &item, to); }
}
#[tauri::command]
fn dock_pin(app: AppHandle, id: String, to: Option<usize>) { pin_opened(&app, &id, to); }

fn check_events(app: &AppHandle) {
    let s = st(app);
    let now = chrono_now();
    let mut fired = vec![];
    let mut changed = false;
    {
        let mut c = s.cfg.lock().unwrap();
        if let Some(evs) = c["events"].as_array_mut() {
            for e in evs.iter_mut() {
                if e["notified"] == json!(true) { continue; }
                let (Some(d), Some(t)) = (e["date"].as_str(), e["time"].as_str()) else { continue };
                if t.is_empty() { continue; }
                let when = format!("{d}T{t}");
                // сравниваем строки вида 2026-12-20T19:00 — сработает в ту же минуту и до 15 минут после
                if when.as_str() <= now.0.as_str() && when.as_str() >= now.1.as_str() {
                    fired.push((t.to_string(), e["title"].as_str().unwrap_or("").to_string()));
                    e["notified"] = json!(true);
                    changed = true;
                }
            }
            let before = evs.len();
            let cut = now.2.clone();
            evs.retain(|e| e["date"].as_str().map(|d| d >= cut.as_str()).unwrap_or(true));
            if evs.len() != before { changed = true; }
        }
    }
    for (t, title) in fired { win::toast(AUMID, &format!("{t} · план на сегодня"), &title); }
    if changed { save(&s); broadcast_cfg(app); }
}

/// (сейчас, 15 минут назад, 60 дней назад) в местном времени, строками
fn chrono_now() -> (String, String, String) {
    use windows::Win32::System::SystemInformation::GetLocalTime;
    let t = unsafe { GetLocalTime() };
    let fmt = |y: i64, mo: i64, d: i64, h: i64, mi: i64| format!("{y:04}-{mo:02}-{d:02}T{h:02}:{mi:02}");
    let days_in = |y: i64, m: i64| match m { 1 | 3 | 5 | 7 | 8 | 10 | 12 => 31, 4 | 6 | 9 | 11 => 30, _ => if (y % 4 == 0 && y % 100 != 0) || y % 400 == 0 { 29 } else { 28 } };
    let (y, mo, d, h, mi) = (t.wYear as i64, t.wMonth as i64, t.wDay as i64, t.wHour as i64, t.wMinute as i64);
    let now = fmt(y, mo, d, h, mi);
    // минус 15 минут
    let (mut y2, mut mo2, mut d2, mut h2, mut mi2) = (y, mo, d, h, mi - 15);
    if mi2 < 0 { mi2 += 60; h2 -= 1; if h2 < 0 { h2 += 24; d2 -= 1; if d2 < 1 { mo2 -= 1; if mo2 < 1 { mo2 = 12; y2 -= 1; } d2 = days_in(y2, mo2); } } }
    let ago = fmt(y2, mo2, d2, h2, mi2);
    // минус 60 дней (примерно, для чистки старых планов)
    let (mut y3, mut mo3, mut d3) = (y, mo, d - 60);
    while d3 < 1 { mo3 -= 1; if mo3 < 1 { mo3 = 12; y3 -= 1; } d3 += days_in(y3, mo3); }
    (now, ago, format!("{y3:04}-{mo3:02}-{d3:02}"))
}

/* ---------------- Установка из скачанного файла ---------------- */
fn self_install() -> bool {
    if std::env::var("GLASSDESK_NO_INSTALL").is_ok() { return false; }
    let Ok(exe) = std::env::current_exe() else { return false };
    let dir = install_dir();
    if exe.parent().map(|p| p.to_string_lossy().to_lowercase() == dir.to_string_lossy().to_lowercase()).unwrap_or(false) { return false; }
    let target = dir.join("GlassDesk.exe");
    let ver_file = dir.join("version.txt");
    let installed_ver = std::fs::read_to_string(&ver_file).unwrap_or_default();
    if installed_ver.trim() != VERSION || !target.exists() {
        use std::os::windows::process::CommandExt;
        // закрываем старую установленную копию, если она запущена
        let _ = std::process::Command::new("taskkill").args(["/F", "/IM", "GlassDesk.exe", "/FI", &format!("PID ne {}", std::process::id())]).creation_flags(win::NO_WINDOW).output();
        std::thread::sleep(Duration::from_millis(900));
        if std::fs::create_dir_all(&dir).is_err() { return false; }
        let mut ok = false;
        for _ in 0..6 { if std::fs::copy(&exe, &target).is_ok() { ok = true; break; } std::thread::sleep(Duration::from_millis(500)); }
        if !ok { return false; }
        if let Some(src_dir) = exe.parent() { let _ = std::fs::copy(src_dir.join("WebView2Loader.dll"), dir.join("WebView2Loader.dll")); }
        let _ = std::fs::write(&ver_file, VERSION);
        win::com_init();
        win::make_lnk(&start_menu_lnk(), &target, "GlassDesk — рабочий стол в стиле iOS");
        win::make_lnk(&desktop_lnk(), &target, "GlassDesk");
    }
    win::spawn_detached(&target.to_string_lossy(), &["--installed".into()]);
    true
}

/* ================= main ================= */
fn main() {
    // Set transparency before WebView2 creates its first composition surface.
    std::env::set_var("WEBVIEW2_DEFAULT_BACKGROUND_COLOR", "00000000");
    // Wait for the previous process to release its tray, cursor and single-instance lock.
    let updated_preview = preview_update::finish_restart();
    if !cfg!(debug_assertions) && self_install() { return; }
    // запуск «помощника» с правами администратора: развернуть одно окно и выйти
    if let Some(h) = std::env::args().skip_while(|a| a != "--raise").nth(1).and_then(|x| x.parse::<isize>().ok()) { win::raise_now(h); return; }
    let autostart_launch = std::env::args().any(|a| a == "--autostart");

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| { if !argv.iter().any(|a| a == "--autostart") { open_settings(app, None); } }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, sc, ev| {
                    use tauri_plugin_global_shortcut::{Code, ShortcutState};
                    if ev.state != ShortcutState::Pressed { return; }
                    let s = st(app);
                    match sc.key {
                        Code::KeyW => { let v = !s.edit.load(SeqCst); set_edit_mode(app, v); }
                        Code::KeyG => open_settings(app, None),
                        Code::KeyH => { let v = !s.hidden.load(SeqCst); set_widgets_hidden(app, v); }
                        Code::KeyA => { if s.library.load(SeqCst) != usize::MAX { close_library(&app); } else { open_library(app); } }
                        _ => {}
                    }
                })
                .build(),
        )
        .setup(move |app| {
            let h = app.handle().clone();
            {
                // горячие клавиши: если какая-то занята другой программой — просто пропускаем её
                use tauri_plugin_global_shortcut::GlobalShortcutExt;
                for k in ["ctrl+alt+w", "ctrl+alt+g", "ctrl+alt+h", "ctrl+alt+a"] { let _ = app.global_shortcut().register(k); }
            }
            let data = app.path().app_data_dir().unwrap_or_else(|_| std::env::temp_dir().join("GlassDesk"));
            #[cfg(debug_assertions)]
            let data = data.join("Preview");
            let _ = std::fs::create_dir_all(&data);
            // иконка для уведомлений
            let icon_path = data.join("icon.png");
            let png: &[u8] = include_bytes!("../icons/128x128.png");
            if std::fs::read(&icon_path).map(|b| b != png).unwrap_or(true) { let _ = std::fs::write(&icon_path, png); win::refresh_icons(); }
            if !cfg!(debug_assertions) { win::register_aumid(AUMID, &icon_path); }

            let wa = work_area_logical(&h);
            let (cfg, fresh) = load_cfg(&data, wa);
            let apps_cache: Vec<Value> = std::fs::read_to_string(data.join("apps.json")).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
            let initial_displays = displays::initial(&h,&data,&cfg);
            let state: S = Arc::new(St {
                snow_active: AtomicBool::new(cfg["effects"]["snow"].as_bool().unwrap_or(false)),
                cfg: Mutex::new(cfg), data: data.clone(), edit: AtomicBool::new(false), hidden: AtomicBool::new(false),
                taskbar_hidden: AtomicBool::new(false), library: AtomicUsize::new(usize::MAX), pv_owner: AtomicUsize::new(0),
                displays: Mutex::new(initial_displays), recovering: AtomicBool::new(false), quitting: AtomicBool::new(false),
                hits: Mutex::new(HashMap::new()), inside: Mutex::new(HashMap::new()), geo: Mutex::new(HashMap::new()),
                wall: Mutex::new((String::new(), 0)), apps: Mutex::new(apps_cache), apps_at: Mutex::new(None), apps_busy: AtomicBool::new(false),
                update: Mutex::new(json!({ "status": "idle", "current": VERSION })), manifest: Mutex::new(None), preview_release: Mutex::new(None),
                media_tx: Mutex::new(None), last_media: Mutex::new(json!({})), audio_on: Arc::new(AtomicBool::new(false)), audio_quit: Arc::new(AtomicBool::new(false)),
                run: Mutex::new(HashMap::new()), last_fg: Mutex::new(0),
                opened: Mutex::new(vec![]), sys_tx: Mutex::new(None), last_sys: Mutex::new(json!({})), bar_vis: AtomicBool::new(false), alarm: Mutex::new(None), wins: Mutex::new(HashMap::new()), pv_want: AtomicBool::new(false), bt_scan: AtomicBool::new(false), bt_ans: Mutex::new(None),
            });
            app.manage(state.clone());
            if state.cfg.lock().unwrap()["globalPointer"].as_bool() == Some(true) {
                if win::set_pointer(&state.data.join("pointer.cur")).is_err() {
                    let mut cfg = state.cfg.lock().unwrap();
                    cfg["pointerPack"] = json!("system");
                    cfg["globalPointer"] = json!(false);
                }
            }
            save(&state);

            // трей
            let tray_icon = tauri::image::Image::from_bytes(include_bytes!("../icons/tray.png"))?;
            TrayIconBuilder::with_id("main").icon(tray_icon).tooltip("GlassDesk").show_menu_on_left_click(false)
                .on_tray_icon_event(|tray, e| {
                    if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e { open_settings(tray.app_handle(), None); }
                })
                .build(app)?;
            update_tray(&h);

            // если панель задач осталась скрытой после сбоя — вернём
            if !state.cfg.lock().unwrap()["system"]["hideTaskbar"].as_bool().unwrap_or(false) { restore_taskbar(&h); }
            { let h2 = h.clone(); std::thread::spawn(move || { std::thread::sleep(Duration::from_millis(2500)); fix_area(&h2); }); }

            refresh_wall(&h);
            create_desktop(&h);
            apply_all(&h);
            start_threads(&h);
            displays::watch(h.clone());
            let h2 = h.clone();
            std::thread::spawn(move || { ensure_dock_icons(&h2); std::thread::sleep(Duration::from_secs(8)); scan_apps(&h2, false); });
            if updated_preview {
                open_settings(&h,Some("home".into()));
            } else if fresh && !autostart_launch {
                let h3 = h.clone();
                std::thread::spawn(move || { std::thread::sleep(Duration::from_millis(1500)); let h4 = h3.clone(); let _ = h3.run_on_main_thread(move || open_settings(&h4, Some("welcome".into()))); });
            }
            Ok(())
        })
        .on_menu_event(|app, e| on_menu(app, e.id().as_ref()))
        .invoke_handler(tauri::generate_handler![
            get_state, config_set, widget_add, widget_update, widget_remove, widget_photo, photos_add, photos_clear,
            restore_screens, set_edit_mode_cmd, open_settings_cmd, win_close, win_min, win_max, app_quit, media_ctl, set_hit_rects,
            dock_launch, dock_context, dock_add, dock_pick, dock_remove, dock_move, library_open, library_close, library_closed_cmd,
            apps_list, apps_rescan, apps_launch, apps_context, launch_app, pointer_set, wall_file, wall_catalog, themes::theme_set, wall_art, wall_system, wall_fit, reset_all, uninstall,
            update_state, update_check_cmd, preview_install_cmd, update_download_cmd, update_apply_cmd, notify, open_url,
            dock_backdrop, dock_pin, dock_preview, apps_pin, bar_open, alarm_set, bar_focus, wifi_list, wifi_connect, wifi_off, bt_list, bt_connect, bt_scan, bt_pair, bt_answer, sys_state, sys_do, mixer::mixer, activity::activity, media_seek, media_focus, cal_fetch, cal_cached, cal_remove
        ])
        .build(tauri::generate_context!())
        .expect("GlassDesk: не удалось запуститься")
        .run(|app, e| match e {
            RunEvent::ExitRequested { api, code, .. } => { if code.is_none() && !st(app).quitting.load(SeqCst) { api.prevent_exit(); } }
            RunEvent::Exit => { let _ = win::reset_pointer(); let s = st(app); if s.taskbar_hidden.swap(false, SeqCst) { restore_taskbar(app); } }
            _ => {}
        });
}
