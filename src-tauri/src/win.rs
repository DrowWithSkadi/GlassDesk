// Всё, что общается с Windows напрямую (вместо фонового PowerShell из прошлой версии)
#![allow(clippy::missing_safety_doc)]
use std::ffi::c_void;
use std::os::windows::process::CommandExt;
use std::path::Path;
use windows::core::{w, Interface, HSTRING, PCWSTR};
use windows::Win32::Foundation::{HWND, POINT, RECT};
use windows::Win32::Graphics::Gdi::*;
use windows::Win32::System::Com::*;
use windows::Win32::System::Registry::*;
use windows::Win32::UI::Shell::*;
use windows::Win32::UI::WindowsAndMessaging::*;

pub const NO_WINDOW: u32 = 0x0800_0000;

pub fn wide(s: &str) -> Vec<u16> { s.encode_utf16().chain(std::iter::once(0)).collect() }

pub fn hwnd_from(raw: isize) -> HWND { HWND(raw as *mut c_void) }

static POINTER_ACTIVE: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

pub fn reset_pointer() -> Result<(), String> {
    use std::sync::atomic::Ordering::SeqCst;
    if POINTER_ACTIVE.load(SeqCst) {
        unsafe { SystemParametersInfoW(SPI_SETCURSORS, 0, None, SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0)) }
            .map_err(|e| e.to_string())?;
        POINTER_ACTIVE.store(false, SeqCst);
    }
    Ok(())
}

pub fn set_pointer(path: &Path) -> Result<(), String> {
    unsafe {
        let handle = LoadCursorFromFileW(&HSTRING::from(path.as_os_str())).map_err(|e| e.to_string())?;
        SetSystemCursor(handle, OCR_NORMAL).map_err(|e| e.to_string())?;
    }
    POINTER_ACTIVE.store(true, std::sync::atomic::Ordering::SeqCst);
    Ok(())
}

// Single 32-bit CUR image. The XOR bitmap and one-bit transparency mask are bottom-up.
pub fn cursor_file(pixels: &[u8], hotspot: [u8;2]) -> Result<Vec<u8>, String> {
    if hotspot.iter().any(|v| *v>=32) || pixels.len() != 32*32*4 || !pixels.chunks_exact(4).any(|p| p[3] > 128) {
        return Err("Invalid cursor image".into());
    }
    let mut bytes = vec![0,0,2,0,1,0,32,32,0,0,hotspot[0],0,hotspot[1],0];
    for n in [4264u32,22,40,32,64,0x00200001,0,4224,0,0,0,0] {
        bytes.extend(n.to_le_bytes());
    }
    let mut mask = [0u8;128];
    for (y,row) in pixels.chunks_exact(128).rev().enumerate() {
        for (x,p) in row.chunks_exact(4).enumerate() {
            bytes.extend([p[2],p[1],p[0],p[3]]);
            if p[3] == 0 { mask[y*4+x/8] |= 128 >> (x%8); }
        }
    }
    bytes.extend(mask);
    Ok(bytes)
}

pub fn cursor() -> (i32, i32) {
    let mut p = POINT::default();
    unsafe { let _ = GetCursorPos(&mut p); }
    (p.x, p.y)
}

/// Прикрепить окно к рабочему столу: владелец — Progman, позиция — в самом низу
pub fn pin_to_desktop(h: HWND) {
    unsafe {
        if let Ok(pm) = FindWindowW(w!("Progman"), PCWSTR::null()) {
            SetWindowLongPtrW(h, GWLP_HWNDPARENT, pm.0 as isize);
        }
        send_bottom(h);
    }
}

/// Окно с виджетами всегда остаётся под всеми окнами. Клик по виджету делает его активным, и Windows хочет поднять его
/// наверх — перехватываем это и оставляем внизу. В режиме правки (FREE) поднимать можно.
pub static DESK_FREE: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
pub fn keep_at_bottom(h: HWND) {
    use windows::Win32::Foundation::{LPARAM, LRESULT, WPARAM};
    unsafe extern "system" fn proc_(h: HWND, m: u32, w: WPARAM, l: LPARAM, _id: usize, _d: usize) -> LRESULT {
        if m == WM_WINDOWPOSCHANGING && l.0 != 0 && !DESK_FREE.load(std::sync::atomic::Ordering::SeqCst) {
            let p = &mut *(l.0 as *mut WINDOWPOS);
            p.hwndInsertAfter = HWND_BOTTOM;
            p.flags &= !SWP_NOZORDER;
        }
        DefSubclassProc(h, m, w, l)
    }
    unsafe { let _ = SetWindowSubclass(h, Some(proc_), 0x6D1, 0); }
}

pub fn send_bottom(h: HWND) {
    unsafe { let _ = SetWindowPos(h, Some(HWND_BOTTOM), 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE); }
}

pub fn taskbar(show: bool) {
    let cmd = if show { SW_SHOW } else { SW_HIDE };
    unsafe {
        if let Ok(t) = FindWindowW(w!("Shell_TrayWnd"), PCWSTR::null()) { let _ = ShowWindow(t, cmd); }
        let mut prev: Option<HWND> = None;
        loop {
            match FindWindowExW(None, prev, w!("Shell_SecondaryTrayWnd"), PCWSTR::null()) {
                Ok(h) if !h.0.is_null() => { let _ = ShowWindow(h, cmd); prev = Some(h); }
                _ => break,
            }
        }
    }
}

