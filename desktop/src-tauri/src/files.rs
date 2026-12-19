// File sul PC: brani scaricati per l'ascolto offline, file audio importati (FLAC, MP3…),
// esportazione/importazione della libreria, feed dei podcast.
// Tutto sta nella cartella dati di Armonia (%APPDATA%\it.personale.armonia).
use crate::stream::Agents;
use serde::Serialize;
use std::collections::HashSet;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, LazyLock, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

/// Pezzi da 8 MB: YouTube rallenta chi scarica un file intero in una sola richiesta.
const PIECE: u64 = 8 * 1024 * 1024;

static CANCELLED: LazyLock<Mutex<HashSet<String>>> = LazyLock::new(Default::default);

pub fn data_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path().app_data_dir().map_err(|e| e.to_string())
}

/// Percorso dentro la cartella dati, solo "downloads/…" o "locals/…" e senza "..".
pub fn inside(app: &AppHandle, rel: &str) -> Result<PathBuf, String> {
    let rel = rel.replace('\\', "/");
    let ok = (rel.starts_with("downloads/") || rel.starts_with("locals/"))
        && !rel.split('/').any(|p| p == ".." || p.is_empty());
    if !ok {
        return Err("percorso non valido".into());
    }
    Ok(data_dir(app)?.join(rel))
}

fn safe_name(s: &str) -> String {
    s.chars().map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.' { c } else { '_' }).collect()
}

fn dir_size(p: &Path) -> u64 {
    std::fs::read_dir(p)
        .map(|rd| rd.filter_map(|e| e.ok()).filter_map(|e| e.metadata().ok()).filter(|m| m.is_file()).map(|m| m.len()).sum())
        .unwrap_or(0)
}

#[derive(Serialize, Clone)]
struct Progress {
    id: String,
    progress: f64,
}

#[derive(Serialize)]
pub struct Saved {
    file: String,
    size: u64,
}

/// Scarica un brano (o un episodio) a pezzi, con l'avanzamento come evento "download-progress".
#[tauri::command]
pub async fn download(
    app: AppHandle,
    agents: tauri::State<'_, Arc<Agents>>,
    id: String,
    url: String,
    ext: String,
) -> Result<Saved, String> {
    let agents = agents.inner().clone();
    tauri::async_runtime::spawn_blocking(move || download_blocking(&app, &agents, &id, &url, &ext))
        .await
        .map_err(|e| e.to_string())?
}

fn download_blocking(app: &AppHandle, agents: &Agents, id: &str, url: &str, ext: &str) -> Result<Saved, String> {
    CANCELLED.lock().unwrap().remove(id);
    let target = reqwest::Url::parse(url).map_err(|_| "indirizzo non valido".to_string())?;
    if target.scheme() != "https" && target.scheme() != "http" {
        return Err("indirizzo non valido".into());
    }
    let ua = if crate::net::allowed(&target, &["googlevideo.com"]) {
        agents.for_url(&target)
    } else {
        "Armonia/2.0 (Windows; podcast player)".to_string()
    };
    let dir = data_dir(app)?.join("downloads");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let name = format!("{}.{}", safe_name(id), safe_name(ext));
    let part = dir.join(format!("{name}.part"));
    let mut out = std::fs::File::create(&part).map_err(|e| e.to_string())?;

    let client = reqwest::blocking::Client::builder()
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(120))
        .build()
        .map_err(|e| e.to_string())?;

    let result = fetch_pieces(app, &client, &target, &ua, id, &mut out);
    drop(out); // su Windows un file aperto non si può cancellare né rinominare
    let size = match result {
        Ok(n) if n > 0 => n,
        Ok(_) => {
            let _ = std::fs::remove_file(&part);
            return Err("file vuoto".into());
        }
        Err(e) => {
            let _ = std::fs::remove_file(&part);
            return Err(e);
        }
    };
    let file = dir.join(&name);
    let _ = std::fs::remove_file(&file);
    std::fs::rename(&part, &file).map_err(|e| e.to_string())?;
    Ok(Saved { file: format!("downloads/{name}"), size })
}

