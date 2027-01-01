use super::*;

#[derive(Clone, Copy, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    Wall,
    Theme,
    Both,
    Undo,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Winter {
    snow: bool,
    snow_amount: u8,
    snow_settle: bool,
    snowman: bool,
}

struct Undo {
    original: Option<PathBuf>,
    before: Value,
    applied: Value,
}
static UNDO: Mutex<Option<Undo>> = Mutex::new(None);

// Only remember the fields owned by the action. Unrelated settings can change
// between applying and undoing, including the user's Windows background.
fn snapshot(c: &Value, wall: bool, theme: bool) -> Value {
    let mut fields = json!({});
    if wall {
        fields["wallpaper"] = c["wallpaper"].clone();
    }
    if theme {
        for key in ["themeScene", "iconPack", "dockOpacity"] {
            fields[key] = c[key].clone();
        }
        fields["look"] = json!({"accent": c["look"]["accent"]});
        for key in ["snow", "snowAmount", "snowSettle", "snowman"] {
            fields["effects"][key] = c["effects"][key].clone();
        }
    }
    fields
}

fn scene_asset(scene: &str) -> Result<String, String> {
    match scene {
        "woods" | "koi" | "cat" | "bloom" | "surf" => Ok(format!("{scene}.png")),
        "winter-boulevard" | "winter-stars" | "winter-park" |
        "winter-domes" | "winter-lake" | "winter-blocks" =>
            Ok(format!("winter/{}.jpg", &scene[7..])),
        _ => Err("Неизвестная тема".into()),
    }
}

fn set_style(next: &mut Value, scene: &str, pack: &str, winter: Option<Winter>) -> Result<(), String> {
    if !matches!(pack, "graphite" | "crystal" | "night" | "smoke" |
                       "solar" | "lucide" | "pixelarticons" | "fluent") {
        return Err("Неизвестный набор иконок".into());
    }
    next["themeScene"] = json!(scene);
    next["iconPack"] = json!(pack);
    next["look"]["accent"] = json!(if matches!(scene, "woods" | "cat") { "sage" } else { "ice" });
    next["dockOpacity"] = json!(85);
    if scene.starts_with("winter-") {
        let w = winter.ok_or("Не указаны настройки снега")?;
        next["effects"] = json!({
            "snow": w.snow, "snowAmount": w.snow_amount.clamp(10, 100),
            "snowSettle": w.snow_settle, "snowman": w.snowman
        });
    } else {
        // Keep the user's intensity and companion preferences for next winter.
        next["effects"]["snow"] = json!(false);
    }
    Ok(())
}

fn current_wall() -> Result<PathBuf, String> {
    win::wallpaper_path().ok_or_else(|| "Не удалось прочитать фон Windows".into())
}

fn change_wall(current: &Path, dst: &Path) -> Result<(), String> {
    if current != dst && !win::change_wall_image(dst) {
        return Err("Windows не удалось сменить фон".into());
    }
    Ok(())
}

#[tauri::command]
pub async fn theme_set(
    app: AppHandle, scene: String, pack: String, mode: Mode, winter: Option<Winter>,
) -> Result<Value, String> {
    let s = st(&app);
    let mut undo = UNDO.lock().map_err(|_| "Theme lock")?;
    let wall = match mode {
        Mode::Wall | Mode::Both => true,
        Mode::Theme => false,
        Mode::Undo => undo.as_ref().is_some_and(|u| u.original.is_some()),
    };
    let _guard = if wall {
        Some(WALL_WRITE.lock().map_err(|_| "Wallpaper lock")?)
    } else {
        None
    };
    let patch = if mode == Mode::Undo {
        let previous = undo.as_ref().ok_or("Нет сохранённой темы")?;
        let applied = &previous.applied;
        let actual = snapshot(&s.cfg.lock().unwrap(), wall, applied.get("effects").is_some());
        let conflict = "Оформление изменилось. Отмена недоступна.";
        if actual != *applied {
            return Err(conflict.into());
        }
        if let Some(original) = &previous.original {
            let current = current_wall()?;
            if Some(current.as_path()) != applied["wallpaper"]["file"].as_str().map(Path::new) {
                return Err(conflict.into());
            }
            change_wall(&current, original)?;
        }
        undo.take().unwrap().before
    } else {
        let asset_path = scene_asset(&scene)?;
        let theme = mode != Mode::Wall;
        let before = snapshot(&s.cfg.lock().unwrap(), wall, theme);
        let mut next = before.clone();
        if theme {
            set_style(&mut next, &scene, &pack, winter)?;
        }
        let original = if wall {
            let current = current_wall()?;
            let dir = s.data.join("wall");
            let ext = if asset_path.ends_with(".jpg") { "jpg" } else { "png" };
            let dst = dir.join(format!("theme-{scene}.{ext}"));
            if current != dst || !dst.exists() {
                let asset = app.asset_resolver().get(format!("assets/{asset_path}")).ok_or("Фон не найден")?;
                std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
                std::fs::write(&dst, asset.bytes()).map_err(|e| e.to_string())?;
            }
            change_wall(&current, &dst)?;
            next["wallpaper"] = json!({"mode": "file", "file": dst});
            Some(current)
        } else {
            None
        };
        *undo = Some(Undo { original, before, applied: next.clone() });
        next
    };
    {
        let mut cfg = s.cfg.lock().unwrap();
        defaults::merge(&mut cfg, &patch);
        if let Some(enabled) = patch["effects"]["snow"].as_bool() {
            s.snow_active.store(enabled, SeqCst);
        }
    }
    save(&s);
    if wall {
        refresh_wall(&app);
    }
    broadcast_cfg(&app);
    Ok(patch)
}