/// Рабочая область основного монитора (без панели задач), в физических пикселях
pub fn work_area() -> (i32, i32, i32, i32) {
    let mut r = RECT::default();
    unsafe { let _ = SystemParametersInfoW(SPI_GETWORKAREA, 0, Some(&mut r as *mut _ as *mut c_void), SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0)); }
    (r.left, r.top, r.right - r.left, r.bottom - r.top)
}

// Use Explorer's own overflow control. Win+B is the fallback on other shell layouts.
pub fn expand_tray() -> windows::core::Result<bool> {
    use windows::Win32::UI::Accessibility::*;
    let Some(hwnd) = tray() else { return Ok(false) };
    unsafe {
        let ui: IUIAutomation = CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER)?;
        let taskbar = ui.ElementFromHandle(hwnd)?;
        let nodes = taskbar.FindAll(TreeScope_Descendants, &ui.CreateTrueCondition()?)?;
        for i in 0..nodes.Length()? {
            let Ok(node) = nodes.GetElement(i) else { continue };
            let class = node.CurrentClassName().unwrap_or_default().to_string();
            let name = node.CurrentName().unwrap_or_default().to_string().to_lowercase();
            if class.ends_with("ChevronIcon") || name.contains("show hidden icons")
                || name.contains("показать скрытые значки") || name.contains("отображать скрытые значки")
                || name.contains("kuva peidetud ikoonid") {
                if let Ok(invoke) = node.GetCurrentPatternAs::<IUIAutomationInvokePattern>(UIA_InvokePatternId) {
                    if invoke.Invoke().is_ok() { return Ok(true); }
                }
            }
        }
        Ok(false)
    }
}
fn tray() -> Option<HWND> { unsafe { FindWindowW(w!("Shell_TrayWnd"), PCWSTR::null()).ok() } }
pub fn taskbar_visible() -> bool { tray().map(|t| unsafe { IsWindowVisible(t).as_bool() }).unwrap_or(false) }
/// Нижняя граница для окон, когда панель задач на месте (если она сама прячется — весь экран)
pub fn taskbar_top(mon_bottom: i32) -> i32 {
    unsafe {
        let mut d = APPBARDATA { cbSize: std::mem::size_of::<APPBARDATA>() as u32, ..Default::default() };
        if SHAppBarMessage(ABM_GETSTATE, &mut d) & 1 != 0 { return mon_bottom; }
        let mut r = RECT::default();
        match tray() { Some(t) if GetWindowRect(t, &mut r).is_ok() && r.right - r.left > r.bottom - r.top && r.top > mon_bottom / 2 => r.top, _ => mon_bottom }
    }
}
/// Панель задач «прячется сама»: тогда Windows сама отдаёт её место развёрнутым окнам, и спорить с ней не надо
pub fn taskbar_autohide() -> bool { unsafe { let mut d = APPBARDATA { cbSize: std::mem::size_of::<APPBARDATA>() as u32, ..Default::default() }; SHAppBarMessage(ABM_GETSTATE, &mut d) & 1 != 0 } }
pub fn set_taskbar_autohide(v: bool) {
    unsafe {
        let mut d = APPBARDATA { cbSize: std::mem::size_of::<APPBARDATA>() as u32, ..Default::default() };
        let cur = SHAppBarMessage(ABM_GETSTATE, &mut d) as isize;
        if let Some(t) = tray() { d.hWnd = t; }
        d.lParam = windows::Win32::Foundation::LPARAM(if v { cur | 1 } else { cur & !1 });
        SHAppBarMessage(ABM_SETSTATE, &mut d);
    }
}
/// Показать или убрать окно, не отбирая фокус у программы, в которой работают
pub fn is_visible(h: HWND) -> bool { unsafe { IsWindowVisible(h).as_bool() } }
/// Пропускать клики сквозь окно. Видимость и всё остальное не трогаем
pub fn click_through(h: HWND, v: bool) {
    unsafe {
        let old = GetWindowLongPtrW(h, GWL_EXSTYLE);
        // оба признака вместе: «слоистое» окно без своей картинки Windows считает пустым, и клики летят сквозь него
        let t = (WS_EX_TRANSPARENT.0 | WS_EX_LAYERED.0) as isize;
        let new = if v { old | t } else { old & !t };
        if new != old { SetWindowLongPtrW(h, GWL_EXSTYLE, new); let _ = SetWindowPos(h, None, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED); }
    }
}
/// Окну нужна клавиатура (ввод пароля Wi-Fi) — на это время разрешаем ему быть активным
pub fn allow_focus(h: HWND, v: bool) {
    unsafe {
        let (old, f) = (GetWindowLongPtrW(h, GWL_EXSTYLE), WS_EX_NOACTIVATE.0 as isize);
        SetWindowLongPtrW(h, GWL_EXSTYLE, if v { old & !f } else { old | f });
        if v { let _ = SetForegroundWindow(h); }
    }
}
pub fn show_quiet(h: HWND, v: bool) {
    unsafe {
        let _ = ShowWindow(h, if v { SW_SHOWNOACTIVATE } else { SW_HIDE });
        if v { let _ = SetWindowPos(h, Some(HWND_TOPMOST), 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE); }
    }
}
pub fn activate(raw: isize) { unsafe { let _ = SetForegroundWindow(hwnd_from(raw)); } }
/// Место, которое занимают развёрнутые окна. Уже развёрнутые сразу подгоняем под новое, чтобы не оставалось полосок
pub fn set_work_area(new: (i32, i32, i32, i32)) {
    let (ox, oy, ow, oh) = work_area();
    let old = (ox, oy, ox + ow, oy + oh);
    if old == new { return; }
    let mut r = RECT { left: new.0, top: new.1, right: new.2, bottom: new.3 };
    unsafe {
        let _ = SystemParametersInfoW(SPI_SETWORKAREA, 0, Some(&mut r as *mut _ as *mut c_void), SPIF_SENDCHANGE);
        for w in windows_list(true) {
            let h = hwnd_from(w.h);
            if w.iconic || !IsZoomed(h).as_bool() { continue; }
            // у развёрнутого окна рамка чуть вылезает за край — сохраняем этот вылет
            let k = |d: i32| d.clamp(0, 16);
            let (l, t, rr, b) = (new.0 - k(old.0 - w.rect.0), new.1 - k(old.1 - w.rect.1), new.2 + k(w.rect.2 - old.2), new.3 + k(w.rect.3 - old.3));
            let _ = SetWindowPos(h, None, l, t, rr - l, b - t, SWP_NOZORDER | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS);
        }
    }
}
pub fn zoomed(raw: isize) -> bool { unsafe { IsZoomed(hwnd_from(raw)).as_bool() } }
pub fn close_window(raw: isize) { unsafe { let _ = PostMessageW(Some(hwnd_from(raw)), WM_CLOSE, windows::Win32::Foundation::WPARAM(0), windows::Win32::Foundation::LPARAM(0)); } }
pub fn window_title(raw: isize) -> String { let mut t = [0u16; 200]; let n = unsafe { GetWindowTextW(hwnd_from(raw), &mut t) }.max(0) as usize; String::from_utf16_lossy(&t[..n]) }
/// Понятное имя программы из её файла («Google Chrome», а не chrome.exe)
pub fn exe_name(path: &str) -> String {
    use windows::Win32::Storage::FileSystem::*;
    let stem = Path::new(path).file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
    unsafe {
        let p = HSTRING::from(path);
        let n = GetFileVersionInfoSizeW(&p, None);
        if n == 0 { return stem; }
        let mut buf = vec![0u8; n as usize];
        if GetFileVersionInfoW(&p, None, n, buf.as_mut_ptr() as *mut c_void).is_err() { return stem; }
        let (mut ptr, mut len) = (std::ptr::null_mut::<c_void>(), 0u32);
        if !VerQueryValueW(buf.as_ptr() as *const c_void, w!("\\VarFileInfo\\Translation"), &mut ptr, &mut len).as_bool() || len < 4 { return stem; }
        let t = std::slice::from_raw_parts(ptr as *const u16, 2);
        let q = HSTRING::from(format!("\\StringFileInfo\\{:04x}{:04x}\\FileDescription", t[0], t[1]));
        if !VerQueryValueW(buf.as_ptr() as *const c_void, &q, &mut ptr, &mut len).as_bool() || len < 2 { return stem; }
        let s = String::from_utf16_lossy(std::slice::from_raw_parts(ptr as *const u16, len as usize - 1)).trim_matches(char::from(0)).trim().to_string();
        if s.is_empty() || s.chars().count() > 40 { stem } else { s }
    }
}

