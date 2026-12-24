// 윈도우 출시 빌드에서 뒤에 콘솔 창이 뜨지 않게
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod save;

use std::path::PathBuf;
use tauri::{AppHandle, Manager, WebviewWindow};

/// 저장 폴더. 윈도우 %APPDATA%\com.kimserv.donotdisturb, 맥 ~/Library/Application Support/com.kimserv.donotdisturb
fn save_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_data_dir().map_err(|e| e.to_string())
}

#[tauri::command]
fn read_save(app: AppHandle) -> Result<Option<String>, String> {
    Ok(save::read(&save_dir(&app)?))
}

#[tauri::command]
fn write_save(app: AppHandle, text: String) -> Result<(), String> {
    save::write(&save_dir(&app)?, &text).map_err(|e| e.to_string())
}

#[tauri::command]
fn is_fullscreen(window: WebviewWindow) -> Result<bool, String> {
    window.is_fullscreen().map_err(|e| e.to_string())
}

#[tauri::command]
fn set_fullscreen(window: WebviewWindow, on: bool) -> Result<(), String> {
    window.set_fullscreen(on).map_err(|e| e.to_string())
}

#[tauri::command]
fn quit(app: AppHandle) {
    app.exit(0);
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            read_save,
            write_save,
            is_fullscreen,
            set_fullscreen,
            quit
        ])
        .run(tauri::generate_context!())
        .expect("앱을 시작하지 못했다");
}
