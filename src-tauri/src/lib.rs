#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod auth;
mod hadith;

#[tauri::command]
fn app_version() -> String { env!("CARGO_PKG_VERSION").to_string() }

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .invoke_handler(tauri::generate_handler![
            app_version,
            auth::oauth_sign_in,
            hadith::hadith_is_downloaded,
            hadith::hadith_delete_book,
            hadith::hadith_download_book,
            hadith::hadith_get_books,
            hadith::hadith_get_chapters,
            hadith::hadith_get_hadiths,
            hadith::hadith_search_hadiths
        ])
        .run(tauri::generate_context!())
        .expect("error while running Sakina Desktop");
}