pub struct Fg { pub rect: (i32, i32, i32, i32), pub class: String, pub pid: u32, pub iconic: bool }

pub fn foreground() -> Option<Fg> {
    unsafe {
        let h = GetForegroundWindow();
        if h.0.is_null() { return None; }
        let mut r = RECT::default();
        GetWindowRect(h, &mut r).ok()?;
        let mut buf = [0u16; 256];
        let n = GetClassNameW(h, &mut buf);
        let class = String::from_utf16_lossy(&buf[..n.max(0) as usize]);
        let mut pid = 0u32;
        GetWindowThreadProcessId(h, Some(&mut pid));
        Some(Fg { rect: (r.left, r.top, r.right, r.bottom), class, pid, iconic: IsIconic(h).as_bool() })
    }
}

fn reg_set_sz(root: HKEY, key: &str, name: &str, val: &str) {
    let v = wide(val);
    unsafe {
        let _ = RegSetKeyValueW(root, &HSTRING::from(key), &HSTRING::from(name), REG_SZ.0, Some(v.as_ptr() as *const c_void), (v.len() * 2) as u32);
    }
}
fn reg_del(root: HKEY, key: &str, name: &str) {
    unsafe { let _ = RegDeleteKeyValueW(root, &HSTRING::from(key), &HSTRING::from(name)); }
}

pub fn wallpaper_path() -> Option<std::path::PathBuf> {
    let mut buf = vec![0u16; 32768];
    unsafe { SystemParametersInfoW(SPI_GETDESKWALLPAPER, buf.len() as u32,
        Some(buf.as_mut_ptr().cast()), SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0)).ok()?; }
    let end = buf.iter().position(|v| *v == 0)?;
    Some(String::from_utf16(&buf[..end]).ok()?.into())
}
pub fn set_wallpaper(path: &Path) -> bool {
    reg_set_sz(HKEY_CURRENT_USER, "Control Panel\\Desktop", "WallpaperStyle", "10");
    reg_set_sz(HKEY_CURRENT_USER, "Control Panel\\Desktop", "TileWallpaper", "0");
    change_wall_image(path)
}
pub fn change_wall_image(path: &Path) -> bool {
    let p = wide(&path.to_string_lossy());
    unsafe {
        SystemParametersInfoW(SPI_SETDESKWALLPAPER, 0, Some(p.as_ptr() as *mut c_void), SPIF_UPDATEINIFILE | SPIF_SENDCHANGE).is_ok()
    }
}

