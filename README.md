# GlassDesk 2 (Rust + Tauri)

Рабочий стол Windows в стиле iOS: виджеты из жидкого стекла, док, библиотека приложений, живые обои.

[Скачать установщик для Windows x64](https://github.com/DrowWithSkadi/GlassDesk/releases/latest/download/GlassDesk-Setup.exe) · [Все версии](https://github.com/DrowWithSkadi/GlassDesk/releases)

## Структура
- `dist/` — интерфейс (HTML/CSS/JS): `renderer/` (desktop.html — виджеты, dock.html — док и библиотека, settings.html — настройки), `assets/` (шрифты, обои)
- `src-tauri/` — Rust-часть: окна, трей, горячие клавиши, WinAPI (`win.rs`), музыка (`media.rs`), библиотека приложений (`apps.rs`), настройки по умолчанию (`defaults.rs`)
- `setup/` — маленький установщик: кладёт GlassDesk.exe в `%LOCALAPPDATA%\Programs\GlassDesk`

## Сборка на Windows
1. Установи Rust (https://rustup.rs) и Visual Studio Build Tools (C++).
2. Из корня репозитория запусти `cargo build --locked --release --manifest-path src-tauri/Cargo.toml`. Готовый файл появится в `src-tauri/target/release/glassdesk.exe`.

## Выпуск версии

Повышай версию в обоих Cargo.toml, соответствующих Cargo.lock и tauri.conf.json. Обнови RELEASE.md. При отправке в main GitHub Actions проверяет интерфейс, собирает приложение и установщик, обновляет SHA-256 и публикует оба файла в Releases. Для повторной попытки доступен ручной запуск Windows release из main.

## Обновления
Обычная версия читает `update.json` из `https://raw.githubusercontent.com/DrowWithSkadi/GlassDesk/main/` и качает новый `GlassDesk.exe`.

Сборки Preview из ветки `fix/desktop-review` проверяют опубликованные предварительные выпуски `desktop-preview-N` на GitHub. Для публикации после успешных проверок добавь `[preview]` в сообщение коммита. На главной и в разделе «Система» появится предложение обновиться. Кнопка «Обновить и перезапустить» скачивает файл, проверяет его размер и SHA-256 и запускает новую версию из той же папки. Прежние сборки до Preview 20 включительно требуют однократного ручного перехода.
