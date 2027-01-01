//! Physical monitor coordinates. All WebView hit boxes are local logical pixels.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Mon {
    pub x: i32, pub y: i32, pub w: i32, pub h: i32,
    pub work_bottom: i32, pub scale: f64,
}

impl Mon {
    pub fn contains(self, x: i32, y: i32) -> bool {
        (self.x..self.x + self.w).contains(&x) && (self.y..self.y + self.h).contains(&y)
    }

    pub fn bar_distance(self, x: i32, y: i32) -> f64 {
        if self.contains(x, y) { (y - self.y) as f64 / self.scale } else { f64::INFINITY }
    }

    pub fn dock(self, size: f64, zoom: f64, hide_taskbar: bool) -> (i32, i32, u32, u32) {
        let h = (((size * zoom.max(1.0) + 74.0) * self.scale).ceil() as i32).min(self.h);
        let bottom = if hide_taskbar || self.work_bottom <= self.y || self.work_bottom > self.y + self.h {
            self.y + self.h
        } else { self.work_bottom };
        (self.x, bottom - h, self.w as u32, h as u32)
    }

    pub fn covered_by(self, (l, t, r, b): (i32, i32, i32, i32)) -> bool {
        l <= self.x && t <= self.y && r >= self.x + self.w && b >= self.y + self.h
    }

    pub fn center_in(self, (l, t, r, b): (i32, i32, i32, i32)) -> bool {
        (l..r).contains(&(self.x + self.w / 2)) && (t..b).contains(&(self.y + self.h / 2))
    }
}

pub fn label(role: &str, index: usize) -> String {
    if index == 0 { role.to_string() } else { format!("{role}-{index}") }
}

pub fn index(label: &str) -> usize {
    label.rsplit_once('-').and_then(|(_, n)| n.parse().ok()).unwrap_or(0)
}

// Require a stable topology before migrating any surfaces. Repeated messages
// during a single wake are coalesced, even if the final layout did not change.
pub const LAYOUT: usize = 1;
pub const RESUME: usize = 2;
pub const MANUAL: usize = 4;
pub const DISPLAY_CHANGE: usize = 8;
pub const SETTLE_SAMPLES: u8 = 4;

#[derive(Default)]
pub struct Settle {
    last: Vec<(String, Mon)>,
    equal: u8,
    flags: usize,
}

impl Settle {
    pub fn pending(&self) -> bool { self.flags != 0 }
    pub fn signal(&mut self, flags: usize) {
        if flags == 0 { return; }
        self.flags |= flags;
        self.equal = 0;
    }
    pub fn sample(&mut self, layout: &[(String, Mon)], changed: bool) -> Option<usize> {
        if layout.is_empty() || layout[0].1.x != 0 || layout[0].1.y != 0 ||
            layout.iter().any(|(_,m)| m.w < 1 || m.h < 1 || !m.scale.is_finite() || m.scale <= 0.) {
            self.equal = 0;
            return None;
        }
        if changed { self.flags |= LAYOUT; }
        if !self.pending() { return None; }
        if self.last != layout {
            self.last = layout.to_vec();
            self.equal = 0;
        }
        self.equal += 1;
        if self.equal < SETTLE_SAMPLES { return None; }
        self.equal = 0;
        Some(std::mem::take(&mut self.flags))
    }
}

// The position in this registry is the persistent widget slot. A disconnected
// monitor reserves its slot. Windows can reorder the remaining monitors freely.
pub fn slots(known: &mut Vec<String>, keys: &[String]) -> Vec<usize> {
    use std::collections::HashMap;
    let mut ids: HashMap<String,usize> = known.iter().cloned().enumerate().map(|(i,k)|(k,i)).collect();
    keys.iter().map(|k| *ids.entry(k.clone()).or_insert_with(|| {
        known.push(k.clone());
        known.len()-1
    })).collect()
}

pub fn focus_only(mode: &str, count: usize) -> bool {
    match mode { "all" => false, "focus" => count > 1, _ => count > 8 }
}

// Never scale the number of animation loops and interactive panels with the
// size of an idle video wall. Keep the saved widgets visible independently.
pub fn surfaces(focus: usize, slot: usize, widgets: bool) -> (bool,bool) {
    let panels = focus == usize::MAX || focus == slot;
    (panels || widgets, panels)
}

#[cfg(test)]
mod tests {
    use super::*;
    const MAIN: Mon = Mon { x: 0, y: 0, w: 1920, h: 1080, work_bottom: 1032, scale: 1.0 };
    const LEFT: Mon = Mon { x: -2560, y: -360, w: 2560, h: 1440, work_bottom: 1020, scale: 1.5 };
    #[test]
    fn wake_at_same_resolution_rebuilds_once() {
        let pair = [("a".to_string(),MAIN),("b".to_string(),LEFT)];
        let mut s = Settle::default();
        for reason in [RESUME, DISPLAY_CHANGE, MANUAL] {
            s.signal(reason);
            assert_eq!(s.sample(&pair,false), None);
            s.signal(reason);
            for _ in 1..SETTLE_SAMPLES { assert_eq!(s.sample(&pair,false),None); }
            assert_eq!(s.sample(&pair,false),Some(reason));
            assert!(!s.pending());
            for _ in 0..10 { assert_eq!(s.sample(&pair,false),None); }
        }
    }

