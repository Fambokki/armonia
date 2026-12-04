// Aggiornamenti automatici: controlla latest.json nella release "desktop-latest" su GitHub,
// scarica il nuovo installer, ne verifica l'impronta SHA-256 e lo installa alla chiusura
// (oppure subito con "Riavvia per aggiornare").
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

const FEED: &str = "https://github.com/Fambokki/armonia/releases/download/desktop-latest/latest.json";

#[derive(Default)]
pub struct Updates {
    ready: Mutex<Option<PathBuf>>,
    busy: AtomicBool,
    installing: AtomicBool,
}

#[derive(Deserialize)]
struct Feed {
    version: String,
    url: String,
    sha256: String,
}

#[derive(Serialize, Clone)]
struct Event {
    state: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    version: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    percent: Option<u32>,
}

fn send(app: &AppHandle, state: &'static str, version: Option<String>, percent: Option<u32>) {
    let _ = app.emit_to("main", "update", Event { state, version, percent });
}

fn newer(remote: &str, local: &str) -> bool {
    let parse = |v: &str| v.split('.').map(|x| x.trim().parse::<u64>().unwrap_or(0)).collect::<Vec<_>>();
    parse(remote) > parse(local)
}

pub fn start(app: AppHandle) {
    if cfg!(debug_assertions) {
        return;
    }
    tauri::async_runtime::spawn(async move {
        tokio_sleep(Duration::from_secs(10)).await;
        loop {
            check(&app).await;
            tokio_sleep(Duration::from_secs(6 * 3600)).await;
        }
    });
}

async fn tokio_sleep(d: Duration) {
    tokio::time::sleep(d).await;
}

async fn check(app: &AppHandle) {
    let state = app.state::<Updates>();
    if state.ready.lock().unwrap().is_some() {
        send(app, "ready", None, None);
        return;
    }
    if state.busy.swap(true, Ordering::SeqCst) {
        return;
    }
    send(app, "checking", None, None);
    let result = download(app).await;
    state.busy.store(false, Ordering::SeqCst);
    match result {
        Ok(Some((version, path))) => {
            *state.ready.lock().unwrap() = Some(path);
            send(app, "ready", Some(version), None);
        }
        Ok(None) => send(app, "none", None, None),
        Err(_) => send(app, "error", None, None),
    }
}

async fn download(app: &AppHandle) -> Result<Option<(String, PathBuf)>, String> {
    let client = reqwest::Client::builder().connect_timeout(Duration::from_secs(15)).build().map_err(|e| e.to_string())?;
    let feed: Feed = serde_json::from_str(
        &client.get(FEED).timeout(Duration::from_secs(20)).send().await.map_err(|e| e.to_string())?
            .error_for_status().map_err(|e| e.to_string())?
            .text().await.map_err(|e| e.to_string())?,
    )
    .map_err(|e| e.to_string())?;
    let local = app.package_info().version.to_string();
    if !newer(&feed.version, &local) {
        return Ok(None);
    }
    let url = reqwest::Url::parse(&feed.url).map_err(|e| e.to_string())?;
    if !crate::net::allowed(&url, &["github.com", "githubusercontent.com"]) {
        return Err("indirizzo non consentito".into());
    }
    send(app, "downloading", Some(feed.version.clone()), Some(0));
    let mut resp = client.get(url).send().await.map_err(|e| e.to_string())?.error_for_status().map_err(|e| e.to_string())?;
    let total = resp.content_length().unwrap_or(0);
    let mut data = Vec::with_capacity(total as usize);
    let mut last = 0;
    while let Some(chunk) = resp.chunk().await.map_err(|e| e.to_string())? {
        data.extend_from_slice(&chunk);
        if total > 0 {
            let pct = (data.len() as u64 * 100 / total) as u32;
            if pct >= last + 5 {
                last = pct;
                send(app, "downloading", Some(feed.version.clone()), Some(pct));
            }
        }
    }
    let hash: String = Sha256::digest(&data).iter().map(|b| format!("{b:02x}")).collect();
    if !hash.eq_ignore_ascii_case(feed.sha256.trim()) {
        return Err("impronta non corrispondente".into());
    }
    let path = std::env::temp_dir().join(format!("Armonia-Setup-{}.exe", feed.version));
    std::fs::write(&path, &data).map_err(|e| e.to_string())?;
    Ok(Some((feed.version, path)))
}

/// Avvia l'installer in silenzio, dopo che Armonia si è chiusa. Con `relaunch` l'app si riapre da sola.
fn run_installer(path: &PathBuf, relaunch: bool) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let flag = if relaunch { " /ARMONIARUN" } else { "" };
        let _ = std::process::Command::new("cmd")
            .raw_arg(format!("/C ping -n 3 127.0.0.1 >NUL & \"{}\" /S{}", path.display(), flag))
            .creation_flags(0x0800_0000) // nessuna finestra del prompt
            .spawn();
    }
    #[cfg(not(windows))]
    let _ = (path, relaunch);
}

#[tauri::command]
pub async fn update_check(app: AppHandle) {
    check(&app).await;
}

#[tauri::command]
pub fn update_install(app: AppHandle) {
    let state = app.state::<Updates>();
    let ready = state.ready.lock().unwrap().clone();
    if let Some(path) = ready {
        state.installing.store(true, Ordering::SeqCst);
        run_installer(&path, true);
        app.exit(0);
    }
}

pub fn install_on_exit(app: &AppHandle) {
    let state = app.state::<Updates>();
    if state.installing.load(Ordering::SeqCst) {
        return;
    }
    let ready = state.ready.lock().unwrap().clone();
    if let Some(path) = ready {
        run_installer(&path, false);
    }
}
