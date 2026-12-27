use super::*;

static UNDO: std::sync::Mutex<Option<(PathBuf, Value, Value)>> = std::sync::Mutex::new(None);

fn fields(c: &Value) -> Value {
    json!({"wallpaper": c["wallpaper"], "iconPack": c["iconPack"],
           "look":{"accent": c["look"]["accent"]}, "dockOpacity": c["dockOpacity"]})
}

#[tauri::command]
pub async fn theme_set(app: AppHandle, scene: String, pack: String) -> Result<(), String> {
    let s = st(&app);
    let _guard = WALL_WRITE.lock().map_err(|_| "Wallpaper lock")?;
    let mut undo = UNDO.lock().map_err(|_| "Theme lock")?;
    let before = fields(&cfg_get(&app));
    let current = win::wallpaper_path().ok_or("Не удалось прочитать фон Windows")?;
    let (dst, patch) = if scene == "undo" {
        let (original, old, applied) = undo.as_ref().ok_or("Нет сохранённой темы")?;
        if before != *applied || Some(current.as_path()) != applied["wallpaper"]["file"].as_str().map(std::path::Path::new) {
            return Err("Оформление изменилось. Отмена недоступна.".into());
        }
        (original.clone(), old.clone())
    } else {
        if !matches!(scene.as_str(), "woods" | "koi" | "cat" | "bloom" | "surf") || !matches!(pack.as_str(), "graphite" | "crystal" | "wall" | "night" | "smoke" | "solar" | "lucide" | "pixelarticons" | "fluent") {
            return Err("Неизвестная тема".into());
        }
        let dir = s.data.join("wall");
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let dst = dir.join(format!("theme-{scene}.png"));
        if current != dst || !dst.exists() {
            let asset = app.asset_resolver().get(format!("assets/{scene}.png")).ok_or("Фон не найден")?;
            std::fs::write(&dst, asset.bytes()).map_err(|e| e.to_string())?;
        }
        let accent = if scene == "woods" || scene == "cat" { "sage" } else { "ice" };
        let mut next = before.clone();
        next["wallpaper"] = json!({"mode":"file","file":dst});
        if pack != "wall" {
            next["iconPack"] = json!(pack);
            next["look"]["accent"] = json!(accent);
            next["dockOpacity"] = json!(85);
        }
        (dst, next)
    };
    if current != dst && !win::change_wall_image(&dst) {
        return Err("Windows не удалось сменить фон".into());
    }
    {
        let mut cfg = s.cfg.lock().unwrap();
        for key in ["wallpaper","iconPack","dockOpacity"] { cfg[key] = patch[key].clone(); }
        cfg["look"]["accent"] = patch["look"]["accent"].clone();
    }
    *undo = if scene == "undo" { None } else { Some((current, before, patch)) };
    save(&s);
    refresh_wall(&app);
    broadcast_cfg(&app);
    Ok(())
}