pub fn set_autostart(on: bool, exe: &Path) {
    let key = "Software\\Microsoft\\Windows\\CurrentVersion\\Run";
    if on { reg_set_sz(HKEY_CURRENT_USER, key, "GlassDesk", &format!("\"{}\" --autostart", exe.display())); }
    else { reg_del(HKEY_CURRENT_USER, key, "GlassDesk"); }
}

/// Регистрируем имя приложения для уведомлений Windows (без ярлыка)
pub fn register_aumid(aumid: &str, icon: &Path) {
    let key = format!("Software\\Classes\\AppUserModelId\\{aumid}");
    reg_set_sz(HKEY_CURRENT_USER, &key, "DisplayName", "GlassDesk");
    reg_set_sz(HKEY_CURRENT_USER, &key, "IconUri", &icon.to_string_lossy());
    unsafe { let _ = SetCurrentProcessExplicitAppUserModelID(&HSTRING::from(aumid)); }
}

pub fn toast(aumid: &str, title: &str, body: &str) {
    use windows::Data::Xml::Dom::XmlDocument;
    use windows::UI::Notifications::{ToastNotification, ToastNotificationManager};
    let esc = |s: &str| s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;");
    let xml = format!("<toast><visual><binding template=\"ToastGeneric\"><text>{}</text><text>{}</text></binding></visual></toast>", esc(title), esc(body));
    let r: windows::core::Result<()> = (|| {
        let doc = XmlDocument::new()?;
        doc.LoadXml(&HSTRING::from(xml))?;
        let t = ToastNotification::CreateToastNotification(&doc)?;
        ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(aumid))?.Show(&t)?;
        Ok(())
    })();
    let _ = r;
}

pub fn shell_open(target: &str) -> bool {
    unsafe {
        let r = ShellExecuteW(None, w!("open"), &HSTRING::from(target), PCWSTR::null(), PCWSTR::null(), SW_SHOWNORMAL);
        r.0 as isize > 32
    }
}

pub fn show_in_folder(path: &str) {
    let _ = std::process::Command::new("explorer.exe").arg(format!("/select,{path}")).spawn();
}

pub fn spawn_detached(exe: &str, args: &[String]) {
    let mut c = std::process::Command::new(exe);
    c.args(args);
    if let Some(dir) = Path::new(exe).parent() { if dir.exists() { c.current_dir(dir); } }
    let _ = c.creation_flags(0x0000_0008 /* DETACHED_PROCESS */).spawn();
}

pub fn com_init() { unsafe { let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED); } }

/// Ярлык .lnk → (цель, файл иконки, индекс иконки)
pub fn read_lnk(path: &str) -> Option<(String, String, i32)> {
    unsafe {
        let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER).ok()?;
        let pf: IPersistFile = link.cast().ok()?;
        pf.Load(&HSTRING::from(path), STGM_READ).ok()?;
        let mut buf = [0u16; 520];
        let _ = link.GetPath(&mut buf, std::ptr::null_mut(), 0);
        let target = String::from_utf16_lossy(&buf[..buf.iter().position(|&c| c == 0).unwrap_or(0)]);
        let mut ibuf = [0u16; 520];
        let mut idx = 0i32;
        let _ = link.GetIconLocation(&mut ibuf, &mut idx);
        let icon = String::from_utf16_lossy(&ibuf[..ibuf.iter().position(|&c| c == 0).unwrap_or(0)]);
        Some((target, icon, idx))
    }
}

pub fn make_lnk(lnk: &Path, target: &Path, desc: &str) -> bool {
    unsafe {
        let r: windows::core::Result<()> = (|| {
            let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
            link.SetPath(&HSTRING::from(target.as_os_str()))?;
            link.SetIconLocation(&HSTRING::from(target.as_os_str()), 0)?;
            link.SetDescription(&HSTRING::from(desc))?;
            if let Some(d) = target.parent() { link.SetWorkingDirectory(&HSTRING::from(d.as_os_str()))?; }
            let pf: IPersistFile = link.cast()?;
            pf.Save(&HSTRING::from(lnk.as_os_str()), true)?;
            Ok(())
        })();
        r.is_ok()
    }
}

