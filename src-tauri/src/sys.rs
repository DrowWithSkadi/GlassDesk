// Состояние ноутбука для верхней полоски: заряд, громкость, яркость, Bluetooth, Wi-Fi, язык
use serde_json::{json, Value};
use windows::core::{Interface, GUID, BSTR, HSTRING, PCWSTR};
use windows::Devices::Radios::{Radio, RadioKind, RadioState};
use windows::Networking::Connectivity::NetworkInformation;
use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
use windows::Win32::Media::Audio::{eMultimedia, eRender, IMMDeviceEnumerator, MMDeviceEnumerator};
use windows::Win32::System::Com::*;
use windows::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};
use windows::Win32::System::Rpc::{RPC_C_AUTHN_WINNT, RPC_C_AUTHZ_NONE};
use windows::Win32::System::Variant::VARIANT;
use windows::Win32::System::Wmi::*;
use windows::Win32::UI::Input::KeyboardAndMouse::*;
use windows::Win32::UI::WindowsAndMessaging::*;

pub fn battery() -> Value {
    let mut p = SYSTEM_POWER_STATUS::default();
    if unsafe { GetSystemPowerStatus(&mut p) }.is_err() || p.BatteryFlag & 128 != 0 || p.BatteryLifePercent > 100 { return Value::Null; }
    let left = if p.BatteryLifeTime == u32::MAX { Value::Null } else { json!(p.BatteryLifeTime / 60) };
    json!({ "pct": p.BatteryLifePercent, "ac": p.ACLineStatus == 1, "left": left })
}

fn endpoint() -> windows::core::Result<IAudioEndpointVolume> {
    unsafe {
        let e: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
        e.GetDefaultAudioEndpoint(eRender, eMultimedia)?.Activate(CLSCTX_ALL, None)
    }
}
pub fn volume() -> Value {
    (|| -> windows::core::Result<Value> { unsafe { let v = endpoint()?; Ok(json!({ "v": (v.GetMasterVolumeLevelScalar()? * 100.0).round() as i32, "mute": v.GetMute()?.as_bool() })) } })().unwrap_or(Value::Null)
}
pub fn set_volume(pct: f32) {
    let _ = (|| -> windows::core::Result<()> { unsafe { let v = endpoint()?; v.SetMasterVolumeLevelScalar((pct / 100.0).clamp(0.0, 1.0), std::ptr::null())?; if pct > 0.0 { v.SetMute(false, std::ptr::null())?; } Ok(()) } })();
}
pub fn toggle_mute() {
    let _ = (|| -> windows::core::Result<()> { unsafe { let v = endpoint()?; let m = v.GetMute()?.as_bool(); v.SetMute(!m, std::ptr::null()) } })();
}

