// Exportify in una finestra di Armonia: quando l'utente preme "Export", il CSV non finisce
// nella cartella Download ma arriva direttamente all'importazione.
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use tauri::webview::{DownloadEvent, NewWindowResponse};
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder, WindowEvent};

fn send(app: &AppHandle, payload: serde_json::Value) {
    let _ = app.emit_to("main", "exportify", payload);
}

fn close(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if let Some(w) = app.get_webview_window("exportify") {
            let _ = w.close();
        }
    });
}

fn read_text(path: &PathBuf) -> std::io::Result<String> {
    let bytes = std::fs::read(path)?;
    Ok(match String::from_utf8(bytes) {
        Ok(s) => s,
        Err(e) => e.into_bytes().iter().map(|&b| b as char).collect(), // file in Latin-1
    })
}

#[tauri::command]
pub async fn exportify_open(app: AppHandle) -> Result<(), String> {
    if let Some(w) = app.get_webview_window("exportify") {
        let _ = w.unminimize();
        let _ = w.set_focus();
        return Ok(());
    }
    let target: Arc<Mutex<Option<(PathBuf, String)>>> = Arc::default();
    let (t1, a1) = (target.clone(), app.clone());

    let win = WebviewWindowBuilder::new(&app, "exportify", WebviewUrl::External("https://exportify.app/".parse().unwrap()))
        .title("Accedi a Spotify con Exportify")
        .inner_size(1100.0, 780.0)
        .additional_browser_args(crate::BROWSER_ARGS)
        .on_new_window(|_, _| NewWindowResponse::Allow)
        .on_download(move |_webview, event| {
            match event {
                DownloadEvent::Requested { destination, .. } => {
                    let name = destination.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| "playlist.csv".into());
                    let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
                    let path = std::env::temp_dir().join(format!("armonia-{stamp}-{name}"));
                    *destination = path.clone();
                    *t1.lock().unwrap() = Some((path, name));
                }
                DownloadEvent::Finished { path, success, .. } => {
                    let saved = t1.lock().unwrap().take();
                    let Some((planned, name)) = saved else { return true };
                    let file = path.unwrap_or(planned);
                    if !success {
                        send(&a1, serde_json::json!({ "error": "Download non riuscito. Riprova." }));
                    } else if name.to_lowercase().ends_with(".zip") {
                        send(&a1, serde_json::json!({ "error": "Hai scaricato un archivio ZIP: esporta le playlist una alla volta con \"Export\"." }));
                    } else {
                        match read_text(&file) {
                            Ok(text) => {
                                let title = name.trim_end_matches(".csv").trim_end_matches(".CSV").replace('_', " ");
                                send(&a1, serde_json::json!({ "name": title, "text": text }));
                                close(&a1);
                            }
                            Err(_) => send(&a1, serde_json::json!({ "error": "Non riesco a leggere il file scaricato." })),
                        }
                    }
                    let _ = std::fs::remove_file(&file);
                }
                _ => {}
            }
            true
        })
        .build()
        .map_err(|e| e.to_string())?;

    let a2 = app.clone();
    win.on_window_event(move |e| {
        if let WindowEvent::Destroyed = e {
            send(&a2, serde_json::json!({ "closed": true }));
        }
    });
    Ok(())
}