/// Чёткая иконка 256×256 так, как её показывает сам Проводник (работает и для программ из Microsoft Store).
/// Мелкие старые иконки приходят маленькими в большом кадре — обрезаем пустые поля.
pub fn shell_icon_png(target: &str, out: &Path) -> bool {
    use windows::Win32::Foundation::SIZE;
    unsafe {
        let Ok(f) = SHCreateItemFromParsingName::<_, _, IShellItemImageFactory>(&HSTRING::from(target), None) else { return false };
        let Ok(hb) = f.GetImage(SIZE { cx: 256, cy: 256 }, SIIGBF_ICONONLY | SIIGBF_BIGGERSIZEOK) else { return false };
        let mut bm = BITMAP::default();
        GetObjectW(HGDIOBJ(hb.0), std::mem::size_of::<BITMAP>() as i32, Some(&mut bm as *mut _ as *mut c_void));
        let (w, h) = (bm.bmWidth, bm.bmHeight.abs());
        if w <= 0 || h <= 0 || w > 1024 || h > 1024 { let _ = DeleteObject(HGDIOBJ(hb.0)); return false; }
        let mut bi = BITMAPINFO::default();
        bi.bmiHeader = BITMAPINFOHEADER { biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32, biWidth: w, biHeight: -h, biPlanes: 1, biBitCount: 32, biCompression: BI_RGB.0, ..Default::default() };
        let mut px = vec![0u8; (w * h * 4) as usize];
        let dc = CreateCompatibleDC(None);
        GetDIBits(dc, hb, 0, h as u32, Some(px.as_mut_ptr() as *mut c_void), &mut bi, DIB_RGB_COLORS);
        let _ = DeleteDC(dc);
        let _ = DeleteObject(HGDIOBJ(hb.0));
        let (w, h) = (w as usize, h as usize);
        // цвета приходят умноженными на прозрачность — возвращаем обычные и ищем границы рисунка
        let (mut x0, mut y0, mut x1, mut y1) = (w, h, 0usize, 0usize);
        for y in 0..h { for x in 0..w {
            let p = &mut px[(y * w + x) * 4..(y * w + x) * 4 + 4];
            p.swap(0, 2);
            let a = p[3] as u32;
            if a > 0 && a < 255 { for k in 0..3 { p[k] = ((p[k] as u32 * 255 + a / 2) / a).min(255) as u8; } }
            if a > 8 { x0 = x0.min(x); y0 = y0.min(y); x1 = x1.max(x); y1 = y1.max(y); }
        } }
        if x1 < x0 || y1 < y0 { return false; }
        let side = (x1 - x0 + 1).max(y1 - y0 + 1);
        let (cx, cy, cw, ch) = if side * 2 < w.max(h) {
            let s = (side + 2).min(w).min(h);
            let ox = ((x0 + x1 + 1) / 2).saturating_sub(s / 2).min(w - s); let oy = ((y0 + y1 + 1) / 2).saturating_sub(s / 2).min(h - s);
            (ox, oy, s, s)
        } else { (0, 0, w, h) };
        let mut img = Vec::with_capacity(cw * ch * 4);
        for y in cy..cy + ch { img.extend_from_slice(&px[(y * w + cx) * 4..(y * w + cx + cw) * 4]); }
        let Ok(file) = std::fs::File::create(out) else { return false };
        let mut enc = png::Encoder::new(std::io::BufWriter::new(file), cw as u32, ch as u32);
        enc.set_color(png::ColorType::Rgba); enc.set_depth(png::BitDepth::Eight);
        let Ok(mut wr) = enc.write_header() else { return false };
        wr.write_image_data(&img).is_ok()
    }
}

/* ---------------- Что под панелью ---------------- */
/// Не показывать наше окно в снимках экрана: тогда снимок места под панелью — это то, что за ней, а не она сама
pub fn exclude_from_capture(h: HWND, on: bool) -> bool {
    unsafe { SetWindowDisplayAffinity(h, if on { WDA_EXCLUDEFROMCAPTURE } else { WDA_NONE }).is_ok() }
}
/// Кусочек экрана в RGBA
pub fn grab(x: i32, y: i32, w: i32, h: i32) -> Option<Vec<u8>> {
    if w <= 0 || h <= 0 || w > 8000 || h > 2000 { return None; }
    unsafe {
        let screen = GetDC(None);
        if screen.0.is_null() { return None; }
        let mem = CreateCompatibleDC(Some(screen));
        let mut bi = BITMAPINFO::default();
        bi.bmiHeader = BITMAPINFOHEADER { biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32, biWidth: w, biHeight: -h, biPlanes: 1, biBitCount: 32, biCompression: BI_RGB.0, ..Default::default() };
        let mut bits: *mut c_void = std::ptr::null_mut();
        let mut out = None;
        if let Ok(bmp) = CreateDIBSection(Some(mem), &bi, DIB_RGB_COLORS, &mut bits, None, 0) {
            let old = SelectObject(mem, HGDIOBJ(bmp.0));
            if BitBlt(mem, 0, 0, w, h, Some(screen), x, y, SRCCOPY).is_ok() && !bits.is_null() {
                let _ = GdiFlush();
                let mut v = std::slice::from_raw_parts(bits as *const u8, (w * h * 4) as usize).to_vec();
                for p in v.chunks_exact_mut(4) { p.swap(0, 2); p[3] = 255; }
                out = Some(v);
            }
            SelectObject(mem, old);
            let _ = DeleteObject(HGDIOBJ(bmp.0));
        }
        let _ = DeleteDC(mem);
        ReleaseDC(None, screen);
        out
    }
}

