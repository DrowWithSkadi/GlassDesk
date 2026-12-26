//! Окошко над панелью: живые картинки окон программы, на которую навели мышь.
//! Картинки рисует сама Windows (DWM), как на обычной панели задач, поэтому это своё маленькое окно, а не веб-страница.
use std::ffi::c_void;
use std::sync::atomic::{AtomicBool, AtomicIsize, Ordering::SeqCst};
use std::sync::{Mutex, OnceLock};
use windows::core::{w, HSTRING, PCWSTR};
use windows::Win32::Foundation::*;
use windows::Win32::Graphics::Dwm::*;
use windows::Win32::Graphics::Gdi::*;
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::UI::Controls::WM_MOUSELEAVE;
use windows::Win32::UI::Input::KeyboardAndMouse::{TrackMouseEvent, TME_LEAVE, TRACKMOUSEEVENT};
use windows::Win32::UI::WindowsAndMessaging::*;

/// Mirror the source in a temporary non-activating popup. Never move or resize
/// the user's real window. The caller handles minimization if setup fails.
pub fn minimize(raw: isize, target: (i32, i32)) -> bool {
    unsafe {
        let src = HWND(raw as *mut c_void);
        let mut r = RECT::default();
        if IsIconic(src).as_bool() || GetWindowRect(src, &mut r).is_err() { return false; }
        let (w, h) = (r.right - r.left, r.bottom - r.top);
        if w < 40 || h < 40 { return false; }
        let Ok(host) = CreateWindowExW(
            WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE | WS_EX_TOPMOST | WS_EX_TRANSPARENT,
            w!("STATIC"), w!(""), WS_POPUP, r.left, r.top, w, h,
            None, None, None, None,
        ) else { return false };
        let mut started = false;
        if let Ok(thumb) = DwmRegisterThumbnail(host, src) {
            let start = std::time::Instant::now();
            loop {
                let t = (start.elapsed().as_secs_f64() / 0.30).min(1.0);
                let u = t * t * (3.0 - 2.0 * t);
                let width = (w as f64 * (1.0 - 0.98 * u.sqrt())).max(2.0) as i32;
                let height = (h as f64 * (1.0 - 0.98 * u)).max(2.0) as i32;
                let mix = |a: i32, b: i32| (a as f64 + (b - a) as f64 * u).round() as i32;
                let x = mix(r.left + w / 2, target.0) - width / 2;
                let y = mix(r.top + h / 2, target.1) - height / 2;
                let props = DWM_THUMBNAIL_PROPERTIES {
                    dwFlags: DWM_TNP_RECTDESTINATION | DWM_TNP_VISIBLE,
                    rcDestination: RECT { left: 0, top: 0, right: width, bottom: height },
                    fVisible: true.into(), ..Default::default()
                };
                if DwmUpdateThumbnailProperties(thumb, &props).is_err() ||
                    SetWindowPos(host, Some(HWND_TOPMOST), x, y, width, height, SWP_NOACTIVATE | SWP_SHOWWINDOW).is_err() { break; }
                if !started {
                    started = ShowWindowAsync(src, SW_MINIMIZE).as_bool();
                    if !started { break; }
                }
                if t >= 1.0 || DwmFlush().is_err() { break; }
                std::thread::sleep(std::time::Duration::from_millis(5));
            }
            let _ = DwmUnregisterThumbnail(thumb);
        }
        let _ = DestroyWindow(host);
        started
    }
}

pub enum Ev { Open(isize), Close(isize) }
struct Req { items: Vec<(isize, String)>, cx: i32, bottom: i32, scale: f64, left: i32, right: i32 }
struct Card { h: isize, title: String, thumb: isize, rc: RECT, x: RECT }
#[derive(Default)]
struct Data { cards: Vec<Card>, hover: Option<(usize, bool)>, scale: f64, track: bool }