    #[test]
    fn wait_through_empty_single_monitor_and_transient_dpi() {
        let pair = [("a".to_string(), MAIN), ("b".to_string(), LEFT)];
        let mut s = Settle::default();
        s.signal(RESUME);
        for _ in 0..8 {
            assert_eq!(s.sample(&[],true),None);
            assert_eq!(s.sample(&pair[1..],true),None);
            assert_eq!(s.sample(&[("a".into(), Mon { scale:0., ..MAIN })],true),None);
        }
        for _ in 1..SETTLE_SAMPLES { assert_eq!(s.sample(&pair[..1],true),None); }
        let mut interim = pair.clone();
        interim[0].1.scale = 1.25;
        for _ in 1..SETTLE_SAMPLES { assert_eq!(s.sample(&interim,true),None); }
        for _ in 1..SETTLE_SAMPLES { assert_eq!(s.sample(&pair,false),None); }
        assert_eq!(s.sample(&pair,false),Some(RESUME|LAYOUT));
        for _ in 1..SETTLE_SAMPLES { assert_eq!(s.sample(&interim,true),None); }
        assert_eq!(s.sample(&interim,true),Some(LAYOUT));
    }

    #[test]
    fn restored_monitors_keep_their_own_widgets() {
        let mut known = Vec::new();
        assert_eq!(slots(&mut known,&["primary".into(),"left".into()]),[0,1]);
        assert_eq!(slots(&mut known,&["left".into()]),[1]);
        assert_eq!(slots(&mut known,&["left".into(),"new".into()]),[1,2]);
        assert_eq!(slots(&mut known,&["new".into(),"primary".into(),"left".into()]),[2,0,1]);
        assert!(!focus_only("auto",2));
        assert!(!focus_only("auto",8));
        assert!(focus_only("auto",9));
        assert!(focus_only("focus",2));
        assert!(!focus_only("all",100));
        assert_eq!(surfaces(usize::MAX,1,false),(true,true));
    }

    #[test]
    fn one_hundred_monitors_repeated_sleep_reorder_and_reconnect() {
        let mut known = Vec::new();
        let mut keys: Vec<_> = (0..100).map(|i|i.to_string()).collect();
        slots(&mut known,&keys);
        let mut s = Settle::default();
        for cycle in 0..250 {
            keys.rotate_left(13);
            let half = slots(&mut known,&keys[50..]);
            assert!(half.iter().zip(&keys[50..]).all(|(id,k)|id.to_string()==*k));
            let ids = slots(&mut known,&keys);
            let layout: Vec<_> = keys.iter().enumerate().map(|(i,k)|
                (k.clone(),Mon { x:(i%10) as i32*1920, y:(i/10) as i32*1080,
                    scale:1.0+(i%3) as f64*0.25, ..MAIN })).collect();
            s.signal(RESUME);
            assert_eq!(s.sample(&[],true),None);
            assert_eq!(s.sample(&layout[..1],true),None);
            for _ in 1..SETTLE_SAMPLES { assert_eq!(s.sample(&layout,true),None); }
            assert_eq!(s.sample(&layout,true),Some(RESUME|LAYOUT));
            assert_eq!(s.sample(&layout,false),None);
            assert_eq!(known.len(),100);
            let active = cycle % 100;
            let mut panels = 0;
            let mut desktops = 0;
            for (id,key) in ids.iter().zip(&keys) {
                assert_eq!(&id.to_string(),key);
                let (visible,interactive) = surfaces(active,*id,*id == 0 || *id == 70);
                if visible { desktops += 1; }
                if interactive { panels += 1; }
                if *id == 0 || *id == 70 { assert!(visible); }
            }
            assert_eq!(panels,1);
            assert!(desktops <= 3);
            assert_eq!(layout.iter().filter(|(_,m)|m.contains(19199,10799)).count(),1);
        }
    }

    #[test]
    fn separate_dpi_and_work_areas() {
        assert_eq!(MAIN.dock(50., 1.6, false), (0, 878, 1920, 154));
        assert_eq!(LEFT.dock(50., 1.6, false), (-2560, 789, 2560, 231));
        assert_eq!(LEFT.dock(50., 1.6, true), (-2560, 849, 2560, 231));
        let above = Mon { y:-1080, work_bottom:-48, ..MAIN };
        assert_eq!(above.dock(50., 1.6, false).1, -202);
        assert!(MAIN.bar_distance(10,-1).is_infinite());
        assert_eq!(above.bar_distance(10,-1080), 0.);
    }
    #[test]
    fn cursor_only_triggers_one_bar() {
        let right = Mon { x:1920, ..MAIN };
        assert!(MAIN.bar_distance(1920, 0).is_infinite());
        assert_eq!(right.bar_distance(1920, 0), 0.);
        assert!(!LEFT.contains(0, 0));
        assert!(LEFT.contains(-1, 0));
        assert!(LEFT.bar_distance(-1, -359) < 1.);
    }
    #[test]
    fn fullscreen_and_maximized_are_local() {
        let game = (-2560,-360,0,1080);
        assert!(LEFT.covered_by(game) && !MAIN.covered_by(game));
        let maximized = (-8,-8,1928,1040);
        assert!(MAIN.center_in(maximized) && !LEFT.center_in(maximized));
    }
    #[test]
    fn routing_keeps_primary_labels() {
        for role in ["bar","desktop","dock"] {
            assert_eq!(label(role,0),role);
            for i in [0,1,2,10] { assert_eq!(index(&label(role,i)),i); }
        }
        assert_eq!(index("settings"),0);
    }
}