pub struct Win { pub h: isize, pub pid: u32, pub class: String, pub rect: (i32, i32, i32, i32), pub iconic: bool, pub title: String }
/// Окна программ сверху вниз (без служебных, невидимых и наших)
pub fn windows_list(titles: bool) -> Vec<Win> {
    use windows::core::BOOL;
    use windows::Win32::Foundation::LPARAM;
    use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
    struct Ctx { out: Vec<Win>, titles: bool, me: u32 }
    unsafe extern "system" fn cb(h: HWND, lp: LPARAM) -> BOOL {
        let c = &mut *(lp.0 as *mut Ctx);
        if !IsWindowVisible(h).as_bool() { return true.into(); }
        let mut pid = 0u32;
        GetWindowThreadProcessId(h, Some(&mut pid));
        if pid == c.me { // из своих окон считаем только настройки
            let mut t = [0u16; 64];
            let n = GetWindowTextW(h, &mut t).max(0) as usize;
            if c.titles || String::from_utf16_lossy(&t[..n]) != "GlassDesk — Настройки" { return true.into(); }
        }
        let ex = GetWindowLongPtrW(h, GWL_EXSTYLE) as u32;
        if ex & WS_EX_TRANSPARENT.0 != 0 { return true.into(); } // прозрачные для мыши накладки
        let mut cloaked = 0u32;
        let _ = DwmGetWindowAttribute(h, DWMWA_CLOAKED, &mut cloaked as *mut _ as *mut c_void, 4);
        if cloaked != 0 { return true.into(); }
        let mut buf = [0u16; 128];
        let n = GetClassNameW(h, &mut buf).max(0) as usize;
        let class = String::from_utf16_lossy(&buf[..n]);
        if matches!(class.as_str(), "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd" | "Windows.UI.Core.CoreWindow" | "tooltips_class32" | "CEF-OSC-WIDGET") { return true.into(); }
        // невидимые накладки поверх всего экрана (NVIDIA, запись экрана, подсказки) — это не окна программ
        if ex & WS_EX_TOPMOST.0 != 0 && ex & (WS_EX_NOACTIVATE.0 | WS_EX_TOOLWINDOW.0) != 0 { return true.into(); }
        if ex & WS_EX_LAYERED.0 != 0 && ex & WS_EX_NOACTIVATE.0 != 0 { return true.into(); }
        { let mut t = [0u16; 64]; let n = GetWindowTextW(h, &mut t).max(0) as usize; if String::from_utf16_lossy(&t[..n]).starts_with("NVIDIA GeForce Overlay") { return true.into(); } }
        let mut r = RECT::default();
        if GetWindowRect(h, &mut r).is_err() { return true.into(); }
        let iconic = IsIconic(h).as_bool();
        if !iconic && (r.right - r.left < 80 || r.bottom - r.top < 60) { return true.into(); }
        let mut title = String::new();
        if c.titles {
            // программа = окно с заголовком и без хозяина
            if GetWindowTextLengthW(h) == 0 || ex & (WS_EX_TOOLWINDOW.0 | WS_EX_NOACTIVATE.0) != 0 || !GetWindow(h, GW_OWNER).map(|o| o.0.is_null()).unwrap_or(true) { return true.into(); }
            let mut t = [0u16; 256];
            let n = GetWindowTextW(h, &mut t).max(0) as usize;
            title = String::from_utf16_lossy(&t[..n]);
        }
        c.out.push(Win { h: h.0 as isize, pid, class, rect: (r.left, r.top, r.right, r.bottom), iconic, title });
        true.into()
    }
    let mut c = Ctx { out: vec![], titles, me: std::process::id() };
    unsafe { let _ = EnumWindows(Some(cb), LPARAM(&mut c as *mut Ctx as isize)); }
    c.out
}
pub fn exe_of(pid: u32) -> String {
    use windows::Win32::Foundation::CloseHandle;
    use windows::Win32::System::Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION};
    unsafe {
        let Ok(ph) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else { return exe_of_guarded(pid) };
        let mut buf = [0u16; 520];
        let mut n = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(ph, PROCESS_NAME_WIN32, windows::core::PWSTR(buf.as_mut_ptr()), &mut n).is_ok();
        let _ = CloseHandle(ph);
        if ok { String::from_utf16_lossy(&buf[..n as usize]).to_lowercase() } else { exe_of_guarded(pid) }
    }
}
/// Иконка программы сменилась — просим Проводник обновить ярлыки
pub fn refresh_icons() { unsafe { SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, None, None); } }
pub fn fg_hwnd() -> isize { unsafe { GetForegroundWindow().0 as isize } }
/// Как на панели задач: окно свёрнуто или позади — показать, уже впереди — свернуть
pub fn toggle_window(raw: isize, front: bool) {
    let h = hwnd_from(raw);
    unsafe {
        if !IsWindow(Some(h)).as_bool() { return; }
        if front && !IsIconic(h).as_bool() { let _ = ShowWindowAsync(h, SW_MINIMIZE); return; }
    }
    raise(raw);
}
/// Развернуть окно и вывести вперёд. Игры часто запущены от администратора, и обычные просьбы от нас Windows им не передаёт,
/// поэтому пробуем по очереди: обычный способ, потом тот, которым пользуется Alt+Tab, и в крайнем случае — просим разрешение
pub fn raise(raw: isize) { std::thread::spawn(move || if !raise_now(raw) { raise_admin(raw); }); }
pub fn raise_now(raw: isize) -> bool {
    let h = hwnd_from(raw);
    let wait = |ms: u64, ok: &dyn Fn() -> bool| { for _ in 0..ms / 25 { if ok() { return true; } std::thread::sleep(std::time::Duration::from_millis(25)); } ok() };
    unsafe {
        let up = || !IsIconic(h).as_bool();
        if !IsWindow(Some(h)).as_bool() { return true; }
        if !up() { let _ = ShowWindowAsync(h, SW_RESTORE); wait(250, &up); }
        if !up() { SwitchToThisWindow(h, true); wait(500, &up); }
        if !up() { let _ = PostMessageW(Some(h), WM_SYSCOMMAND, windows::Win32::Foundation::WPARAM(SC_RESTORE as usize), windows::Win32::Foundation::LPARAM(0)); wait(300, &up); }
        if !up() { return false; }
        let _ = SetForegroundWindow(h);
        if !wait(150, &|| GetForegroundWindow() == h) { SwitchToThisWindow(h, true); }
        true
    }
}
fn raise_admin(raw: isize) {
    let Ok(exe) = std::env::current_exe() else { return };
    unsafe { ShellExecuteW(None, w!("runas"), &HSTRING::from(exe.as_os_str()), &HSTRING::from(format!("--raise {raw}")), PCWSTR::null(), SW_SHOWNORMAL); }
}
pub fn alive(raw: isize) -> bool { unsafe { IsWindow(Some(hwnd_from(raw))).as_bool() } }

