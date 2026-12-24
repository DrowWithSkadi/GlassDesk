//! Подключение к Wi-Fi и Bluetooth с верхней панели
use serde_json::{json, Value};
use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use windows::core::{Interface, GUID, HSTRING, PCWSTR, PWSTR};
use windows::Devices::Bluetooth::{BluetoothCacheMode, BluetoothDevice, BluetoothLEDevice};
use windows::Devices::Enumeration::*;
use windows::Foundation::{IPropertyValue, IReference, TypedEventHandler};
use windows::Win32::Foundation::{ERROR_ACCESS_DENIED, HANDLE};
use windows::Win32::Media::Audio::*;
use windows::Win32::Media::KernelStreaming::{IKsControl, KSIDENTIFIER, KSIDENTIFIER_0, KSIDENTIFIER_0_0};
use windows::Win32::NetworkManagement::WiFi::*;
use windows::Win32::System::Com::*;

/* ---------------- Wi-Fi ---------------- */
struct Wlan { h: HANDLE, ifc: GUID }
impl Drop for Wlan { fn drop(&mut self) { unsafe { WlanCloseHandle(self.h, None); } } }
struct Net { ssid: Vec<u8>, name: String, profile: String, q: u32, sec: bool, on: bool, known: bool, auth: i32, cipher: i32 }

fn wstr(b: &[u16]) -> String { let n = b.iter().position(|c| *c == 0).unwrap_or(b.len()); String::from_utf16_lossy(&b[..n]) }
impl Wlan {
    fn open() -> Option<Wlan> {
        unsafe {
            let (mut v, mut h) = (0u32, HANDLE::default());
            if WlanOpenHandle(2, None, &mut v, &mut h) != 0 { return None; }
            let mut w = Wlan { h, ifc: GUID::zeroed() };
            let mut l: *mut WLAN_INTERFACE_INFO_LIST = std::ptr::null_mut();
            if WlanEnumInterfaces(h, None, &mut l) != 0 || l.is_null() { return None; }
            let n = (*l).dwNumberOfItems;
            if n > 0 { w.ifc = (*l).InterfaceInfo[0].InterfaceGuid; }
            WlanFreeMemory(l as _);
            if n == 0 { None } else { Some(w) }
        }
    }
    /// Err(true) — Windows не даёт список, пока выключена геолокация
    fn list(&self) -> Result<Vec<Net>, bool> {
        unsafe {
            let mut l: *mut WLAN_AVAILABLE_NETWORK_LIST = std::ptr::null_mut();
            let r = WlanGetAvailableNetworkList(self.h, &self.ifc, 0, None, &mut l);
            if r != 0 || l.is_null() { return Err(r == ERROR_ACCESS_DENIED.0); }
            let items = std::slice::from_raw_parts((*l).Network.as_ptr(), (*l).dwNumberOfItems as usize);
            let mut out: Vec<Net> = vec![];
            for i in items {
                let ssid = i.dot11Ssid.ucSSID[..(i.dot11Ssid.uSSIDLength as usize).min(32)].to_vec();
                if ssid.is_empty() { continue; }
                let n = Net { name: String::from_utf8_lossy(&ssid).into(), ssid, profile: wstr(&i.strProfileName), q: i.wlanSignalQuality, sec: i.bSecurityEnabled.as_bool(),
                    on: i.dwFlags & 1 != 0, known: i.dwFlags & 2 != 0, auth: i.dot11DefaultAuthAlgorithm.0, cipher: i.dot11DefaultCipherAlgorithm.0 };
                // одна и та же сеть бывает в списке дважды: с сохранённым паролем и без
                match out.iter_mut().find(|x| x.ssid == n.ssid) { Some(x) => { if (n.on, n.known, n.q) > (x.on, x.known, x.q) { *x = n; } } None => out.push(n) }
            }
            WlanFreeMemory(l as _);
            out.sort_by_key(|n| (!n.on, !n.known, 100 - n.q.min(100)));
            Ok(out)
        }
    }
    fn state(&self) -> Option<(bool, Vec<u8>)> {
        unsafe {
            let (mut sz, mut p) = (0u32, std::ptr::null_mut());
            if WlanQueryInterface(self.h, &self.ifc, wlan_intf_opcode_current_connection, None, &mut sz, &mut p, None) != 0 || p.is_null() { return None; }
            let c = &*(p as *const WLAN_CONNECTION_ATTRIBUTES);
            let s = &c.wlanAssociationAttributes.dot11Ssid;
            let r = (c.isState == wlan_interface_state_connected, s.ucSSID[..(s.uSSIDLength as usize).min(32)].to_vec());
            WlanFreeMemory(p);
            Some(r)
        }
    }
}
/// Чем защищена сеть: psk — обычный пароль, open — без пароля, other — рабочая/учебная с логином
fn kind(n: &Net) -> &'static str { match n.auth { 4 | 7 | 9 => "psk", 1 | 10 if !n.sec || n.auth == 10 => "open", _ => "other" } }

