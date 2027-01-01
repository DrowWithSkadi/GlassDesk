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

#[cfg(test)]
mod tests {
    use super::*;
    const MAIN: Mon = Mon { x: 0, y: 0, w: 1920, h: 1080, work_bottom: 1032, scale: 1.0 };
    const LEFT: Mon = Mon { x: -2560, y: -360, w: 2560, h: 1440, work_bottom: 1020, scale: 1.5 };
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
