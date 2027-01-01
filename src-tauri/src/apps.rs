// Библиотека приложений: ярлыки из «Пуска» + приложения Microsoft Store, с автокатегориями
use crate::win;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};

const CATS: &[(&str, &str)] = &[
    ("Игры", "steam|epic games|game|minecraft|roblox|riot|valorant|league of legends|battle.net|ubisoft|origin|ea app|gog|xbox|deadlock|dota|counter-strike|cs2|genshin|hoyo|fortnite|tlauncher|lunar|faceit|sims|playnite|rockstar|wargaming|lesta|osu"),
    ("Общение", "telegram|discord|whatsapp|viber|skype|zoom|teams|slack|signal|messenger|outlook|mail|почта|thunderbird"),
    ("Интернет", "chrome|edge|firefox|opera|brave|yandex|яндекс|vivaldi|tor browser|browser|браузер|internet|qbittorrent|utorrent|torrent|anydesk|teamviewer|radmin|vpn|parsec"),
    ("Творчество", "photoshop|illustrator|premiere|after effects|lightroom|capcut|davinci|obs|blender|figma|krita|gimp|paint|canva|audacity|fl studio|ableton|clip studio|inkscape|affinity|camtasia"),
    ("Разработка", "visual studio|vs code|code|git|github|python|node|intellij|pycharm|webstorm|rider|android studio|postman|docker|terminal|powershell|cmd|командная|wsl|sql|dbeaver|xampp|unity|unreal|godot|java|eclipse|notepad++|sublime|cursor|claude"),
    ("Музыка и видео", "spotify|music|музык|vlc|media player|netflix|youtube|twitch|itunes|aimp|winamp|kinopoisk|кинопоиск|plex|potplayer|mpc|фильм|видео|video|movies"),
    ("Офис", "word|excel|powerpoint|onenote|office|acrobat|pdf|libreoffice|notion|obsidian|evernote|calculator|калькулятор|блокнот|notepad|onedrive|dropbox|google drive|sticky|записк|snipping|ножницы|todo"),
    ("Системные", "settings|параметры|control panel|панель управления|task manager|диспетчер|device manager|regedit|explorer|проводник|windows|microsoft store|defender|security|безопасн|nvidia|amd|radeon|intel|realtek|msi|asus|razer|logitech|steelseries|corsair|ccleaner|winrar|7-zip|driver|recorder|photos|фото|камера|camera|clock|часы|карты|weather|погода"),
];
const SKIP: &str = "uninstall|удалить|удаление|deinstall|readme|read me|help|справка|website|веб-сайт|license|лицензи|release notes|documentation|документац|manual|руководство|changelog|what's new|repair|восстановлени|safe mode|debug|report|feedback";

fn has_any(s: &str, list: &str) -> bool { let l = s.to_lowercase(); list.split('|').any(|k| l.contains(k)) }

pub fn categorize(name: &str, target: &str) -> &'static str {
    let s = format!("{name} {target}");
    for (cat, kw) in CATS { if has_any(&s, kw) { return cat; } }
    "Другие"
}

fn walk(dir: &Path, out: &mut Vec<PathBuf>, depth: u32) {
    if depth > 4 { return; }
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    for e in rd.flatten() {
        let p = e.path();
        if p.is_dir() { walk(&p, out, depth + 1); }
        else if let Some(ext) = p.extension() { let x = ext.to_string_lossy().to_lowercase(); if x == "lnk" || x == "url" { out.push(p); } }
    }
}

fn hash(s: &str) -> String {
    use sha2::{Digest, Sha256};
    let h = Sha256::digest(s.to_lowercase().as_bytes());
    h.iter().take(6).map(|b| format!("{b:02x}")).collect()
}

/// Полный проход: возвращает список приложений. Иконки достаются потом отдельно.
pub fn scan(old: &[Value]) -> Vec<Value> {
    win::com_init();
    let pd = std::env::var("ProgramData").unwrap_or_else(|_| "C:\\ProgramData".into());
    let ad = std::env::var("APPDATA").unwrap_or_default();
    let mut files = vec![];
    walk(&Path::new(&pd).join("Microsoft\\Windows\\Start Menu\\Programs"), &mut files, 0);
    walk(&Path::new(&ad).join("Microsoft\\Windows\\Start Menu\\Programs"), &mut files, 0);
    let mut list: Vec<Value> = vec![];
    let mut names = std::collections::HashSet::new();
    for f in files {
        let fs = f.to_string_lossy().to_string();
        let name = f.file_stem().map(|s| s.to_string_lossy().trim().to_string()).unwrap_or_default();
        if name.is_empty() || has_any(&name, SKIP) || names.contains(&name.to_lowercase()) { continue; }
        let (mut target, mut icon_src, mut icon_idx) = (String::new(), fs.clone(), 0);
        if fs.to_lowercase().ends_with(".lnk") {
            if let Some((t, i, idx)) = win::read_lnk(&fs) {
                if t.to_lowercase().contains("unins") || t.to_lowercase().contains("uninstall") { continue; }
                target = t.clone();
                if !i.is_empty() { icon_src = i; icon_idx = idx; } else if !t.is_empty() { icon_src = t; }
            }
        }
        let id = hash(&fs);
        let prev_icon = old.iter().find(|a| a["id"] == json!(id)).and_then(|a| a["iconFile"].as_str().map(|s| s.to_string())).filter(|p| Path::new(p).exists());
        names.insert(name.to_lowercase());
        list.push(json!({ "id": id, "name": name, "launch": fs, "kind": "file", "cat": categorize(&name, &target),
                          "target":target, "iconSrc": icon_src, "iconIndex": icon_idx, "iconFile": prev_icon }));
    }
    for (name, appid) in win::start_apps() {
        if !appid.contains('!') || has_any(&name, SKIP) || names.contains(&name.to_lowercase()) { continue; }
        names.insert(name.to_lowercase());
        list.push(json!({ "id": hash(&appid), "name": name, "launch": appid, "kind": "uwp", "cat": categorize(&name, &appid), "iconFile": null }));
    }
    list.sort_by(|a, b| a["name"].as_str().unwrap_or("").to_lowercase().cmp(&b["name"].as_str().unwrap_or("").to_lowercase()));
    list
}