/// Яркость встроенного экрана (WMI). У внешних мониторов её нет — тогда None
pub struct Bright { svc: Option<IWbemServices>, dead: bool }
impl Bright {
    pub fn new() -> Self { Bright { svc: None, dead: false } }
    fn svc(&mut self) -> Option<IWbemServices> {
        if self.svc.is_none() && !self.dead {
            self.svc = (|| -> windows::core::Result<IWbemServices> { unsafe {
                let loc: IWbemLocator = CoCreateInstance(&WbemLocator, None, CLSCTX_INPROC_SERVER)?;
                let e = BSTR::new();
                let s = loc.ConnectServer(&BSTR::from("root\\WMI"), &e, &e, &e, 0, &e, None)?;
                CoSetProxyBlanket(&s, RPC_C_AUTHN_WINNT, RPC_C_AUTHZ_NONE, PCWSTR::null(), RPC_C_AUTHN_LEVEL_CALL, RPC_C_IMP_LEVEL_IMPERSONATE, None, EOAC_NONE)?;
                Ok(s)
            } })().ok();
            if self.svc.is_none() { self.dead = true; }
        }
        self.svc.clone()
    }
    fn first(svc: &IWbemServices, class: &str) -> windows::core::Result<IWbemClassObject> {
        unsafe {
            let en = svc.ExecQuery(&BSTR::from("WQL"), &BSTR::from(format!("SELECT * FROM {class} WHERE Active=TRUE")), WBEM_FLAG_FORWARD_ONLY | WBEM_FLAG_RETURN_IMMEDIATELY, None)?;
            let mut row = [None]; let mut n = 0;
            en.Next(3000, &mut row, &mut n).ok()?;
            row[0].take().ok_or_else(|| windows::core::Error::from_hresult(windows::core::HRESULT(-1)))
        }
    }
    fn prop(o: &IWbemClassObject, name: &str) -> windows::core::Result<VARIANT> {
        let mut v = VARIANT::default();
        unsafe { o.Get(&HSTRING::from(name), 0, &mut v, None, None)?; }
        Ok(v)
    }
    pub fn get(&mut self) -> Option<i32> {
        let s = self.svc()?;
        let o = match Self::first(&s, "WmiMonitorBrightness") { Ok(o) => o, Err(_) => { self.dead = true; self.svc = None; return None; } };
        let v = Self::prop(&o, "CurrentBrightness").ok()?;
        i32::try_from(&v).ok().or_else(|| unsafe { Some(v.Anonymous.Anonymous.Anonymous.bVal as i32) })
    }
    pub fn set(&mut self, pct: i32) {
        let Some(s) = self.svc() else { return };
        let _ = (|| -> windows::core::Result<()> { unsafe {
            let o = Self::first(&s, "WmiMonitorBrightnessMethods")?;
            let path = BSTR::try_from(&Self::prop(&o, "__PATH")?)?;
            let mut class = None;
            s.GetObject(&BSTR::from("WmiMonitorBrightnessMethods"), WBEM_GENERIC_FLAG_TYPE(0), None, Some(&mut class), None)?;
            let mut sig = None;
            let mut none = None;
            class.unwrap().GetMethod(&HSTRING::from("WmiSetBrightness"), 0, &mut sig, &mut none)?;
            let args = sig.unwrap().SpawnInstance(0)?;
            args.Put(&HSTRING::from("Timeout"), 0, &VARIANT::from(0i32), 0)?;
            args.Put(&HSTRING::from("Brightness"), 0, &VARIANT::from(pct.clamp(1, 100) as u8), 0)?;
            s.ExecMethod(&path, &BSTR::from("WmiSetBrightness"), WBEM_GENERIC_FLAG_TYPE(0), None, &args, None, None)
        } })();
    }
}

fn radio(kind: RadioKind) -> Option<Radio> {
    let l = Radio::GetRadiosAsync().ok()?.get().ok()?;
    for i in 0..l.Size().ok()? { if let Ok(r) = l.GetAt(i) { if r.Kind().ok() == Some(kind) { return Some(r); } } }
    None
}
pub fn radio_state(bt: bool) -> Value {
    match radio(if bt { RadioKind::Bluetooth } else { RadioKind::WiFi }).and_then(|r| r.State().ok()) { Some(s) => json!(s == RadioState::On), None => Value::Null }
}
pub fn set_radio(bt: bool, on: bool) {
    let _ = Radio::RequestAccessAsync().and_then(|o| o.get());
    if let Some(r) = radio(if bt { RadioKind::Bluetooth } else { RadioKind::WiFi }) { let _ = r.SetStateAsync(if on { RadioState::On } else { RadioState::Off }).and_then(|o| o.get()); }
}
/// Wi-Fi, к которому подключены (даже если интернет идёт через VPN или кабель), и подключён ли кабель
pub fn network() -> Value {
    let (mut wifi, mut lan) = (Value::Null, false);
    if let Ok(l) = NetworkInformation::GetConnectionProfiles() {
        for i in 0..l.Size().unwrap_or(0) {
            let Ok(p) = l.GetAt(i) else { continue };
            if p.GetNetworkConnectivityLevel().map(|v| v.0 == 0).unwrap_or(true) { continue; }
            if p.IsWlanConnectionProfile().unwrap_or(false) {
                let bars = p.GetSignalBars().and_then(|b| b.Value()).map(|b| json!(b)).unwrap_or(Value::Null);
                wifi = json!({ "name": p.ProfileName().map(|n| n.to_string()).unwrap_or_default(), "bars": bars });
            } else if p.NetworkAdapter().and_then(|a| a.IanaInterfaceType()).map(|t| t == 6).unwrap_or(false) { lan = true; }
        }
    }
    json!({ "wifi": wifi, "lan": lan })
}

