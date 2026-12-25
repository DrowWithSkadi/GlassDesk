//! Когда показывать верхнюю панель. Чистая логика без Windows — чтобы её можно было проверить тестами.
//! Один шаг = 35 мс.

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Act { Show, SlideIn, SlideOut, ClosePanel, Gone }

#[derive(Clone, Copy, PartialEq, Debug)]
enum St { Hidden, Shown, Closing(u32) }

pub struct In {
    /// мышь: сколько точек от верха экрана (без учёта масштаба Windows)
    pub y: f64,
    /// мышь над полоской или открытым окошком
    pub inside: bool,
    pub down: bool,
    /// игра на весь экран или библиотека — панель не нужна
    pub full: bool,
    /// открыто меню питания или окошко управления
    pub open: bool,
    /// звонит таймер — панель выезжает сама, чтобы его можно было выключить
    pub force: bool,
    /// окно и правда на экране
    pub real: bool,
}

pub struct Bar { st: St, near: u32, away: u32, lost: u32, was_down: bool }

const DWELL: u32 = 7; // мышь у края четверть секунды
const LEAVE: u32 = 9;
const SLIDE: u32 = 9; // время на анимацию перед тем, как убрать окно
const STRIP: f64 = 38.0;

impl Bar {
    pub fn new() -> Self { Bar { st: St::Hidden, near: 0, away: 0, lost: 0, was_down: false } }
    pub fn shown(&self) -> bool { self.st != St::Hidden }
    pub fn step(&mut self, i: In) -> Vec<Act> {
        let mut out = vec![];
        let press = i.down && !self.was_down;
        self.was_down = i.down;
        let edge = i.y <= 1.0 && i.y > -50.0 && !i.full;
        let strip = i.y <= STRIP && i.y > -50.0 && !i.full;
        // окно пропало само (что бы ни случилось) — начинаем сначала, а не ждём вечно
        self.lost = if self.shown() && !i.real { self.lost + 1 } else { 0 };
        if self.lost >= 6 { self.reset(); return vec![Act::Gone]; }
        match self.st {
            St::Hidden => {
                self.near = if edge && !i.down { self.near + 1 } else { 0 };
                if self.near >= DWELL || i.force { self.near = 0; self.away = 0; self.st = St::Shown; out.push(Act::Show); }
            }
            St::Shown => {
                let mut open = i.open;
                if open && (i.full || (press && !i.inside)) { out.push(Act::ClosePanel); open = false; }
                self.away = if i.force || open || (strip && !i.full) || (i.inside && !i.full) { 0 } else { self.away + 1 };
                if self.away >= LEAVE || i.full { self.away = 0; self.st = St::Closing(0); out.push(Act::SlideOut); }
            }
            St::Closing(n) => {
                if strip || i.force { self.st = St::Shown; self.away = 0; out.push(Act::SlideIn); }
                else if n + 1 >= SLIDE { self.reset(); out.push(Act::Gone); }
                else { self.st = St::Closing(n + 1); }
            }
        }
        out
    }
    fn reset(&mut self) { self.st = St::Hidden; self.near = 0; self.away = 0; self.lost = 0; }
}

#[cfg(test)]
mod tests {
    use super::*;
    /// Маленькая модель окна: выполняет команды, как это делает программа
    struct W { b: Bar, vis: bool, open: bool, force: bool }
    impl W {
        fn new() -> Self { W { b: Bar::new(), vis: false, open: false, force: false } }
        fn go(&mut self, n: u32, y: f64, down: bool, full: bool) {
            for _ in 0..n {
                let inside = self.vis && (y <= 32.0 || (self.open && y <= 300.0));
                for a in self.b.step(In { y, inside, down, full, open: self.open, force: self.force, real: self.vis }) {
                    match a { Act::Show => self.vis = true, Act::ClosePanel | Act::SlideOut => self.open = false, Act::Gone => { self.vis = false; self.open = false; } Act::SlideIn => {} }
                }
            }
        }
        fn hover(&mut self) { self.go(8, 0.0, false, false); }
    }
    #[test] fn shows_and_leaves() { let mut w = W::new(); w.go(6, 0.0, false, false); assert!(!w.vis); w.go(1, 0.0, false, false); assert!(w.vis); w.go(200, 20.0, false, false); assert!(w.vis); w.go(30, 500.0, false, false); assert!(!w.vis); w.hover(); assert!(w.vis); }
    #[test] fn click_opens_and_stays() { let mut w = W::new(); w.hover(); w.go(3, 15.0, true, false); w.open = true; w.go(3, 15.0, false, false); w.go(400, 200.0, false, false); assert!(w.vis && w.open); w.go(3, 200.0, true, false); assert!(w.open); w.go(2, 700.0, false, false); w.go(2, 700.0, true, false); assert!(!w.open); w.go(30, 700.0, false, false); assert!(!w.vis); w.hover(); assert!(w.vis); }
    #[test] fn window_vanishes_with_panel_open() { let mut w = W::new(); w.hover(); w.open = true; w.go(5, 100.0, false, false); w.vis = false; w.go(10, 100.0, false, false); w.hover(); assert!(w.vis); }
    #[test] fn comes_back_while_sliding() { let mut w = W::new(); w.hover(); w.go(12, 300.0, false, false); w.go(50, 20.0, false, false); assert!(w.vis && w.b.st == St::Shown); }
    #[test] fn alarm() { let mut w = W::new(); w.force = true; w.go(300, 500.0, false, false); assert!(w.vis); w.force = false; w.go(30, 500.0, false, false); assert!(!w.vis); }
    #[test] fn game() { let mut w = W::new(); w.hover(); w.open = true; w.go(20, 0.0, false, true); assert!(!w.vis); w.go(50, 0.0, false, true); assert!(!w.vis); w.hover(); assert!(w.vis); }
    /// Полмиллиона случайных шагов, окно иногда пропадает само: панель всегда можно открыть снова
    #[test] fn never_stuck() {
        let (mut w, mut r) = (W::new(), 12345u64);
        let mut rnd = |n: u64| { r ^= r << 13; r ^= r >> 7; r ^= r << 17; r % n };
        for i in 0..60000 {
            let y = [0.0, 0.0, 15.0, 36.0, 100.0, 280.0, 700.0, -300.0][rnd(8) as usize];
            w.go(rnd(16) as u32, y, rnd(3) == 0, rnd(12) == 0);
            if rnd(5) == 0 && w.vis { w.open = !w.open; }
            if rnd(20) == 0 { w.vis = false; }
            if i % 50 == 0 { w.go(1, 900.0, false, false); w.go(1, 900.0, true, false); w.go(30, 900.0, false, false); assert!(!w.vis, "не ушла"); w.hover(); assert!(w.vis, "не открылась"); }
        }
    }
}
