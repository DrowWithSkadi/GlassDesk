// Установщик GlassDesk: кладёт программу в %LOCALAPPDATA%\Programs\GlassDesk, создаёт ярлыки и запускает её.
#![windows_subsystem = "windows"]
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use windows::core::{w, Interface, HSTRING};
use windows::Win32::System::Com::*;
use windows::Win32::System::Registry::*;
use windows::Win32::UI::Shell::*;
use windows::Win32::UI::WindowsAndMessaging::*;

static APP: &[u8] = include_bytes!("../payload/GlassDesk.exe");
#[cfg(not(target_env = "msvc"))]
static LOADER: &[u8] = include_bytes!("../payload/WebView2Loader.dll");
const VERSION: &str = env!("CARGO_PKG_VERSION");

fn msg(text: &str, icon: MESSAGEBOX_STYLE) {
    unsafe { MessageBoxW(None, &HSTRING::from(text), w!("GlassDesk"), MB_OK | icon); }
}

fn lnk(path: &Path, target: &Path, desc: &str) {
    unsafe {
        let r: windows::core::Result<()> = (|| {
            let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER)?;
            link.SetPath(&HSTRING::from(target.as_os_str()))?;
            link.SetIconLocation(&HSTRING::from(target.as_os_str()), 0)?;
            link.SetDescription(&HSTRING::from(desc))?;
            if let Some(d) = target.parent() { link.SetWorkingDirectory(&HSTRING::from(d.as_os_str()))?; }
            let pf: IPersistFile = link.cast()?;
            pf.Save(&HSTRING::from(path.as_os_str()), true)?;
            Ok(())
        })();
        let _ = r;
    }
}

fn webview2_installed() -> bool {
    let keys = [
        (HKEY_LOCAL_MACHINE, "SOFTWARE\\WOW6432Node\\Microsoft\\EdgeUpdate\\Clients\\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"),
        (HKEY_LOCAL_MACHINE, "SOFTWARE\\Microsoft\\EdgeUpdate\\Clients\\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"),
        (HKEY_CURRENT_USER, "Software\\Microsoft\\EdgeUpdate\\Clients\\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}"),
    ];
    for (root, k) in keys {
        let mut buf = [0u16; 64];
        let mut len = (buf.len() * 2) as u32;
        let r = unsafe { RegGetValueW(root, &HSTRING::from(k), w!("pv"), RRF_RT_REG_SZ, None, Some(buf.as_mut_ptr() as *mut _), Some(&mut len)) };
        if r.is_ok() {
            let v = String::from_utf16_lossy(&buf[..(len as usize / 2).saturating_sub(1)]);
            if !v.is_empty() && v != "0.0.0.0" { return true; }
        }
    }
    false
}

fn main() {
    let dir = PathBuf::from(std::env::var("LOCALAPPDATA").unwrap_or_default()).join("Programs").join("GlassDesk");
    let exe = dir.join("GlassDesk.exe");
    // закрываем запущенную старую версию, чтобы файл не был занят
    let _ = std::process::Command::new("taskkill").args(["/F", "/IM", "GlassDesk.exe"]).creation_flags(0x0800_0000).output();
    std::thread::sleep(std::time::Duration::from_millis(900));
    // старая версия на Electron занимала ~300 МБ — убираем её файлы (настройки лежат в другом месте)
    if dir.join("resources").exists() {
        let _ = std::fs::remove_dir_all(&dir);
        unsafe { let _ = RegDeleteKeyValueW(HKEY_CURRENT_USER, w!("Software\\Microsoft\\Windows\\CurrentVersion\\Run"), w!("com.glassdesk.app")); }
    }
    if let Err(e) = std::fs::create_dir_all(&dir) { return msg(&format!("Не удалось создать папку программы:\n{e}"), MB_ICONERROR); }
    let mut ok = false;
    for _ in 0..8 {
        #[cfg(target_env = "msvc")]
        let loader_ready = true;
        #[cfg(not(target_env = "msvc"))]
        let loader_ready = std::fs::write(dir.join("WebView2Loader.dll"), LOADER).is_ok();
        if loader_ready && std::fs::write(&exe, APP).is_ok() { ok = true; break; }
        std::thread::sleep(std::time::Duration::from_millis(500));
    }
    if !ok { return msg("Не удалось записать файлы GlassDesk. Закрой программу и попробуй снова.", MB_ICONERROR); }
    let _ = std::fs::write(dir.join("version.txt"), VERSION);
    unsafe { let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED); }
    let appdata = PathBuf::from(std::env::var("APPDATA").unwrap_or_default());
    lnk(&appdata.join("Microsoft\\Windows\\Start Menu\\Programs\\GlassDesk.lnk"), &exe, "GlassDesk — рабочий стол в стиле iOS");
    lnk(&PathBuf::from(std::env::var("USERPROFILE").unwrap_or_default()).join("Desktop\\GlassDesk.lnk"), &exe, "GlassDesk");
    if !webview2_installed() {
        msg("Для GlassDesk нужен компонент Microsoft WebView2 (он есть в Windows 11 и почти всегда в Windows 10).\n\nСейчас откроется страница загрузки — установи «Evergreen Bootstrapper», потом запусти GlassDesk с рабочего стола.", MB_ICONINFORMATION);
        unsafe { ShellExecuteW(None, w!("open"), w!("https://developer.microsoft.com/microsoft-edge/webview2/"), None, None, SW_SHOWNORMAL); }
        return;
    }
    let _ = std::process::Command::new(&exe).arg("--installed").current_dir(&dir).creation_flags(0x0000_0008).spawn();
}