pub fn wifi_list(scan: bool) -> Value {
    let Some(w) = Wlan::open() else { return json!({ "err": "none" }) };
    if scan { unsafe { WlanScan(w.h, &w.ifc, None, None, None); } std::thread::sleep(Duration::from_millis(2800)); }
    match w.list() {
        Ok(l) => json!({ "list": l.iter().map(|n| json!({ "ssid": n.name, "bars": (n.q + 12) / 25, "on": n.on, "known": n.known, "kind": kind(n) })).collect::<Vec<_>>() }),
        Err(loc) => json!({ "err": if loc { "location" } else { "fail" } }),
    }
}
fn xml(s: &str) -> String { s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;").replace('\'', "&apos;") }
fn profile_xml(n: &Net, pass: &str) -> String {
    let hex: String = n.ssid.iter().map(|b| format!("{b:02X}")).collect();
    let (auth, enc) = match n.auth { 4 => ("WPAPSK", if n.cipher == 2 { "TKIP" } else { "AES" }), 9 => ("WPA3SAE", "AES"), 7 => ("WPA2PSK", if n.cipher == 2 { "TKIP" } else { "AES" }), 10 => ("OWE", "AES"), _ => ("open", "none") };
    // ровно 64 шестнадцатеричных знака — это готовый ключ, а не пароль
    let raw = pass.len() == 64 && pass.bytes().all(|b| b.is_ascii_hexdigit());
    let key = if kind(n) == "psk" { format!("<sharedKey><keyType>{}</keyType><protected>false</protected><keyMaterial>{}</keyMaterial></sharedKey>", if raw { "networkKey" } else { "passPhrase" }, xml(pass)) } else { String::new() };
    format!("<?xml version=\"1.0\"?><WLANProfile xmlns=\"http://www.microsoft.com/networking/WLAN/profile/v1\"><name>{name}</name><SSIDConfig><SSID><hex>{hex}</hex><name>{name}</name></SSID></SSIDConfig><connectionType>ESS</connectionType><connectionMode>auto</connectionMode><MSM><security><authEncryption><authentication>{auth}</authentication><encryption>{enc}</encryption><useOneX>false</useOneX></authEncryption>{key}</security></MSM></WLANProfile>", name = xml(&n.name))
}
/// Подключиться. pass пустой — сеть уже знакома или без пароля
pub fn wifi_connect(ssid: &str, pass: &str) -> Value {
    let Some(w) = Wlan::open() else { return json!({ "err": "Wi-Fi не найден" }) };
    let l = match w.list() { Ok(l) => l, Err(_) => return json!({ "err": "Windows не дала список сетей" }) };
    let Some(n) = l.iter().find(|n| n.name == ssid) else { return json!({ "err": "Сеть пропала, обнови список" }) };
    let fresh = !n.known || !pass.is_empty();
    let name = if n.known { n.profile.clone() } else { n.name.clone() };
    unsafe {
        if fresh {
            if kind(n) == "psk" && !(8..=64).contains(&pass.len()) { return json!({ "err": "В пароле должно быть от 8 знаков", "pass": true }); }
            let mut why = 0u32;
            let x = HSTRING::from(profile_xml(n, pass));
            if WlanSetProfile(w.h, &w.ifc, 0, &x, PCWSTR::null(), true, None, &mut why) != 0 { return json!({ "err": "Windows не приняла пароль", "pass": true }); }
        }
        let pn = HSTRING::from(if fresh { n.name.as_str() } else { name.as_str() });
        let p = WLAN_CONNECTION_PARAMETERS { wlanConnectionMode: wlan_connection_mode_profile, strProfile: PCWSTR(pn.as_ptr()), pDot11Ssid: std::ptr::null_mut(), pDesiredBssidList: std::ptr::null_mut(), dot11BssType: dot11_BSS_type_infrastructure, dwFlags: 0 };
        if WlanConnect(w.h, &w.ifc, &p, None) != 0 { return json!({ "err": "Не получилось начать подключение" }); }
        let t = Instant::now();
        while t.elapsed() < Duration::from_secs(15) {
            std::thread::sleep(Duration::from_millis(400));
            if t.elapsed() > Duration::from_millis(900) { if let Some((true, s)) = w.state() { if s == n.ssid { return json!({ "ok": true }); } } }
        }
        // не вышло — неправильный пароль не запоминаем
        if fresh && kind(n) == "psk" { WlanDeleteProfile(w.h, &w.ifc, &pn, None); return json!({ "err": "Не подключилось. Проверь пароль", "pass": true }); }
        json!({ "err": "Не подключилось. Возможно, сменился пароль", "pass": kind(n) == "psk" })
    }
}
pub fn wifi_disconnect() { if let Some(w) = Wlan::open() { unsafe { WlanDisconnect(w.h, &w.ifc, None); } } }

/* ---------------- Bluetooth ---------------- */
const CLASSIC: &str = "{e0cbf06c-cd8b-4647-bb8a-263b43f0f974}";
const LE: &str = "{bb7bb05e-5972-42b5-94fc-76eaa7084d49}";
const P_CONN: &str = "System.Devices.Aep.IsConnected";
const P_CONT: &str = "System.Devices.Aep.ContainerId";

fn aqs(proto: &str, paired: bool) -> HSTRING { HSTRING::from(format!("System.Devices.Aep.ProtocolId:=\"{proto}\" AND System.Devices.Aep.IsPaired:=System.StructuredQueryType.Boolean#{}", if paired { "True" } else { "False" })) }
fn props() -> windows_collections::IIterable<HSTRING> { windows_collections::IIterable::from(vec![HSTRING::from(P_CONN), HSTRING::from(P_CONT)]) }
struct Dev { id: String, name: String, conn: bool, cont: Option<GUID>, le: bool }
fn dev(i: &DeviceInformation, le: bool) -> Option<Dev> {
    let p = i.Properties().ok()?;
    let conn = p.Lookup(&HSTRING::from(P_CONN)).ok().and_then(|v| v.cast::<IReference<bool>>().ok()).and_then(|v| v.Value().ok()).unwrap_or(false);
    let cont = p.Lookup(&HSTRING::from(P_CONT)).ok().and_then(|v| v.cast::<IPropertyValue>().ok()).and_then(|v| v.GetGuid().ok());
    Some(Dev { id: i.Id().ok()?.to_string(), name: i.Name().ok()?.to_string(), conn, cont, le })
}
fn addr(id: &str) -> &str { id.rsplit('-').next().unwrap_or(id) }
fn paired() -> Vec<Dev> {
    let mut out: Vec<Dev> = vec![];
    for (proto, le) in [(CLASSIC, false), (LE, true)] {
        let Ok(l) = DeviceInformation::FindAllAsyncWithKindAqsFilterAndAdditionalProperties(&aqs(proto, true), &props(), DeviceInformationKind::AssociationEndpoint).and_then(|o| o.get()) else { continue };
        for i in 0..l.Size().unwrap_or(0) {
            let Some(d) = l.GetAt(i).ok().and_then(|x| dev(&x, le)) else { continue };
            match out.iter_mut().find(|x| addr(&x.id) == addr(&d.id)) { Some(x) => { x.conn |= d.conn; if x.cont.is_none() { x.cont = d.cont; } } None => out.push(d) }
        }
    }
    out.sort_by(|a, b| (!a.conn, a.name.to_lowercase()).cmp(&(!b.conn, b.name.to_lowercase())));
    out
}
pub fn bt_list() -> Value {
    let audio = bt_audio();
    json!(paired().iter().map(|d| json!({ "id": d.id, "name": d.name, "on": d.conn, "audio": d.cont.map(|c| audio.contains_key(&c.to_u128())).unwrap_or(false) })).collect::<Vec<_>>())
}

/// Наушники и колонки: у каждой есть «ручка», через которую Windows умеет подключать и отключать
fn bt_audio() -> HashMap<u128, Vec<IKsControl>> {
    let mut out: HashMap<u128, Vec<IKsControl>> = HashMap::new();
    let key = windows::Win32::Foundation::PROPERTYKEY { fmtid: GUID::from_u128(0x8c7ed206_3f8a_4827_b3ab_ae9e1faefc6c), pid: 2 };
    let _ = (|| -> windows::core::Result<()> { unsafe {
        let en: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
        let l = en.EnumAudioEndpoints(eAll, DEVICE_STATE(0xF))?;
        for i in 0..l.GetCount()? {
            let _ = (|| -> windows::core::Result<()> {
                let d = l.Item(i)?;
                let v = d.OpenPropertyStore(STGM_READ)?.GetValue(&key)?;
                let raw = &v.Anonymous.Anonymous;
                if raw.vt.0 != 72 || raw.Anonymous.puuid.is_null() { return Ok(()); } // VT_CLSID
                let cont = (*raw.Anonymous.puuid).to_u128();
                let topo: IDeviceTopology = d.Activate(CLSCTX_ALL, None)?;
                let id: PWSTR = topo.GetConnector(0)?.GetDeviceIdConnectedTo()?;
                let s = id.to_string().unwrap_or_default();
                if s.to_lowercase().contains("bth") {
                    let ks: IKsControl = en.GetDevice(PCWSTR(id.0))?.Activate(CLSCTX_ALL, None)?;
                    out.entry(cont).or_default().push(ks);
                }
                CoTaskMemFree(Some(id.0 as _));
                Ok(())
            })();
        }
        Ok(())
    } })();
    out
}
fn ks_shot(k: &IKsControl, id: u32) -> bool {
    let p = KSIDENTIFIER { Anonymous: KSIDENTIFIER_0 { Anonymous: KSIDENTIFIER_0_0 { Set: GUID::from_u128(0x7fa06c40_b8f6_4c7e_8556_e8c33a12e54d), Id: id, Flags: 1 } } };
    let mut n = 0u32;
    unsafe { k.KsProperty(&p, std::mem::size_of::<KSIDENTIFIER>() as u32, std::ptr::null_mut(), 0, &mut n).is_ok() }
}
fn wait_conn(id: &str, want: bool, secs: u64) -> bool {
    let t = Instant::now();
    while t.elapsed() < Duration::from_secs(secs) {
        std::thread::sleep(Duration::from_millis(500));
        if paired().iter().any(|d| d.id == id && d.conn == want) { return true; }
    }
    false
}
pub fn bt_connect(id: &str, on: bool) -> Value {
    let Some(d) = paired().into_iter().find(|d| d.id == id) else { return json!({ "err": "Устройство не найдено" }) };
    if d.conn == on { return json!({ "ok": true }); }
    let ks = d.cont.and_then(|c| bt_audio().remove(&c.to_u128())).unwrap_or_default();
    if !ks.is_empty() {
        for k in &ks { ks_shot(k, if on { 0 } else { 1 }); }
    } else if !on {
        return json!({ "err": "Это устройство отключается, если его выключить" });
    } else if d.le {
        if let Ok(x) = BluetoothLEDevice::FromIdAsync(&HSTRING::from(id)).and_then(|o| o.get()) { let _ = x.GetGattServicesWithCacheModeAsync(BluetoothCacheMode::Uncached).and_then(|o| o.get()); }
    } else if let Ok(x) = BluetoothDevice::FromIdAsync(&HSTRING::from(id)).and_then(|o| o.get()) {
        let _ = x.GetRfcommServicesWithCacheModeAsync(BluetoothCacheMode::Uncached).and_then(|o| o.get());
    }
    if wait_conn(id, on, 9) { json!({ "ok": true }) }
    else if on { json!({ "err": "Не отвечает. Включи устройство и поднеси ближе" }) }
    else { json!({ "err": "Не получилось отключить" }) }
}

/// Поиск новых устройств: найденные сразу отдаём в found. Идёт, пока stop() не вернёт true
pub fn bt_scan(found: impl Fn(Vec<Value>), stop: impl Fn() -> bool) {
    let list: Arc<Mutex<Vec<(String, String)>>> = Default::default();
    let mut ws = vec![];
    for proto in [CLASSIC, LE] {
        let Ok(w) = DeviceInformation::CreateWatcherWithKindAqsFilterAndAdditionalProperties(&aqs(proto, false), &props(), DeviceInformationKind::AssociationEndpoint) else { continue };
        let l = list.clone();
        let _ = w.Added(&TypedEventHandler::new(move |_, i: windows::core::Ref<DeviceInformation>| {
            if let Some(i) = i.as_ref() { if let (Ok(id), Ok(n)) = (i.Id(), i.Name()) { let (id, n) = (id.to_string(), n.to_string()); let mut l = l.lock().unwrap(); if !n.trim().is_empty() && !l.iter().any(|x| addr(&x.0) == addr(&id)) { l.push((id, n)); } } }
            Ok(())
        }));
        let l = list.clone();
        let _ = w.Removed(&TypedEventHandler::new(move |_, i: windows::core::Ref<DeviceInformationUpdate>| { if let Some(id) = i.as_ref().and_then(|i| i.Id().ok()) { let id = id.to_string(); l.lock().unwrap().retain(|x| x.0 != id); } Ok(()) }));
        // «Обновлено» нужно слушать обязательно, иначе Windows не присылает конец перечисления
        let _ = w.Updated(&TypedEventHandler::new(|_, _: windows::core::Ref<DeviceInformationUpdate>| Ok(())));
        if w.Start().is_ok() { ws.push(w); }
    }
    let (t, mut last) = (Instant::now(), usize::MAX);
    while t.elapsed() < Duration::from_secs(40) && !stop() {
        std::thread::sleep(Duration::from_millis(400));
        let l = list.lock().unwrap().clone();
        if l.len() != last { last = l.len(); found(l.iter().map(|(id, n)| json!({ "id": id, "name": n })).collect()); }
    }
    for w in ws { let _ = w.Stop(); }
}
/// Сопряжение. ask показывает код и ждёт ответа человека, совпал ли он на устройстве
pub fn bt_pair(id: &str, ask: impl Fn(String, bool) -> bool + Send + 'static) -> Value {
    let r = (|| -> windows::core::Result<DevicePairingResultStatus> {
        let i = DeviceInformation::CreateFromIdAsync(&HSTRING::from(id))?.get()?;
        let c = i.Pairing()?.Custom()?;
        let tok = c.PairingRequested(&TypedEventHandler::new(move |_, a: windows::core::Ref<DevicePairingRequestedEventArgs>| {
            let Some(a) = a.as_ref() else { return Ok(()) };
            let k = a.PairingKind()?;
            let pin = a.Pin().map(|p| p.to_string()).unwrap_or_default();
            if k == DevicePairingKinds::ConfirmPinMatch { if ask(pin, true) { a.Accept()?; } }
            else { if k == DevicePairingKinds::DisplayPin { ask(pin, false); } a.Accept()?; }
            Ok(())
        }))?;
        let r = c.PairAsync(DevicePairingKinds::ConfirmOnly | DevicePairingKinds::DisplayPin | DevicePairingKinds::ConfirmPinMatch)?.get()?.Status()?;
        let _ = c.RemovePairingRequested(tok);
        Ok(r)
    })();
    match r {
        Ok(DevicePairingResultStatus::Paired) | Ok(DevicePairingResultStatus::AlreadyPaired) => { if !wait_conn(id, true, 3) { bt_connect(id, true); } json!({ "ok": true }) }
        Ok(DevicePairingResultStatus::RejectedByHandler) | Ok(DevicePairingResultStatus::PairingCanceled) => json!({ "err": "Отменено" }),
        Ok(DevicePairingResultStatus::AuthenticationTimeout) | Ok(DevicePairingResultStatus::ConnectionRejected) | Ok(DevicePairingResultStatus::AuthenticationFailure) => json!({ "err": "Устройство не подтвердило подключение" }),
        _ => json!({ "err": "Не получилось. Включи на устройстве режим подключения" }),
    }
}