/// Путь к программе, которая не даёт себя открыть (защита игры): узнаём у самой Windows
fn exe_of_guarded(pid: u32) -> String {
    #[repr(C)] struct Info { pid: usize, len: u16, max: u16, buf: *mut u16 }
    #[link(name = "ntdll")] extern "system" { fn NtQuerySystemInformation(class: u32, info: *mut c_void, len: u32, ret: *mut u32) -> i32; }
    unsafe {
        let mut b = [0u16; 1024];
        let mut i = Info { pid: pid as usize, len: 0, max: 2046, buf: b.as_mut_ptr() };
        if NtQuerySystemInformation(88, &mut i as *mut _ as *mut c_void, std::mem::size_of::<Info>() as u32, std::ptr::null_mut()) < 0 { return String::new(); }
        let p = String::from_utf16_lossy(&b[..(i.len as usize / 2).min(1023)]);
        // \Device\HarddiskVolume3\... → C:\...
        for l in b'A'..=b'Z' {
            let mut t = [0u16; 512];
            let n = windows::Win32::Storage::FileSystem::QueryDosDeviceW(&HSTRING::from(format!("{}:", l as char)), Some(&mut t));
            if n == 0 { continue; }
            let dev = String::from_utf16_lossy(&t[..t.iter().position(|c| *c == 0).unwrap_or(0)]);
            if !dev.is_empty() && p.starts_with(&format!("{dev}\\")) { return format!("{}:{}", l as char, &p[dev.len()..]).to_lowercase(); }
        }
        String::new()
    }
}

/// Достаём иконку программы (256×256, если есть) и сохраняем PNG
pub fn extract_icon_png(src: &str, index: i32, out: &Path) -> bool {
    let src = expand_env(src);
    let mut name = [0u16; 260];
    for (i, c) in src.encode_utf16().take(259).enumerate() { name[i] = c; }
    let mut icons = [HICON::default(); 1];
    let mut ids = [0u32; 1];
    unsafe {
        let n = PrivateExtractIconsW(&name, index, 256, 256, Some(&mut icons), Some(ids.as_mut_ptr()), 0);
        if n == 0 || n == u32::MAX || icons[0].is_invalid() {
            // запасной вариант — системная иконка файла
            let mut info = SHFILEINFOW::default();
            let w = wide(&src);
            let r = SHGetFileInfoW(PCWSTR(w.as_ptr()), windows::Win32::Storage::FileSystem::FILE_FLAGS_AND_ATTRIBUTES(0), Some(&mut info), std::mem::size_of::<SHFILEINFOW>() as u32, SHGFI_ICON | SHGFI_LARGEICON);
            if r == 0 || info.hIcon.is_invalid() { return false; }
            icons[0] = info.hIcon;
        }
        let ok = hicon_to_png(icons[0], out);
        let _ = DestroyIcon(icons[0]);
        ok
    }
}

unsafe fn hicon_to_png(hicon: HICON, out: &Path) -> bool {
    let mut ii = ICONINFO::default();
    if GetIconInfo(hicon, &mut ii).is_err() { return false; }
    let mut bm = BITMAP::default();
    let hbm = if !ii.hbmColor.is_invalid() { ii.hbmColor } else { ii.hbmMask };
    GetObjectW(HGDIOBJ(hbm.0), std::mem::size_of::<BITMAP>() as i32, Some(&mut bm as *mut _ as *mut c_void));
    let (w, h) = (bm.bmWidth, if ii.hbmColor.is_invalid() { bm.bmHeight / 2 } else { bm.bmHeight });
    if w <= 0 || h <= 0 { return false; }
    let dc = CreateCompatibleDC(None);
    let mut bi = BITMAPINFO::default();
    bi.bmiHeader.biSize = std::mem::size_of::<BITMAPINFOHEADER>() as u32;
    bi.bmiHeader.biWidth = w;
    bi.bmiHeader.biHeight = -h;
    bi.bmiHeader.biPlanes = 1;
    bi.bmiHeader.biBitCount = 32;
    bi.bmiHeader.biCompression = BI_RGB.0;
    let mut px = vec![0u8; (w * h * 4) as usize];
    GetDIBits(dc, ii.hbmColor, 0, h as u32, Some(px.as_mut_ptr() as *mut c_void), &mut bi, DIB_RGB_COLORS);
    // старые иконки без альфа-канала: берём прозрачность из маски
    if !px.chunks(4).any(|p| p[3] != 0) && !ii.hbmMask.is_invalid() {
        let mut mk = vec![0u8; (w * h * 4) as usize];
        GetDIBits(dc, ii.hbmMask, 0, h as u32, Some(mk.as_mut_ptr() as *mut c_void), &mut bi, DIB_RGB_COLORS);
        for i in 0..(w * h) as usize { px[i * 4 + 3] = if mk[i * 4] == 0 { 255 } else { 0 }; }
    }
    let _ = DeleteDC(dc);
    if !ii.hbmColor.is_invalid() { let _ = DeleteObject(HGDIOBJ(ii.hbmColor.0)); }
    if !ii.hbmMask.is_invalid() { let _ = DeleteObject(HGDIOBJ(ii.hbmMask.0)); }
    for p in px.chunks_mut(4) { p.swap(0, 2); } // BGRA → RGBA
    let f = match std::fs::File::create(out) { Ok(f) => f, Err(_) => return false };
    let mut enc = png::Encoder::new(std::io::BufWriter::new(f), w as u32, h as u32);
    enc.set_color(png::ColorType::Rgba);
    enc.set_depth(png::BitDepth::Eight);
    match enc.write_header() { Ok(mut wr) => wr.write_image_data(&px).is_ok(), Err(_) => false }
}