fn layout(h: isize) -> usize { unsafe { GetKeyboardLayout(GetWindowThreadProcessId(crate::win::hwnd_from(h), None)).0 as usize } }
pub fn lang(h: isize) -> String {
    match layout(h) & 0x3ff { 0x19 => "РУС", 0x09 => "ENG", 0x25 => "EST", 0x22 => "УКР", 0x07 => "DEU", 0x0b => "FIN", 0x26 => "LAV", 0x27 => "LIT", 0x15 => "POL", 0 => "", _ => "ЯЗ" }.into()
}
/// Следующий язык: возвращаем фокус программе и нажимаем Win+Пробел; если не помогло — просим саму программу
pub fn next_lang(target: isize) {
    let old = layout(target);
    let sleep = |ms| std::thread::sleep(std::time::Duration::from_millis(ms));
    if target != 0 { crate::win::activate(target); sleep(60); }
    win_key(Some(0x20));
    sleep(260);
    if target == 0 || layout(target) != old { return; }
    unsafe {
        let n = GetKeyboardLayoutList(None).max(0) as usize;
        let mut l = vec![HKL::default(); n];
        GetKeyboardLayoutList(Some(&mut l));
        if n < 2 { return; }
        let k = l.iter().position(|x| x.0 as usize == old).map(|i| (i + 1) % n).unwrap_or(0);
        let _ = PostMessageW(Some(crate::win::hwnd_from(target)), WM_INPUTLANGCHANGEREQUEST, windows::Win32::Foundation::WPARAM(0), windows::Win32::Foundation::LPARAM(l[k].0 as isize));
    }
    sleep(120);
}
pub fn mouse_down() -> bool { unsafe { GetAsyncKeyState(0x01) < 0 } }

/// Сочетание с клавишей Win: пуск, уведомления
pub fn win_key(k: Option<u16>) {
    let key = |vk: u16, up: bool| INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: VIRTUAL_KEY(vk), dwFlags: if up { KEYEVENTF_KEYUP } else { KEYBD_EVENT_FLAGS(0) }, ..Default::default() } } };
    let mut v = vec![key(0x5B, false)];
    if let Some(k) = k { v.push(key(k, false)); v.push(key(k, true)); }
    v.push(key(0x5B, true));
    unsafe { SendInput(&v, std::mem::size_of::<INPUT>() as i32); }
}
#[allow(dead_code)] fn _keep(x: &impl Interface) -> bool { x.as_raw().is_null() }

/* ---------------- Питание ---------------- */
fn shutdown_right() {
    use windows::Win32::Foundation::{CloseHandle, HANDLE};
    use windows::Win32::Security::*;
    use windows::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};
    unsafe {
        let mut t = HANDLE::default();
        if OpenProcessToken(GetCurrentProcess(), TOKEN_ADJUST_PRIVILEGES | TOKEN_QUERY, &mut t).is_err() { return; }
        let mut p = TOKEN_PRIVILEGES { PrivilegeCount: 1, ..Default::default() };
        p.Privileges[0].Attributes = SE_PRIVILEGE_ENABLED;
        if LookupPrivilegeValueW(None, SE_SHUTDOWN_NAME, &mut p.Privileges[0].Luid).is_ok() { let _ = AdjustTokenPrivileges(t, false, Some(&p), 0, None, None); }
        let _ = CloseHandle(t);
    }
}
/// Выключить или перезагрузить — как из меню «Пуск»: программы успеют спросить про несохранённое
pub fn power_off(restart: bool) {
    let exe = format!("{}\\System32\\shutdown.exe", std::env::var("SystemRoot").unwrap_or("C:\\Windows".into()));
    crate::win::spawn_detached(&exe, &[if restart { "/r" } else { "/s" }.into(), "/t".into(), "0".into()]);
}
/// Сон. Старые ноутбуки засыпают по команде, а новые (Modern Standby) — когда гаснет экран. Возвращает false, если сна нет
pub fn sleep(any_window: isize) -> bool {
    use windows::Win32::System::Power::*;
    use windows::Win32::Foundation::{LPARAM, WPARAM};
    shutdown_right();
    let mut c = SYSTEM_POWER_CAPABILITIES::default();
    unsafe {
        let known = GetPwrCapabilities(&mut c);
        if known && c.AoAc && any_window != 0 { return PostMessageW(Some(crate::win::hwnd_from(any_window)), WM_SYSCOMMAND, WPARAM(SC_MONITORPOWER as usize), LPARAM(2)).is_ok(); }
        if !known || c.SystemS3 || c.SystemS1 || c.SystemS2 { return SetSuspendState(false, false, false); }
        if c.SystemS4 && c.HiberFilePresent { return SetSuspendState(true, false, false); }
        false
    }
}

