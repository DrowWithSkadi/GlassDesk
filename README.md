# GlassDesk 2 (Rust + Tauri)

Рабочий стол Windows в стиле iOS: виджеты из жидкого стекла, док, библиотека приложений, живые обои.

## Структура
- `dist/` — интерфейс (HTML/CSS/JS): `renderer/` (desktop.html — виджеты, dock.html — док и библиотека, settings.html — настройки), `assets/` (шрифты, обои)
- `src-tauri/` — Rust-часть: окна, трей, горячие клавиши, WinAPI (`win.rs`), музыка (`media.rs`), библиотека приложений (`apps.rs`), настройки по умолчанию (`defaults.rs`)
- `setup/` — маленький установщик: кладёт GlassDesk.exe + WebView2Loader.dll в `%LOCALAPPDATA%\Programs\GlassDesk`

## Сборка на Windows
1. Установи Rust (https://rustup.rs) и Visual Studio Build Tools (C++).
2. Удали `src-tauri/.cargo/config.toml` (это настройки кросс-сборки с Linux).
3. `cd src-tauri && cargo build --release` → `target/release/glassdesk.exe`
   (с MSVC-сборкой WebView2Loader вшивается внутрь, отдельная DLL не нужна).

## Обновления
Программа читает `update.json` из `https://raw.githubusercontent.com/DrowWithSkadi/GlassDesk/main/` и качает новый `GlassDesk.exe`.
