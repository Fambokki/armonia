// Armonia per Windows: finestra, ponte con l'interfaccia e servizi di sistema.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod exportify;
mod files;
mod legacy;
mod media;
mod net;
mod stream;
mod toast;
mod updater;

use tauri::{Manager, RunEvent, WebviewUrl, WebviewWindowBuilder};

/// Opzioni di WebView2, uguali per tutte le finestre (devono coincidere per condividere lo stesso motore).
/// I tasti multimediali e i controlli di Windows li gestisce Armonia (media.rs), non il browser.
pub const BROWSER_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,HardwareMediaKeyHandling --autoplay-policy=no-user-gesture-required";

#[tauri::command]
fn app_info(app: tauri::AppHandle) -> serde_json::Value {
    serde_json::json!({ "version": app.package_info().version.to_string(), "packaged": !cfg!(debug_assertions) })
}

fn main() {
    let agents = std::sync::Arc::new(stream::Agents::default());
    let agents_for_protocol = agents.clone();

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(agents)
        // Audio e copertine passano da "media://": stessa app, nessun server locale.
        .register_asynchronous_uri_scheme_protocol("media", move |ctx, request, responder| {
            let agents = agents_for_protocol.clone();
            let dir = ctx.app_handle().path().app_data_dir().ok();
            std::thread::spawn(move || responder.respond(stream::handle(request, &agents, dir)));
        })
        .manage(updater::Updates::default())
        .invoke_handler(tauri::generate_handler![
            app_info,
            net::http,
            stream::set_user_agents,
            media::player_state,
            updater::update_check,
            updater::update_install,
            exportify::exportify_open,
            legacy::legacy_library,
            files::download,
            files::cancel_download,
            files::delete_file,
            files::import_local,
            files::storage_info,
            files::fetch_text,
            files::write_text,
            files::read_text,
            files::music_folder_get,
            files::music_folder_set,
            files::music_scan,
            toast::toast_show,
            toast::toast_click,
        ])
        .setup(move |app| {
            let media = if cfg!(windows) { "http://media.localhost" } else { "media://localhost" };
            let init = format!(
                "window.__ARMONIA__ = {{ media: {}, version: {} }};",
                serde_json::to_string(media).unwrap(),
                serde_json::to_string(&app.package_info().version.to_string()).unwrap()
            );
            let win = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("Armonia")
                .inner_size(1360.0, 860.0)
                .min_inner_size(960.0, 620.0)
                .decorations(false)
                .shadow(true)
                .background_color(tauri::window::Color(0, 0, 0, 255))
                .initialization_script(&init)
                .additional_browser_args(BROWSER_ARGS)
                .disable_drag_drop_handler()
                .build()?;
            files::load_music_dir(app.handle());
            // Chiudendo la finestra principale si chiude anche l'avviso (altrimenti l'app resterebbe aperta).
            let h = app.handle().clone();
            win.on_window_event(move |e| {
                if let tauri::WindowEvent::Destroyed = e {
                    if let Some(t) = h.get_webview_window("toast") {
                        let _ = t.destroy();
                    }
                }
            });
            media::init(&win);
            updater::start(app.handle().clone());
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("errore all'avvio di Armonia");

    app.run(|handle, event| {
        if let RunEvent::Exit = event {
            updater::install_on_exit(handle);
        }
    });
}
