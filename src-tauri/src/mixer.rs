use serde_json::{json, Value};
use windows::core::{Interface, GUID, IUnknown, PWSTR, Result};
use windows::Win32::Foundation::PROPERTYKEY;
use windows::Win32::Media::Audio::{*, Endpoints::IAudioEndpointVolume};
use windows::Win32::System::Com::{*, StructuredStorage::{PropVariantClear, PropVariantToStringAlloc}};

unsafe fn take_string(p: PWSTR) -> String {
    let text = p.to_string().unwrap_or_default();
    CoTaskMemFree(Some(p.0.cast()));
    text
}

unsafe fn friendly(d: &IMMDevice) -> Result<String> {
    let key = PROPERTYKEY { fmtid: GUID::from_u128(0xa45c254e_df1c_4efd_8020_67d146a850e0), pid: 14 };
    let mut value = d.OpenPropertyStore(STGM_READ)?.GetValue(&key)?;
    let name = PropVariantToStringAlloc(&value);
    let _ = PropVariantClear(&mut value);
    Ok(take_string(name?))
}

// IPolicyConfig, Vista+ variant with ResetDeviceFormat. Request the exact IID before
// accessing SetDefaultEndpoint. Never change the separate communications role.
unsafe fn select_device(id: &str) -> Result<()> {
    use std::ffi::c_void;
    use windows::core::HRESULT;
    #[repr(C)]
    struct PolicyTable {
        unknown: [usize; 3],
        format_and_properties: [usize; 10],
        set_default: unsafe extern "system" fn(*mut c_void, *const u16, ERole) -> HRESULT,
    }
    let cls = GUID::from_u128(0x870af99c_171d_4f9e_af0d_e63df40c2bc9);
    let iid = GUID::from_u128(0xf8679f50_850a_41cf_9c72_430f290290c8);
    let client: IUnknown = CoCreateInstance(&cls, None, CLSCTX_ALL)?;
    let mut ptr = std::ptr::null_mut();
    (client.vtable().QueryInterface)(client.as_raw(), &iid, &mut ptr).ok()?;
    let policy = IUnknown::from_raw(ptr);
    let table = &**(policy.as_raw() as *const *const PolicyTable);
    let wide = crate::win::wide(id);
    for role in [eConsole, eMultimedia] {
        (table.set_default)(policy.as_raw(), wide.as_ptr(), role).ok()?;
    }
    Ok(())
}

unsafe fn sessions(device: &IMMDevice, change: &Value) -> Result<Vec<Value>> {
    let manager: IAudioSessionManager2 = device.Activate(CLSCTX_ALL,None)?;
    let list = manager.GetSessionEnumerator()?;
    let mut groups = std::collections::BTreeMap::new();
    for i in 0..list.GetCount()? {
        let Ok(session) = list.GetSession(i) else { continue };
        if session.GetState().ok() == Some(AudioSessionStateExpired) { continue; }
        let Ok(info) = session.cast::<IAudioSessionControl2>() else { continue };
        let Ok(pid) = info.GetProcessId() else { continue };
        let Ok(control) = session.cast::<ISimpleAudioVolume>() else { continue };
        let path = crate::win::exe_of(pid);
        let id = if path.is_empty() { format!("pid-{pid}") } else { path.clone() };
        if change["kind"] == "app" && change["id"] == id {
            if let Some(level) = change["level"].as_u64() {
                control.SetMasterVolume(level.min(100) as f32 / 100., std::ptr::null())?;
            }
            if let Some(v) = change["mute"].as_bool() { control.SetMute(v,std::ptr::null())?; }
        }
        let name = if pid==0 { "Системные звуки".to_string() } else if path.is_empty() {
            format!("Приложение {pid}")
        } else { crate::win::exe_name(&path) };
        let Ok(level) = control.GetMasterVolume() else { continue };
        groups.entry(id.clone()).or_insert(json!({"id":id,"name":name,
            "level":(level*100.).round() as u32,"mute":control.GetMute()?.as_bool()}));
    }
    Ok(groups.into_values().collect())
}

unsafe fn state(change: &Value) -> Result<Value> {
    let devices: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator,None,CLSCTX_ALL)?;
    let mut result = json!({"output":[],"input":[],"apps":[]});
    for (flow,kind) in [(eRender,"output"),(eCapture,"input")] {
        let items = devices.EnumAudioEndpoints(flow,DEVICE_STATE_ACTIVE)?;
        let mut rows = vec![];
        for i in 0..items.GetCount()? {
            let Ok(device) = items.Item(i) else { continue };
            let id = take_string(device.GetId()?);
            if change["kind"] == kind && change["id"] == id { select_device(&id)?; }
            let name = friendly(&device).unwrap_or_else(|_|format!("Устройство {}",i+1));
            rows.push(json!({"name":name,"id":id}));
        }
        result[kind] = json!(rows);
        let Ok(d) = devices.GetDefaultAudioEndpoint(flow,eMultimedia) else { continue };
        let current = take_string(d.GetId()?);
        result[format!("{kind}Id")] = json!(current);
        if flow == eRender {
            result["apps"] = json!(sessions(&d,change)?);
        } else if let Ok(v) = d.Activate::<IAudioEndpointVolume>(CLSCTX_ALL,None) {
            if change["kind"]=="mic" && change["id"]==current {
                if let Some(n)=change["level"].as_u64() { v.SetMasterVolumeLevelScalar(n.min(100) as f32/100.,std::ptr::null())?; }
                if let Some(m)=change["mute"].as_bool() { v.SetMute(m,std::ptr::null())?; }
            }
            result["mic"]=json!({"id":current,"name":"Микрофон","mute":v.GetMute()?.as_bool(),
                "level":(v.GetMasterVolumeLevelScalar()?*100.).round() as u32});
        }
    }
    Ok(result)
}

#[tauri::command]
pub async fn mixer(change: Value) -> std::result::Result<Value,String> {
    tauri::async_runtime::spawn_blocking(move || unsafe {
        let initialized=CoInitializeEx(None,COINIT_MULTITHREADED).is_ok();
        let data=state(&change).map_err(|e|e.to_string());
        if initialized { CoUninitialize(); }
        data
    }).await.map_err(|e|e.to_string())?
}
