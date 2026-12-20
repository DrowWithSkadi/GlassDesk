# GlassDesk

Рабочий стол Windows в стиле iOS: виджеты из жидкого стекла, док, библиотека приложений, живые обои. Rust + Tauri, лёгкий и работает в фоне.

![Рабочий стол](screenshots/desktop.jpg)

## Скачать
**[GlassDesk-Setup.exe](https://github.com/DrowWithSkadi/GlassDesk/raw/main/GlassDesk-Setup.exe)** — скачай и запусти, установится само (версия 2.1.2).
Нужен Windows 10/11 с WebView2 (на Windows 11 он уже есть). Дальше программа обновляется сама: Настройки → Система → «Проверить обновления».

## Что умеет
- Виджеты: календарь (свои планы + расписание по ссылке iCal), заметки, задачи, музыка (Spotify/YouTube — обложка, перемотка, полоски в ритм), фото (4 размера), таймеры, секундомер, обратный отсчёт, погода, день недели
- Двойной клик по виджету — открывается его окно
- Стекло Apple (тонкий край с преломлением), снег, оседающий на виджетах, живые обои
- Док с увеличением и библиотека приложений по алфавиту с поиском

![Окна виджетов](screenshots/windows.jpg)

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