static WND: AtomicIsize = AtomicIsize::new(0);
static VIS: AtomicBool = AtomicBool::new(false);
static REQ: Mutex<Option<Req>> = Mutex::new(None);
static DATA: Mutex<Data> = Mutex::new(Data { cards: vec![], hover: None, scale: 1.0, track: false });
static CB: OnceLock<Box<dyn Fn(Ev) + Send + Sync>> = OnceLock::new();
const SHOW: u32 = WM_APP + 1;
const HIDE: u32 = WM_APP + 2;
const BG: COLORREF = COLORREF(0x0029_1F1A); // #1a1f29
const HOT: COLORREF = COLORREF(0x0044_3831);

fn wnd() -> HWND { HWND(WND.load(SeqCst) as *mut c_void) }
pub fn visible() -> bool { VIS.load(SeqCst) }
pub fn rect() -> Option<(i32, i32, i32, i32)> { if !visible() { return None; } let mut r = RECT::default(); unsafe { GetWindowRect(wnd(), &mut r).ok()?; } Some((r.left, r.top, r.right, r.bottom)) }
pub fn hide() { if visible() { unsafe { let _ = PostMessageW(Some(wnd()), HIDE, WPARAM(0), LPARAM(0)); } } }
/// cx — середина значка, bottom — нижний край окошка; left/right — края экрана
pub fn show(items: Vec<(isize, String)>, cx: i32, bottom: i32, scale: f64, left: i32, right: i32) {
    if WND.load(SeqCst) == 0 { return; }
    *REQ.lock().unwrap() = Some(Req { items, cx, bottom, scale, left, right });
    VIS.store(true, SeqCst);
    unsafe { let _ = PostMessageW(Some(wnd()), SHOW, WPARAM(0), LPARAM(0)); }
}

pub fn start(cb: impl Fn(Ev) + Send + Sync + 'static) {
    if CB.set(Box::new(cb)).is_err() { return; }
    std::thread::spawn(|| unsafe {
        let Ok(inst) = GetModuleHandleW(PCWSTR::null()) else { return };
        let class = w!("GlassDeskPreview");
        let wc = WNDCLASSW { lpfnWndProc: Some(wndproc), hInstance: inst.into(), lpszClassName: class, hCursor: LoadCursorW(None, IDC_ARROW).unwrap_or_default(), ..Default::default() };
        RegisterClassW(&wc);
        let Ok(h) = CreateWindowExW(WS_EX_TOOLWINDOW | WS_EX_TOPMOST | WS_EX_NOACTIVATE, class, w!("GlassDesk Preview"), WS_POPUP, 0, 0, 10, 10, None, None, Some(inst.into()), None) else { return };
        let (corner, border) = (DWMWCP_ROUND, COLORREF(0x0058_4C45));
        let _ = DwmSetWindowAttribute(h, DWMWA_WINDOW_CORNER_PREFERENCE, &corner as *const _ as *const c_void, 4);
        let _ = DwmSetWindowAttribute(h, DWMWA_BORDER_COLOR, &border as *const _ as *const c_void, 4);
        WND.store(h.0 as isize, SeqCst);
        let mut m = MSG::default();
        while GetMessageW(&mut m, None, 0, 0).as_bool() { let _ = TranslateMessage(&m); DispatchMessageW(&m); }
    });
}

unsafe fn clear(d: &mut Data) { for c in d.cards.drain(..) { if c.thumb != 0 { let _ = DwmUnregisterThumbnail(c.thumb); } } d.hover = None; }

