#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod auth;
mod hadith;
mod sakeenah_ai;

#[tauri::command]
fn app_version() -> String { env!("CARGO_PKG_VERSION").to_string() }

pub fn run() {
    let mut builder = tauri::Builder::default();

    /* نسخة واحدة فقط: رابط العودة من المتصفح يصل كوسيط سطر أوامر لنسخة جديدة،
       فيسلّمه هذا البرنامج إلى النسخة العاملة بدل فتح نافذة تطبيق ثانية. */
    #[cfg(desktop)]
    {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            for arg in argv {
                auth::handle_auth_url(app, &arg);
            }
        }));
    }

    builder
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_deep_link::init())
        .setup(|app| {
            use tauri_plugin_deep_link::DeepLinkExt;

            /* تسجيل المخطّط في ويندوز/لينكس عند أول تشغيل (HKCU — بلا صلاحيات
               إدارية)، حتى يعرف النظام إلى أين يعيد `com.sakeenah.app://…`.
               النتيجة تُكتب في auth.log لأن الفشل هنا لا يُرى في واجهة. */
            auth::ensure_protocol_registered(app.handle());

            // رابط وصل قبل جاهزية الواجهة (تشغيل التطبيق من المتصفح).
            if let Ok(Some(urls)) = app.deep_link().get_current() {
                for url in urls {
                    auth::handle_auth_url(app.handle(), url.as_str());
                }
            }

            // راقب الروابط القادمة والتطبيق يعمل.
            let handle = app.handle().clone();
            app.deep_link().on_open_url(move |event| {
                for url in event.urls() {
                    auth::handle_auth_url(&handle, url.as_str());
                }
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            app_version,
            auth::oauth_pending_url,
            auth::open_external_url,
            auth::auth_log,
            auth::auth_diagnostics,
            sakeenah_ai::sakeenah_ai_request,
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
