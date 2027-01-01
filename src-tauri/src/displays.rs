use super::*;
use screens::{label, index, Mon};

// Shared user settings, but independent geometry, visibility and input for each monitor.
pub(super) struct Display {
    pub id: usize,
    pub key: String,
    pub panels: AtomicBool,
    pub surface: AtomicBool,
    pub hover: AtomicBool,
    pub mon: Mon,
    work_bottom: std::sync::atomic::AtomicI32,
    pub desktop: String,
    pub dock: String,
    pub bar: String,
    pub fg: Mutex<&'static str>,
    pub covered: AtomicBool,
    pub over: AtomicBool,
    pub back: Mutex<Back>,
    pub bar_open: AtomicBool,
    pub bar_seq: Mutex<f64>,
    pub bar_key: AtomicBool,
    pub bar_state: Mutex<bar::Bar>,
}

impl Display {
    pub fn new(id: usize, key: String, mon: Mon) -> Self {
        Self {
            panels: AtomicBool::new(true), surface: AtomicBool::new(true), hover: AtomicBool::new(false),
            work_bottom: std::sync::atomic::AtomicI32::new(mon.work_bottom),
            id, key, mon, desktop: label("desktop", id), dock: label("dock", id), bar: label("bar", id),
            fg: Mutex::new("none"), covered: AtomicBool::new(false), over: AtomicBool::new(false),
            back: Mutex::new(Back::default()), bar_open: AtomicBool::new(false),
            bar_seq: Mutex::new(0.0), bar_key: AtomicBool::new(false), bar_state: Mutex::new(bar::Bar::new()),
        }
    }

    pub fn work_area(&self) -> Mon {
        Mon { work_bottom:self.work_bottom.load(SeqCst), ..self.mon }
    }

    pub fn logical(&self) -> Value {
        let m = self.mon;
        json!({ "x": m.x as f64 / m.scale, "y": m.y as f64 / m.scale,
                "width": m.w as f64 / m.scale, "height": m.h as f64 / m.scale })
    }

    pub fn library(&self, s: &St) -> bool { s.library.load(SeqCst) == self.id }

    pub fn labels(&self) -> [&str;3] { [&self.desktop, &self.dock, &self.bar] }
}

type Layout = Vec<(String,Mon)>;
pub(super) type Displays = Arc<Vec<Arc<Display>>>;

pub(super) fn detect(app: &AppHandle) -> Layout {
    use std::collections::HashSet;
    let mut list = app.available_monitors().unwrap_or_default();
    list.sort_by_key(|m| (m.position().x != 0 || m.position().y != 0, m.name().cloned(), m.position().x, m.position().y));
    let mut out = Vec::new();
    let mut seen = HashSet::new();
    let mut keys = HashSet::new();
    for m in list {
        let p = m.position();
        let size = m.size();
        if size.width == 0 || size.height == 0 || !seen.insert((p.x,p.y)) { continue; }
        let work = m.work_area();
        let fallback = format!("display-{}",out.len());
        let name = m.name().unwrap_or(&fallback);
        let mut key = win::monitor_key(name);
        if !keys.insert(key.clone()) { key = format!("{key}-{}",out.len()); }
        out.push((key,Mon { x:p.x, y:p.y, w:size.width as i32, h:size.height as i32,
            scale:m.scale_factor(), work_bottom:work.position.y + work.size.height as i32 }));
    }
    out
}

fn assign(data: &Path, layout: &Layout) -> Vec<usize> {
    let path = data.join("display-slots.json");
    let mut known: Vec<String> = std::fs::read(&path).ok().and_then(|b|serde_json::from_slice(&b).ok()).unwrap_or_default();
    let before = known.len();
    let keys: Vec<_> = layout.iter().map(|(key,_)|key.clone()).collect();
    let ids = screens::slots(&mut known,&keys);
    if known.len() != before {
        let temp = data.join("display-slots.tmp");
        if std::fs::write(&temp, json!(known).to_string()).is_ok() { let _ = std::fs::rename(temp,path); }
    }
    ids
}