unsafe fn build(h: HWND, r: Req) {
    let s = |v: f64| (v * r.scale).round() as i32;
    let (pad, head, maxw, maxh, gap) = (s(2.0), s(28.0), s(232.0), s(136.0), s(2.0));
    let mut d = DATA.lock().unwrap();
    clear(&mut d);
    d.scale = r.scale;
    let mut x = gap;
    let room = r.right - r.left - s(24.0);
    let mut thumbs = vec![];
    for (src, title) in r.items {
        let (mut t, mut tw, mut th) = (0isize, 0, 0);
        if let Ok(id) = DwmRegisterThumbnail(h, HWND(src as *mut c_void)) {
            t = id;
            if let Ok(z) = DwmQueryThumbnailSourceSize(id) { if z.cx > 40 && z.cy > 40 { let k = (maxw as f64 / z.cx as f64).min(maxh as f64 / z.cy as f64).min(1.0 * r.scale); tw = (z.cx as f64 * k) as i32; th = (z.cy as f64 * k) as i32; } }
            if tw == 0 || th == 0 { let _ = DwmUnregisterThumbnail(id); t = 0; tw = 0; th = 0; }
        }
        let cw = tw.max(s(168.0)) + pad * 2;
        if x + cw + gap > room && !d.cards.is_empty() { if t != 0 { let _ = DwmUnregisterThumbnail(t); } break; }
        let rc = RECT { left: x, top: gap, right: x + cw, bottom: gap + head + maxh + pad };
        thumbs.push((t, RECT { left: x + (cw - tw) / 2, top: gap + head + (maxh - th) / 2, right: x + (cw - tw) / 2 + tw, bottom: gap + head + (maxh - th) / 2 + th }));
        let cross = RECT { left: rc.right - s(28.0), top: rc.top + s(4.0), right: rc.right - s(5.0), bottom: rc.top + s(27.0) };
        d.cards.push(Card { h: src, title, thumb: t, rc, x: cross });
        x += cw + gap;
    }
    if d.cards.is_empty() { drop(d); VIS.store(false, SeqCst); let _ = ShowWindow(h, SW_HIDE); return; }
    drop(d); // SetWindowPos сразу присылает сообщения нашему же окну
    let (w, hh) = (x, gap * 2 + head + maxh + pad);
    let left = (r.cx - w / 2).min(r.right - w - s(8.0)).max(r.left + s(8.0));
    let _ = SetWindowPos(h, Some(HWND_TOPMOST), left, r.bottom - hh, w, hh, SWP_NOACTIVATE | SWP_SHOWWINDOW);
    for (t, rc) in thumbs {
        if t == 0 { continue; }
        let p = DWM_THUMBNAIL_PROPERTIES { dwFlags: DWM_TNP_RECTDESTINATION | DWM_TNP_VISIBLE | DWM_TNP_OPACITY, rcDestination: rc, opacity: 255, fVisible: true.into(), ..Default::default() };
        if DwmUpdateThumbnailProperties(t, &p).is_err() {
            let _ = DwmUnregisterThumbnail(t);
            if let Some(card) = DATA.lock().unwrap().cards.iter_mut().find(|c| c.thumb == t) {
                card.thumb = 0;
            }
        }
    }
    let _ = InvalidateRect(Some(h), None, false);
}

unsafe fn paint(h: HWND) {
    let mut ps = PAINTSTRUCT::default();
    let dc = BeginPaint(h, &mut ps);
    let mut cl = RECT::default();
    let _ = GetClientRect(h, &mut cl);
    // рисуем сначала в память, потом разом на экран — без мигания
    let mem = CreateCompatibleDC(Some(dc));
    let bmp = CreateCompatibleBitmap(dc, cl.right.max(1), cl.bottom.max(1));
    let old = SelectObject(mem, bmp.into());
    let bg = CreateSolidBrush(BG);
    FillRect(mem, &cl, bg);
    let d = DATA.lock().unwrap();
    let s = |v: f64| (v * d.scale).round() as i32;
    let font = CreateFontW(-s(13.0), 0, 0, 0, 600, 0, 0, 0, DEFAULT_CHARSET, OUT_DEFAULT_PRECIS, CLIP_DEFAULT_PRECIS, CLEARTYPE_QUALITY, 0, &HSTRING::from("Segoe UI"));
    let of = SelectObject(mem, font.into());
    SetBkMode(mem, TRANSPARENT);
    let text = |t: &str, mut r: RECT, c: u32, f: DRAW_TEXT_FORMAT| { SetTextColor(mem, COLORREF(c)); let mut b: Vec<u16> = t.encode_utf16().collect(); if !b.is_empty() { DrawTextW(mem, &mut b, &mut r, f); } };
    for (i, c) in d.cards.iter().enumerate() {
        let hot = matches!(d.hover, Some((k, _)) if k == i);
        if hot {
            let br = CreateSolidBrush(HOT);
            let (ob, op) = (SelectObject(mem, br.into()), SelectObject(mem, GetStockObject(NULL_PEN)));
            let _ = RoundRect(mem, c.rc.left, c.rc.top, c.rc.right + 1, c.rc.bottom + 1, s(14.0), s(14.0));
            SelectObject(mem, ob); SelectObject(mem, op); let _ = DeleteObject(br.into());
        }
        let r = RECT { left: c.rc.left + s(10.0), top: c.rc.top, right: if hot { c.x.left - s(4.0) } else { c.rc.right - s(10.0) }, bottom: c.rc.top + s(28.0) };
        text(&c.title, r, 0xFFFFFF, DT_SINGLELINE | DT_VCENTER | DT_END_ELLIPSIS | DT_NOPREFIX);
        if hot { text("✕", c.x, if matches!(d.hover, Some((_, true))) { 0x7078FF } else { 0xD8D8D8 }, DT_SINGLELINE | DT_VCENTER | DT_CENTER | DT_NOPREFIX); }
        if c.thumb == 0 { let r = RECT { left: c.rc.left + s(10.0), top: c.rc.top + s(74.0), right: c.rc.right - s(10.0), bottom: c.rc.bottom }; text("Превью недоступно.\nНажми, чтобы открыть", r, 0xC4B9B2, DT_CENTER | DT_WORDBREAK | DT_NOPREFIX); }
    }
    drop(d);
    let _ = BitBlt(dc, 0, 0, cl.right, cl.bottom, Some(mem), 0, 0, SRCCOPY);
    SelectObject(mem, of); SelectObject(mem, old);
    let _ = DeleteObject(font.into()); let _ = DeleteObject(bg.into()); let _ = DeleteObject(bmp.into()); let _ = DeleteDC(mem);
    let _ = EndPaint(h, &ps);
}