fn fetch_pieces(
    app: &AppHandle,
    client: &reqwest::blocking::Client,
    target: &reqwest::Url,
    ua: &str,
    id: &str,
    out: &mut std::fs::File,
) -> Result<u64, String> {
    let mut start = 0u64;
    let mut total: Option<u64> = None;
    let mut buf = vec![0u8; 64 * 1024];
    let mut last_emit = 0.0;
    loop {
        let end = start + PIECE - 1;
        let mut resp = match client.get(target.clone()).header("User-Agent", ua).header("Range", format!("bytes={start}-{end}")).send() {
            Ok(r) if r.status().is_success() => r,
            Ok(r) => return Err(format!("il server ha risposto {}", r.status().as_u16())),
            Err(_) => return Err("connessione interrotta".into()),
        };
        let ranged = resp.status().as_u16() == 206;
        if total.is_none() {
            total = resp
                .headers()
                .get("content-range")
                .and_then(|v| v.to_str().ok())
                .and_then(|v| v.rsplit('/').next())
                .and_then(|t| t.trim().parse().ok())
                .or_else(|| if ranged { None } else { resp.content_length() });
        }
        let mut got = 0u64;
        loop {
            if CANCELLED.lock().unwrap().contains(id) {
                return Err("annullato".into());
            }
            let n = match resp.read(&mut buf) {
                Ok(0) => break,
                Ok(n) => n,
                Err(_) => return Err("connessione interrotta".into()),
            };
            out.write_all(&buf[..n]).map_err(|e| e.to_string())?;
            got += n as u64;
            if let Some(t) = total.filter(|t| *t > 0) {
                let p = (start + got) as f64 / t as f64;
                if p - last_emit >= 0.02 {
                    last_emit = p;
                    let _ = app.emit_to("main", "download-progress", Progress { id: id.into(), progress: p.min(1.0) });
                }
            }
        }
        start += got;
        // Finito: risposta intera (senza Range), pezzo più corto del previsto o raggiunta la fine.
        if !ranged || got < PIECE || total.is_some_and(|t| start >= t) || got == 0 {
            return Ok(start);
        }
    }
}

#[tauri::command]
pub fn cancel_download(id: String) {
    CANCELLED.lock().unwrap().insert(id);
}

#[tauri::command]
pub fn delete_file(app: AppHandle, file: String) -> Result<(), String> {
    let p = inside(&app, &file)?;
    let _ = std::fs::remove_file(p);
    Ok(())
}

/// Copia nella cartella di Armonia i file audio scelti dall'utente.
#[tauri::command]
pub async fn import_local(app: AppHandle, paths: Vec<String>) -> Result<Vec<serde_json::Value>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let dir = data_dir(&app)?.join("locals");
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let mut out = vec![];
        for p in paths {
            let src = PathBuf::from(&p);
            let Some(fname) = src.file_name().map(|f| f.to_string_lossy().to_string()) else { continue };
            let stem = src.file_stem().map(|f| f.to_string_lossy().to_string()).unwrap_or_else(|| fname.clone());
            let ext = src.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
            let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
            let name = format!("{}-{}.{}", stamp, safe_name(&stem), safe_name(&ext));
            match std::fs::copy(&src, dir.join(&name)) {
                Ok(size) => out.push(serde_json::json!({ "file": format!("locals/{name}"), "name": stem, "ext": ext, "size": size })),
                Err(e) => out.push(serde_json::json!({ "error": e.to_string(), "name": fname })),
            }
        }
        Ok(out)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn storage_info(app: AppHandle) -> serde_json::Value {
    let d = data_dir(&app).unwrap_or_default();
    serde_json::json!({ "downloads": dir_size(&d.join("downloads")), "locals": dir_size(&d.join("locals")) })
}

/// Testo da un indirizzo qualsiasi (feed RSS dei podcast, catalogo di Apple Podcasts).
#[tauri::command]
pub async fn fetch_text(url: String) -> Result<String, String> {
    let u = reqwest::Url::parse(&url).map_err(|_| "indirizzo non valido".to_string())?;
    if u.scheme() != "https" && u.scheme() != "http" {
        return Err("indirizzo non valido".into());
    }
    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(10))
        .timeout(Duration::from_secs(25))
        .build()
        .map_err(|e| e.to_string())?;
    let r = client
        .get(u)
        .header("User-Agent", "Armonia/2.0 (Windows; podcast player)")
        .send()
        .await
        .map_err(|e| if e.is_timeout() { "timeout".to_string() } else { "network".to_string() })?;
    if !r.status().is_success() {
        return Err(format!("errore {}", r.status().as_u16()));
    }
    let bytes = r.bytes().await.map_err(|_| "network".to_string())?;
    Ok(String::from_utf8_lossy(&bytes).to_string())
}

/// Esportazione e importazione della libreria (percorsi scelti dall'utente con la finestra di Windows).
#[tauri::command]
pub fn write_text(path: String, text: String) -> Result<(), String> {
    std::fs::write(path, text).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn read_text(path: String) -> Result<String, String> {
    let bytes = std::fs::read(path).map_err(|e| e.to_string())?;
    Ok(String::from_utf8_lossy(&bytes).to_string())
}
