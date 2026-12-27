use super::*;
use windows::Win32::System::Diagnostics::ToolHelp::*;
use windows::Win32::Foundation::CloseHandle;

// Match running desktop apps to shortcuts, including apps without a visible window.
fn running() -> std::collections::HashSet<String> {
    let mut paths = std::collections::HashSet::new();
    unsafe {
        let Ok(snapshot) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS,0) else { return paths };
        let mut item=PROCESSENTRY32W::default();
        item.dwSize=std::mem::size_of::<PROCESSENTRY32W>() as u32;
        let mut ok=Process32FirstW(snapshot,&mut item);
        while ok.is_ok() {
            if item.th32ProcessID>4 && item.th32ProcessID!=std::process::id() {
                let name=win::exe_of(item.th32ProcessID);
                if !name.is_empty() { paths.insert(name.to_lowercase()); }
            }
            ok=Process32NextW(snapshot,&mut item);
        }
        let _=CloseHandle(snapshot);
    }
    paths
}

#[tauri::command]
pub async fn activity(app: AppHandle, action: Option<String>) -> Result<Value,String> {
    scan_apps(&app,false);
    tauri::async_runtime::spawn_blocking(move || {
        win::com_init();
        let data=apps_for_js(&st(&app));
        let paths=running();
        let mut windows=HashMap::new();
        for w in win::windows_list(false) {
            windows.entry(win::exe_of(w.pid).to_lowercase()).or_insert(w.h);
        }
        let mut rows=vec![];
        let mut seen=std::collections::HashSet::new();
        for entry in data.as_array().into_iter().flatten() {
            let path=entry["target"].as_str().filter(|s|!s.is_empty())
                .or_else(||entry["iconSrc"].as_str()).unwrap_or("").to_lowercase();
            if !paths.contains(&path) || !seen.insert(path.clone()) {continue}
            let window=windows.get(&path);
            if action.as_deref().is_some_and(|id|entry["id"]==id) {
                if let Some(h)=window { win::raise(*h); } else { launch_app_value(entry); }
                return Ok(Value::Null)
            }
            rows.push(json!({"name":entry["name"],"id":entry["id"],"icon":entry["icon"],"background":window.is_none()}));
        }
        if action.is_some() {return Err("Приложение уже закрыто".to_string())}
        Ok(json!(rows))
    }).await.map_err(|e|e.to_string())?
}
