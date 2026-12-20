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

pub fn set_wallpaper(path: &Path) {
    reg_set_sz(HKEY_CURRENT_USER, "Control Panel\\Desktop", "WallpaperStyle", "10");
    reg_set_sz(HKEY_CURRENT_USER, "Control Panel\\Desktop", "TileWallpaper", "0");
    let p = wide(&path.to_string_lossy());
    unsafe {
        let _ = SystemParametersInfoW(SPI_SETDESKWALLPAPER, 0, Some(p.as_ptr() as *mut c_void), SPIF_UPDATEINIFILE | SPIF_SENDCHANGE);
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
