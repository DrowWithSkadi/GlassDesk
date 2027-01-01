//! Apply a complete picture on each connected monitor and preserve different
//! pre-existing backgrounds for the theme undo action.
use super::win;
use std::path::{Path, PathBuf};
use windows::core::{HSTRING, PCWSTR, PWSTR};
use windows::Win32::System::Com::*;
use windows::Win32::UI::Shell::{DesktopWallpaper, IDesktopWallpaper, DESKTOP_WALLPAPER_POSITION, DWPOS_FILL};
use windows::Win32::UI::WindowsAndMessaging::{GetSystemMetrics, SM_CMONITORS};

pub struct Background {
    files: Vec<(String,PathBuf)>,
    position: DESKTOP_WALLPAPER_POSITION,
}

impl Background {
    pub fn matches(&self, path: &Path) -> bool {
        !self.files.is_empty() && self.files.iter().all(|(_,p)| p == path ||
            p.to_string_lossy().eq_ignore_ascii_case(&path.to_string_lossy()))
    }
}

struct Apartment(bool);
impl Drop for Apartment {
    fn drop(&mut self) { if self.0 { unsafe { CoUninitialize(); } } }
}

// Tauri invokes commands on both initialized and fresh threads. Balance only
// our successful CoInitializeEx, leaving an existing MTA or STA unchanged.
fn with_shell<T>(f: impl FnOnce(&IDesktopWallpaper) -> Option<T>) -> Option<T> {
    unsafe {
        let _init = Apartment(CoInitializeEx(None, COINIT_APARTMENTTHREADED).is_ok());
        let shell: IDesktopWallpaper = CoCreateInstance(&DesktopWallpaper, None, CLSCTX_ALL).ok()?;
        f(&shell)
    }
}

unsafe fn take_string(p: PWSTR) -> Option<String> {
    if p.0.is_null() { return Some(String::new()); }
    let text = p.to_string().ok();
    CoTaskMemFree(Some(p.0.cast()));
    text
}

fn read(shell: &IDesktopWallpaper) -> Option<Background> {
    unsafe {
        let mut files = Vec::new();
        for n in 0..shell.GetMonitorDevicePathCount().ok()? {
            let id = take_string(shell.GetMonitorDevicePathAt(n).ok()?)?;
            let device = HSTRING::from(id.as_str());
            // The shell can retain IDs for detached monitors.
            let Ok(rect) = shell.GetMonitorRECT(&device) else { continue };
            if rect.right <= rect.left || rect.bottom <= rect.top { continue; }
            let path = take_string(shell.GetWallpaper(&device).ok()?)?;
            files.push((id,PathBuf::from(path)));
        }
        if files.is_empty() || files.len() < GetSystemMetrics(SM_CMONITORS) as usize { return None; }
        files.sort_by(|a,b| a.0.cmp(&b.0));
        Some(Background { files, position:shell.GetPosition().ok()? })
    }
}

fn restore_shell(shell: &IDesktopWallpaper, before: &Background) -> bool {
    unsafe {
        let mut ok = true;
        for (id,file) in &before.files {
            ok &= shell.SetWallpaper(&HSTRING::from(id.as_str()), &HSTRING::from(file.as_os_str())).is_ok();
        }
        shell.SetPosition(before.position).is_ok() && ok
    }
}

pub fn apply(path: &Path) -> Result<Background,String> {
    let result = with_shell(|shell| {
        let before = read(shell)?;
        // A null monitor ID explicitly requests all monitors, including when
        // the primary already uses this file and only the other screens differ.
        let image = HSTRING::from(path.as_os_str());
        let applied = unsafe {
            shell.SetWallpaper(PCWSTR::null(), &image).is_ok() &&
                shell.SetPosition(DWPOS_FILL).is_ok()
        };
        if applied {
            if let Some(after) = read(shell) {
                if after.matches(path) { return Some(Ok(before)); }
                // Retry a stale display individually before giving up.
                for (id,p) in after.files {
                    if p != path { unsafe { let _ = shell.SetWallpaper(&HSTRING::from(id.as_str()), &image); } }
                }
                if read(shell).is_some_and(|bg| bg.matches(path)) { return Some(Ok(before)); }
            }
        }
        if !restore_shell(shell,&before) {
            return Some(Err("Не удалось восстановить обои всех экранов. Проверь фон в настройках Windows.".to_owned()));
        }
        Some(Err("Не удалось установить обои на всех экранах. Прежние обои восстановлены.".to_owned()))
    });
    if let Some(result) = result { return result; }
    // SPI cannot safely represent different images on several monitors.
    if unsafe { GetSystemMetrics(SM_CMONITORS) } == 1 {
        if let Some(file) = win::wallpaper_path() {
            if win::legacy_wallpaper(path) {
                return Ok(Background { files:vec![(String::new(), file)], position:DWPOS_FILL });
            }
        }
    }
    Err("Windows не удалось сменить обои на всех экранах".to_owned())
}

pub fn undo(before: &Background, applied: &Path) -> Result<(),String> {
    let conflict = "Обои или набор мониторов изменились. Отмена недоступна.";
    if before.files[0].0.is_empty() {
        if unsafe { GetSystemMetrics(SM_CMONITORS) } != 1 || win::wallpaper_path().as_deref() != Some(applied) {
            return Err(conflict.into());
        }
        return if win::legacy_wallpaper(&before.files[0].1) { Ok(()) } else { Err("Windows не удалось вернуть фон".into()) };
    }
    with_shell(|shell| {
        let now = read(shell)?;
        if !now.matches(applied) || now.position != DWPOS_FILL ||
           !now.files.iter().map(|p| &p.0).eq(before.files.iter().map(|p| &p.0)) {
            return Some(Err(conflict.to_owned()));
        }
        if restore_shell(shell,before) { Some(Ok(())) }
        else {
            restore_shell(shell,&now);
            Some(Err("Не удалось восстановить прежние обои".to_owned()))
        }
    }).unwrap_or_else(||Err("Windows не удалось прочитать обои мониторов".to_owned()))
}