/* ---------------- Энергосбережение (листочек) ----------------
   Готовой команды «включить» у Windows нет, но есть порог заряда, ниже которого оно включается само.
   Включить = поставить порог 100%, выключить = вернуть тот, что был. Прежние пороги храним в файле. */
const ES_GROUP: GUID = GUID::from_u128(0xde830923_a562_41af_a086_e3a2c6bad2da);
const ES_LEVEL: GUID = GUID::from_u128(0xe69653ca_cf7f_4f05_aa73_cb833fa90ad4);
fn es_levels(set: Option<(u32, u32)>) -> Option<(u32, u32)> {
    use windows::Win32::Foundation::{LocalFree, HLOCAL};
    use windows::Win32::System::Power::*;
    unsafe {
        let mut p: *mut GUID = std::ptr::null_mut();
        if PowerGetActiveScheme(None, &mut p).0 != 0 || p.is_null() { return None; }
        let sch = *p;
        let _ = LocalFree(Some(HLOCAL(p as _)));
        if let Some((dc, ac)) = set {
            if PowerWriteDCValueIndex(None, &sch, Some(&ES_GROUP), Some(&ES_LEVEL), dc) != 0 { return None; }
            let _ = PowerWriteACValueIndex(None, &sch, Some(&ES_GROUP), Some(&ES_LEVEL), ac);
            if PowerSetActiveScheme(None, Some(&sch)).0 != 0 { return None; }
            return Some((dc, ac));
        }
        let (mut dc, mut ac) = (0u32, 0u32);
        if PowerReadDCValueIndex(None, Some(&sch), Some(&ES_GROUP), Some(&ES_LEVEL), &mut dc) != 0 { return None; }
        let _ = PowerReadACValueIndex(None, Some(&sch), Some(&ES_GROUP), Some(&ES_LEVEL), &mut ac);
        Some((dc, ac))
    }
}
fn es_now() -> (bool, bool, u32) { let mut p = SYSTEM_POWER_STATUS::default(); unsafe { let _ = GetSystemPowerStatus(&mut p); } (p.SystemStatusFlag == 1, p.ACLineStatus == 1, p.BatteryLifePercent as u32) }
fn es_prev(f: &std::path::Path) -> Option<(u32, u32)> { let t = std::fs::read_to_string(f).ok()?; let mut i = t.split_whitespace().filter_map(|x| x.parse().ok()); Some((i.next()?, i.next()?)) }
/// on — работает, wait — включится, когда вынут зарядку, off — выключено
pub fn saver_state(f: &std::path::Path) -> &'static str {
    let (on, ac, _) = es_now();
    if on { return "on"; }
    let lv = es_levels(None);
    // выключали при почти пустой батарее (порог 0) — на зарядке возвращаем обычный порог
    if ac && matches!(lv, Some((0, _))) { if let Some(p) = es_prev(f) { if es_levels(Some(p)).is_some() { let _ = std::fs::remove_file(f); } } }
    if ac && f.exists() && matches!(lv, Some((100, _))) { "wait" } else { "off" }
}
/// Переключить и дождаться, что Windows и правда переключилась
pub fn set_saver(f: &std::path::Path, on: bool) -> Result<(), &'static str> {
    const NO: &str = "Windows не дала переключить";
    let (_, ac, pct) = es_now();
    if on {
        let cur = es_levels(None).ok_or(NO)?;
        if !f.exists() { std::fs::write(f, format!("{} {}", cur.0, cur.1)).map_err(|_| NO)?; }
        if es_levels(Some((100, 100))).is_none() { let _ = std::fs::remove_file(f); return Err(NO); }
    } else {
        let p = es_prev(f).or_else(|| es_levels(None)).unwrap_or((20, 20));
        let low = !ac && pct <= p.0;
        if low && !f.exists() { let _ = std::fs::write(f, format!("{} {}", p.0, p.1)); }
        es_levels(Some(if low { (0, 0) } else { p })).ok_or(NO)?;
        if !low { let _ = std::fs::remove_file(f); }
    }
    for _ in 0..12 { std::thread::sleep(std::time::Duration::from_millis(250)); if es_now().0 == on { return Ok(()); } }
    if on && ac { Ok(()) } else { Err(NO) } // от сети включится, как только вынут зарядку
}