pub fn expand_env(s: &str) -> String {
    let mut out = String::new();
    let mut rest = s;
    while let Some(a) = rest.find('%') {
        out.push_str(&rest[..a]);
        if let Some(b) = rest[a + 1..].find('%') {
            let name = &rest[a + 1..a + 1 + b];
            out.push_str(&std::env::var(name).unwrap_or_else(|_| format!("%{name}%")));
            rest = &rest[a + 2 + b..];
        } else { out.push_str(&rest[a..]); rest = ""; }
    }
    out.push_str(rest);
    out
}

/// Приложения из Microsoft Store (одноразовый запуск PowerShell, в фоне не висит)
pub fn start_apps() -> Vec<(String, String)> {
    let out = std::process::Command::new("powershell.exe")
        .args(["-NoProfile", "-NonInteractive", "-Command", "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-StartApps | Select-Object Name,AppID | ConvertTo-Json -Compress"])
        .creation_flags(NO_WINDOW)
        .output();
    let mut res = vec![];
    if let Ok(o) = out {
        if let Ok(v) = serde_json::from_slice::<serde_json::Value>(&o.stdout) {
            let arr = if v.is_array() { v.as_array().cloned().unwrap_or_default() } else { vec![v] };
            for a in arr {
                if let (Some(n), Some(id)) = (a["Name"].as_str(), a["AppID"].as_str()) { res.push((n.to_string(), id.to_string())); }
            }
        }
    }
    res
}

/// Вывести на передний план окно приложения, которое сейчас играет музыку (по его AUMID из медиа-сессии)
pub fn focus_app(aumid: &str) -> bool {
    use windows::Win32::Foundation::{CloseHandle, LPARAM};
    use windows::core::BOOL;
    use windows::Win32::System::Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION};
    let id = aumid.to_lowercase();
    let exe: String = if id.contains("spotify") { "spotify.exe".into() }
        else if id.contains("msedge") || id.contains("edge") { "msedge.exe".into() }
        else if id.contains("chrome") { "chrome.exe".into() }
        else if id.contains("firefox") { "firefox.exe".into() }
        else if id.contains("opera") { "opera.exe".into() }
        else if id.contains("yandex") { "browser.exe".into() }
        else if id.contains("telegram") { "telegram.exe".into() }
        else if id.contains("vlc") { "vlc.exe".into() }
        else if id.ends_with(".exe") { id.rsplit(['\\', '/']).next().unwrap_or(&id).to_string() }
        else { String::new() };
    if exe.is_empty() {
        if aumid.is_empty() { return false; }
        // приложения из Microsoft Store открываются по своему AUMID
        let _ = std::process::Command::new("explorer.exe").arg(format!("shell:AppsFolder\\{aumid}")).creation_flags(NO_WINDOW).spawn();
        return true;
    }
    struct Ctx { exe: String, best: HWND, area: i64 }
    unsafe extern "system" fn cb(h: HWND, lp: LPARAM) -> BOOL {
        let c = &mut *(lp.0 as *mut Ctx);
        if !IsWindowVisible(h).as_bool() || GetWindowTextLengthW(h) == 0 { return true.into(); }
        if !GetWindow(h, GW_OWNER).map(|o| o.0.is_null()).unwrap_or(true) { return true.into(); }
        let mut pid = 0u32;
        GetWindowThreadProcessId(h, Some(&mut pid));
        let Ok(ph) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else { return true.into() };
        let mut buf = [0u16; 520];
        let mut n = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(ph, PROCESS_NAME_WIN32, windows::core::PWSTR(buf.as_mut_ptr()), &mut n).is_ok();
        let _ = CloseHandle(ph);
        if !ok { return true.into(); }
        let path = String::from_utf16_lossy(&buf[..n as usize]).to_lowercase();
        if !path.ends_with(&format!("\\{}", c.exe)) { return true.into(); }
        let mut r = RECT::default();
        let _ = GetWindowRect(h, &mut r);
        let area = ((r.right - r.left) as i64 * (r.bottom - r.top) as i64).max(1);
        if area > c.area { c.area = area; c.best = h; }
        true.into()
    }
    let mut ctx = Ctx { exe, best: HWND(std::ptr::null_mut()), area: 0 };
    unsafe {
        let _ = EnumWindows(Some(cb), LPARAM(&mut ctx as *mut Ctx as isize));
        if ctx.best.0.is_null() { return false; }
        if IsIconic(ctx.best).as_bool() { let _ = ShowWindow(ctx.best, SW_RESTORE); }
        let _ = SetForegroundWindow(ctx.best);
    }
    true
}