pub(super) fn initial(app: &AppHandle, data: &Path, cfg: &Value) -> Displays {
    let layout = detect(app);
    let list: Displays = if layout.is_empty() {
        // Do not reserve a real widget slot for the fallback during startup.
        Arc::new(vec![Arc::new(Display::new(0,String::new(),mon(app)))])
    } else {
        let ids = assign(data,&layout);
        Arc::new(layout.into_iter().zip(ids).map(|((key,m),i)|Arc::new(Display::new(i,key,m))).collect())
    };
    plan(&list,cfg,usize::MAX);
    list
}

pub(super) fn all(s: &St) -> Displays { s.displays.lock().unwrap().clone() }

pub(super) fn for_window(s: &St, label: &str) -> Arc<Display> {
    let list = all(s);
    if label == "settings" { return list[0].clone(); }
    let id = index(label);
    list.iter().find(|d| d.id == id).unwrap_or(&list[0]).clone()
}

pub(super) fn at_cursor(s: &St) -> Arc<Display> {
    let (x,y) = win::cursor();
    let list = all(s);
    list.iter().find(|d| d.mon.contains(x,y)).unwrap_or(&list[0]).clone()
}

pub(super) fn clear_window(app: &AppHandle, s: &St, name: &str) {
    if let Some(w) = app.get_webview_window(name) {
        let _ = w.hide();
        let _ = w.destroy();
    }
    s.geo.lock().unwrap().remove(name);
    s.inside.lock().unwrap().remove(name);
    s.hits.lock().unwrap().remove(name);
}

// For large video walls create the expensive panels only at the pointer.
// Static widgets stay mounted, so their local editors and timers survive.
fn plan(list: &Displays, cfg: &Value, library: usize) -> Vec<usize> {
    let mode = cfg["system"]["displayMode"].as_str().unwrap_or("auto");
    let focus = if !screens::focus_only(mode,list.len()) { usize::MAX }
        else if list.iter().any(|d|d.id == library) { library }
        else {
            let (x,y) = win::cursor();
            list.iter().find(|d|d.mon.contains(x,y)).unwrap_or(&list[0]).id
        };
    let mut widgets = std::collections::HashSet::new();
    if focus != usize::MAX {
        widgets.extend(cfg["widgets"].as_array().into_iter().flatten().map(|w|w["screen"].as_u64().unwrap_or(0) as usize));
    }
    let mut changed = Vec::new();
    for (i,d) in list.iter().enumerate() {
        let (surface,panels) = screens::surfaces(focus,d.id,widgets.contains(&d.id));
        let p = d.panels.swap(panels,SeqCst);
        let v = d.surface.swap(surface,SeqCst);
        if p != panels || v != surface { changed.push(i); }
    }
    changed
}

fn retire(app: &AppHandle, s: &St, d: &Display) {
    bar_keys(app,d,false);
    for name in d.labels() { clear_window(app,s,name); }
}

// Rebuild transparent surfaces only after Windows and the graphics driver
// have finished renegotiating the display layout. Do not close Settings,
// reset config, set the system wallpaper, or move widgets between displays.
fn restore(app: &AppHandle, s: &St, layout: Layout, flags: usize) {
    use std::collections::{HashMap, HashSet};
    let old = all(s);
    let hard = flags & (screens::RESUME | screens::MANUAL | screens::DISPLAY_CHANGE) != 0;
    let by_id: HashMap<_,_> = old.iter().map(|d|(d.id,d)).collect();
    let ids = assign(&s.data,&layout);
    let mut keep = HashSet::new();
    let mut next = Vec::with_capacity(ids.len());
    for ((key,m),id) in layout.into_iter().zip(ids) {
        if let Some(&d) = by_id.get(&id) {
            if !hard && d.key == key && (Mon { work_bottom:m.work_bottom, ..d.mon }) == m {
                // A taskbar work area change alone only moves the dock.
                d.work_bottom.store(m.work_bottom,SeqCst);
                keep.insert(id);
                next.push(d.clone());
                continue;
            }
        }
        next.push(Arc::new(Display::new(id,key,m)));
    }
    let next = Arc::new(next);
    s.recovering.store(true,SeqCst);
    preview_off(app);
    close_library(app);
    s.library.store(usize::MAX,SeqCst);
    for d in old.iter().filter(|d|!keep.contains(&d.id)) { retire(app,s,d); }
    // Destroy is asynchronous in Tauri. Avoid reusing a label until the old
    // window has actually disappeared. The periodic repair also retries failures.
    for _ in 0..40 {
        if !old.iter().filter(|d|!keep.contains(&d.id)).any(|d|d.labels().iter().any(|l|app.get_webview_window(l).is_some())) { break; }
        std::thread::sleep(Duration::from_millis(25));
    }
    plan(&next,&s.cfg.lock().unwrap(),usize::MAX);
    *s.displays.lock().unwrap() = next;
    if s.quitting.load(SeqCst) { return; }
    create_desktop(app);
    sync_dock(app);
    sync_bar(app);
    refresh_wall(app);
    emit_wall(app);
    if s.taskbar_hidden.load(SeqCst) { win::taskbar(false); }
    s.recovering.store(false,SeqCst);
    let _ = app.emit_to("settings","screens:restored",());
}