fn inside(r: &RECT, x: i32, y: i32) -> bool { x >= r.left && x < r.right && y >= r.top && y < r.bottom }
fn at(d: &Data, l: LPARAM) -> Option<(usize, bool)> {
    let (x, y) = ((l.0 & 0xffff) as i16 as i32, ((l.0 >> 16) & 0xffff) as i16 as i32);
    d.cards.iter().position(|c| inside(&c.rc, x, y)).map(|i| (i, inside(&d.cards[i].x, x, y)))
}
unsafe extern "system" fn wndproc(h: HWND, m: u32, w: WPARAM, l: LPARAM) -> LRESULT {
    match m {
        SHOW => { let r = REQ.lock().unwrap().take(); if let Some(r) = r { build(h, r); } }
        HIDE => { if REQ.lock().unwrap().is_none() { VIS.store(false, SeqCst); let _ = ShowWindow(h, SW_HIDE); clear(&mut DATA.lock().unwrap()); } }
        WM_PAINT => paint(h),
        WM_ERASEBKGND => return LRESULT(1),
        WM_MOUSEACTIVATE => return LRESULT(MA_NOACTIVATE as isize),
        WM_MOUSEMOVE => {
            let mut d = DATA.lock().unwrap();
            let n = at(&d, l);
            let (ch, tr) = (n != d.hover, !d.track);
            d.hover = n; d.track = true;
            drop(d);
            if tr { let mut t = TRACKMOUSEEVENT { cbSize: std::mem::size_of::<TRACKMOUSEEVENT>() as u32, dwFlags: TME_LEAVE, hwndTrack: h, dwHoverTime: 0 }; let _ = TrackMouseEvent(&mut t); }
            if ch { let _ = InvalidateRect(Some(h), None, false); }
        }
        WM_MOUSELEAVE => { { let mut d = DATA.lock().unwrap(); d.hover = None; d.track = false; } let _ = InvalidateRect(Some(h), None, false); }
        WM_LBUTTONUP | WM_MBUTTONUP => {
            let hit = { let d = DATA.lock().unwrap(); at(&d, l).map(|(i, x)| (d.cards[i].h, x)) };
            if let (Some((src, x)), Some(cb)) = (hit, CB.get()) { cb(if x || m == WM_MBUTTONUP { Ev::Close(src) } else { Ev::Open(src) }); }
        }
        _ => return DefWindowProcW(h, m, w, l),
    }
    LRESULT(0)
}
