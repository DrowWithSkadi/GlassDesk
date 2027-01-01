use super::*;
use screens::{label, index, Mon};

// Shared user settings, but independent geometry, visibility and input for each monitor.
pub(super) struct Display {
    pub id: usize,
    pub mon: Mon,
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
    pub fn new(id: usize, mon: Mon) -> Self {
        Self {
            id, mon, desktop: label("desktop", id), dock: label("dock", id), bar: label("bar", id),
            fg: Mutex::new("none"), covered: AtomicBool::new(false), over: AtomicBool::new(false),
            back: Mutex::new(Back::default()), bar_open: AtomicBool::new(false),
            bar_seq: Mutex::new(0.0), bar_key: AtomicBool::new(false), bar_state: Mutex::new(bar::Bar::new()),
        }
    }

    pub fn logical(&self) -> Value {
        let m = self.mon;
        json!({ "x": m.x as f64 / m.scale, "y": m.y as f64 / m.scale,
                "width": m.w as f64 / m.scale, "height": m.h as f64 / m.scale })
    }

    pub fn library(&self, s: &St) -> bool { s.library.load(SeqCst) == self.id }

    pub fn labels(&self) -> [&str;3] { [&self.desktop, &self.dock, &self.bar] }
}

pub(super) fn detect(app: &AppHandle) -> Vec<Mon> {
    let mut list = app.available_monitors().unwrap_or_default();
    // In Windows the primary monitor contains (0,0). Never assume it is leftmost.
    list.sort_by_key(|m| (m.position().x != 0 || m.position().y != 0, m.name().cloned(), m.position().x, m.position().y));
    let mut out = Vec::new();
    for m in list {
        let p = m.position();
        let size = m.size();
        if size.width == 0 || size.height == 0 || out.iter().any(|a:&Mon| (a.x,a.y)==(p.x,p.y)) { continue; }
        let work = m.work_area();
        out.push(Mon { x:p.x, y:p.y, w:size.width as i32, h:size.height as i32,
                       scale:m.scale_factor(), work_bottom:work.position.y + work.size.height as i32 });
    }
    out
}

pub(super) fn all(s: &St) -> Vec<Arc<Display>> {
    s.displays.lock().unwrap().clone()
}

pub(super) fn for_window(s: &St, label: &str) -> Arc<Display> {
    let list = s.displays.lock().unwrap();
    list.get(index(label)).unwrap_or(&list[0]).clone()
}

pub(super) fn at_cursor(s: &St) -> Arc<Display> {
    let (x,y) = win::cursor();
    let list = s.displays.lock().unwrap();
    list.iter().find(|d| d.mon.contains(x,y)).unwrap_or(&list[0]).clone()
}

pub(super) fn clear_window(app: &AppHandle, s: &St, name: &str) {
    if let Some(w) = app.get_webview_window(name) { let _ = w.destroy(); }
    s.geo.lock().unwrap().remove(name);
    s.inside.lock().unwrap().remove(name);
    s.hits.lock().unwrap().remove(name);
}

// Called from the window watcher. Do not tear down windows on a transient
// enumeration failure during sleep, unplugging or resolution changes.
pub(super) fn refresh(app: &AppHandle, s: &St) {
    let screens = detect(app);
    if screens.is_empty() || screens[0].x != 0 || screens[0].y != 0 { return; }
    let old = all(s);
    if old.iter().map(|d| d.mon).eq(screens.iter().copied()) { return; }
    let mut next = Vec::new();
    for (id,m) in screens.into_iter().enumerate() {
        next.push(match old.get(id) {
            Some(d) if d.mon == m => d.clone(),
            _ => Arc::new(Display::new(id,m)),
        });
    }
    preview_off(app);
    let owner = s.library.swap(usize::MAX, SeqCst);
    if let Some(d) = old.get(owner) { let _ = app.emit_to(d.dock.as_str(), "library", false); }
    for d in &old {
        if let Some(w) = app.get_webview_window(&d.dock).and_then(|w| hwnd_of(&w)) {
            win::exclude_from_capture(w, false);
        }
        if d.id >= next.len() {
            for name in d.labels() { clear_window(app, s, name); }
        } else if d.mon != next[d.id].mon {
            // Clear stale hit boxes and transient popups when scale/origin changes.
            let _ = app.emit_to(d.bar.as_str(), "bar:vis", false);
            bar_keys(app, d, false);
            if let Some(w) = app.get_webview_window(&d.bar) { let _ = w.hide(); }
            if let Some(w) = app.get_webview_window(&d.dock) {
                let _ = w.show();
                let _ = w.set_ignore_cursor_events(true);
                s.inside.lock().unwrap().remove(&d.dock);
            }
            let _ = app.emit_to(d.dock.as_str(), "dock:smart", false);
            let _ = app.emit_to(d.desktop.as_str(), "desk:covered", false);
        }
    }
    *s.displays.lock().unwrap() = next;
    create_desktop(app);
    sync_dock(app);
    sync_bar(app);
    emit_wall(app);
    if s.taskbar_hidden.load(SeqCst) { win::taskbar(false); }
}