fn repair(app: &AppHandle, s: &St, list: &Displays) {
    let bar = bar_on(s);
    let dock = s.cfg.lock().unwrap()["dock"]["enabled"].as_bool().unwrap_or(true);
    let invalid = |label:&str,rect| app.get_webview_window(label).and_then(|w|hwnd_of(&w))
        .is_none_or(|h|!win::bounds_match(h,rect));
    for d in list.iter() {
        if d.surface.load(SeqCst) && invalid(&d.desktop,desktop_geom(d.mon)) {
            create_desktop_for(app,d);
        }
        if !d.panels.load(SeqCst) { continue; }
        if dock && !d.library(s) && invalid(&d.dock,dock_geom(s,d.work_area())) { sync_dock_for(app,s,d); }
        if bar && invalid(&d.bar,bar_geom(d.mon)) { sync_bar_for(app,d); }
    }
}

pub(super) fn watch(app: AppHandle) {
    std::thread::spawn(move || {
        let s = st(&app);
        let mut stable = screens::Settle::default();
        let mut tick = 0u64;
        loop {
            let before = std::time::SystemTime::now();
            std::thread::sleep(Duration::from_millis(320));
            if s.quitting.load(SeqCst) { break; }
            tick += 1;
            let mut events = win::DISPLAY_EVENTS.swap(0,SeqCst);
            // Fallback when the driver suspended every HWND before delivering
            // WM_POWERBROADCAST. Only time the sleep, not the rebuild itself.
            if before.elapsed().is_ok_and(|t|t >= Duration::from_secs(5)) { events |= screens::RESUME; }
            stable.signal(events);
            let list = all(&s);
            if stable.pending() || tick % 6 == 0 {
                let layout = detect(&app);
                let changed = list.len()!=layout.len() || list.iter().zip(&layout)
                    .any(|(d,(key,m))|d.key!=*key || d.work_area()!=*m);
                if let Some(flags) = stable.sample(&layout,changed) {
                    restore(&app,&s,layout,flags);
                    continue;
                }
            }
            if stable.pending() { continue; }
            let changed = plan(&list,&s.cfg.lock().unwrap(),s.library.load(SeqCst));
            if !changed.is_empty() {
                preview_off(&app);
                let dock = s.cfg.lock().unwrap()["dock"]["enabled"].as_bool().unwrap_or(true);
                let bar = bar_on(&s);
                for i in changed {
                    let d = &list[i];
                    let panels = d.panels.load(SeqCst);
                    if !panels {
                        bar_keys(&app,d,false);
                        clear_window(&app,&s,&d.bar);
                        clear_window(&app,&s,&d.dock);
                        *d.back.lock().unwrap() = Back::default();
                        d.bar_open.store(false,SeqCst);
                        *d.bar_seq.lock().unwrap() = 0.;
                        *d.bar_state.lock().unwrap() = bar::Bar::new();
                        *d.fg.lock().unwrap() = "none";
                        d.covered.store(false,SeqCst);
                    }
                    if d.surface.load(SeqCst) {
                        if app.get_webview_window(&d.desktop).is_none() { create_desktop_for(&app,d); }
                        let paused = !panels || d.covered.load(SeqCst) || s.hidden.load(SeqCst);
                        let _ = app.emit_to(d.desktop.as_str(),"desk:covered",paused);
                    } else { clear_window(&app,&s,&d.desktop); }
                    if panels && dock && !d.library(&s) { sync_dock_for(&app,&s,d); }
                    if panels && bar { sync_bar_for(&app,d); }
                }
            }
            if tick % 16 == 0 { repair(&app,&s,&list); }
        }
    });
}
