// Libreria della versione precedente (Electron): preferiti, playlist, cronologia.
// 1) il file salvato dalla vecchia app prima di passare alla nuova;
// 2) altrimenti la sua memoria interna (leveldb di Chromium), letta da una copia.
use std::path::{Path, PathBuf};

fn old_dirs() -> Vec<PathBuf> {
    let Some(appdata) = std::env::var_os("APPDATA").map(PathBuf::from) else { return vec![] };
    vec![appdata.join("Armonia"), appdata.join("armonia-desktop")]
}

/// Valore di localStorage di Chromium: 1 = testo Latin-1, 0 = UTF-16.
fn decode(v: &[u8]) -> Option<String> {
    match v.first()? {
        1 => Some(v[1..].iter().map(|&b| b as char).collect()),
        0 => {
            let units: Vec<u16> = v[1..].chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
            String::from_utf16(&units).ok()
        }
        _ => None,
    }
}

fn copy_dir(from: &Path, to: &Path) -> std::io::Result<()> {
    std::fs::create_dir_all(to)?;
    for e in std::fs::read_dir(from)? {
        let e = e?;
        if e.file_type()?.is_file() && e.file_name() != "LOCK" {
            std::fs::copy(e.path(), to.join(e.file_name()))?;
        }
    }
    Ok(())
}

fn from_leveldb(dir: &Path) -> Option<serde_json::Value> {
    let src = dir.join("Local Storage").join("leveldb");
    if !src.is_dir() {
        return None;
    }
    let tmp = std::env::temp_dir().join(format!("armonia-leveldb-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&tmp);
    copy_dir(&src, &tmp).ok()?;
    let mut out = serde_json::Map::new();
    if let Ok(mut db) = rusty_leveldb::DB::open(&tmp, rusty_leveldb::Options { create_if_missing: false, ..Default::default() }) {
        if let Ok(mut it) = db.new_iter() {
            use rusty_leveldb::LdbIterator;
            while let Some((k, v)) = it.next() {
                for (needle, field) in [(&b"armonia.library.v1"[..], "library"), (&b"armonia.session.v1"[..], "session")] {
                    if k.ends_with(needle) {
                        if let Some(text) = decode(&v) {
                            out.insert(field.into(), serde_json::Value::String(text));
                        }
                    }
                }
            }
        }
    }
    let _ = std::fs::remove_dir_all(&tmp);
    out.contains_key("library").then_some(serde_json::Value::Object(out))
}

#[tauri::command]
pub async fn legacy_library() -> Option<serde_json::Value> {
    tauri::async_runtime::spawn_blocking(|| {
        for dir in old_dirs() {
            if let Ok(text) = std::fs::read_to_string(dir.join("libreria-export.json")) {
                if let Ok(v) = serde_json::from_str::<serde_json::Value>(&text) {
                    if v.get("library").is_some_and(|l| l.is_string()) {
                        return Some(v);
                    }
                }
            }
        }
        old_dirs().iter().find_map(|d| from_leveldb(d))
    })
    .await
    .ok()
    .flatten()
}
