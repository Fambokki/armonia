// Protocollo interno "media://" (su Windows: http://media.localhost) che passa l'audio di YouTube al lettore.
// YouTube vuole lo stesso User-Agent del client che ha dato il link, e il browser non lo permette.
// L'audio viaggia a pezzi (richieste "Range"), così l'ascolto parte subito e i salti nel brano funzionano.
// Serve anche le copertine con il permesso CORS, per leggerne i colori.
use std::collections::HashMap;
use std::sync::{Arc, LazyLock, RwLock};
use std::time::Duration;
use tauri::http::{header, Request, Response, StatusCode};

#[derive(Default)]
pub struct Agents(RwLock<HashMap<String, String>>);

impl Agents {
    /// User-Agent del client di YouTube che ha generato il link (parametro "c").
    pub fn for_url(&self, url: &reqwest::Url) -> String {
        let c = url.query_pairs().find(|(k, _)| k == "c").map(|(_, v)| v.to_string()).unwrap_or_default();
        let map = self.0.read().unwrap();
        map.get(&c).or_else(|| map.get("VISIONOS")).cloned().unwrap_or_else(|| FALLBACK_UA.to_string())
    }
}

const AUDIO_HOSTS: &[&str] = &["googlevideo.com"];
const IMAGE_HOSTS: &[&str] = &["ytimg.com", "ggpht.com", "googleusercontent.com"];
const FALLBACK_UA: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15";
/// Dimensione massima di ogni pezzo d'audio: circa 1 minuto di musica in Opus.
const CHUNK: u64 = 1024 * 1024;

static CLIENT: LazyLock<reqwest::blocking::Client> = LazyLock::new(|| {
    reqwest::blocking::Client::builder()
        .connect_timeout(Duration::from_secs(15))
        .timeout(Duration::from_secs(60))
        .no_gzip()
        .no_brotli()
        .build()
        .expect("client audio")
});

fn reply(status: u16, body: Vec<u8>, headers: &[(&str, String)]) -> Response<Vec<u8>> {
    let mut r = Response::builder()
        .status(StatusCode::from_u16(status).unwrap_or(StatusCode::BAD_GATEWAY))
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*");
    for (k, v) in headers {
        r = r.header(*k, v.as_str());
    }
    r.body(body).unwrap_or_else(|_| Response::new(Vec::new()))
}

/// "bytes=100-" o "bytes=100-200" → (inizio, fine facoltativa)
fn parse_range(v: &str) -> Option<(u64, Option<u64>)> {
    let r = v.trim().strip_prefix("bytes=")?.split(',').next()?;
    let (a, b) = r.split_once('-')?;
    let start = a.trim().parse().ok()?;
    let end = b.trim().parse().ok();
    Some((start, end))
}

pub fn handle(req: Request<Vec<u8>>, agents: &Agents, data_dir: Option<std::path::PathBuf>) -> Response<Vec<u8>> {
    let uri = req.uri();
    let kind = uri.path().trim_matches('/');
    if kind == "f" {
        return local_file(&req, data_dir);
    }
    let target = uri
        .query()
        .and_then(|q| reqwest::Url::parse(&format!("http://x/?{q}")).ok())
        .and_then(|u| u.query_pairs().find(|(k, _)| k == "u").map(|(_, v)| v.to_string()))
        .and_then(|u| reqwest::Url::parse(&u).ok());
    let Some(target) = target else { return reply(400, vec![], &[]) };

    match kind {
        "a" if crate::net::allowed(&target, AUDIO_HOSTS) => audio(&req, target, agents),
        "i" if crate::net::allowed(&target, IMAGE_HOSTS) => match CLIENT.get(target).send() {
            Ok(r) => {
                let status = r.status().as_u16();
                let ct = r.headers().get(header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).unwrap_or("image/jpeg").to_string();
                let body = r.bytes().map(|b| b.to_vec()).unwrap_or_default();
                reply(status, body, &[("Content-Type", ct), ("Cache-Control", "max-age=86400".into())])
            }
            Err(_) => reply(502, vec![], &[]),
        },
        _ => reply(403, vec![], &[]),
    }
}

fn audio(req: &Request<Vec<u8>>, target: reqwest::Url, agents: &Agents) -> Response<Vec<u8>> {
    let ua = agents.for_url(&target);
    let (start, end) = req
        .headers()
        .get(header::RANGE)
        .and_then(|v| v.to_str().ok())
        .and_then(parse_range)
        .unwrap_or((0, None));
    let last = end.unwrap_or(start + CHUNK - 1).min(start + CHUNK - 1);

    let up = CLIENT
        .get(target)
        .header(header::USER_AGENT, ua)
        .header(header::RANGE, format!("bytes={start}-{last}"))
        .send();
    let Ok(up) = up else { return reply(502, vec![], &[]) };
    let status = up.status().as_u16();
    if status != 206 && status != 200 {
        return reply(status, vec![], &[]);
    }
    let ct = up.headers().get(header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).unwrap_or("audio/webm").to_string();
    let total = up
        .headers()
        .get(header::CONTENT_RANGE)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.rsplit('/').next())
        .and_then(|t| t.trim().parse::<u64>().ok());
    let Ok(body) = up.bytes() else { return reply(502, vec![], &[]) };
    let body = body.to_vec();
    let len = body.len() as u64;
    let total = total.unwrap_or(if status == 200 { len } else { start + len });
    let mut headers = vec![
        ("Content-Type", ct),
        ("Accept-Ranges", "bytes".to_string()),
        ("Content-Length", len.to_string()),
    ];
    if len > 0 {
        headers.push(("Content-Range", format!("bytes {}-{}/{}", start, start + len - 1, total)));
    }
    reply(206, body, &headers)
}

/// Elenco aggiornato dei client di YouTube (nome → User-Agent), da clients.json.
#[tauri::command]
pub fn set_user_agents(state: tauri::State<'_, Arc<Agents>>, map: HashMap<String, String>) {
    state.0.write().unwrap().extend(map);
}

/// Brani scaricati e file importati, letti dal disco a pezzi (salti nel brano compresi).
fn local_file(req: &Request<Vec<u8>>, data_dir: Option<std::path::PathBuf>) -> Response<Vec<u8>> {
    use std::io::{Read, Seek, SeekFrom};
    let rel = req
        .uri()
        .query()
        .and_then(|q| reqwest::Url::parse(&format!("http://x/?{q}")).ok())
        .and_then(|u| u.query_pairs().find(|(k, _)| k == "p").map(|(_, v)| v.replace('\\', "/")));
    let (Some(rel), Some(dir)) = (rel, data_dir) else { return reply(400, vec![], &[]) };
    let Some(path) = crate::files::resolve(&dir, &rel) else { return reply(403, vec![], &[]) };
    let Ok(mut f) = std::fs::File::open(&path) else { return reply(404, vec![], &[]) };
    let total = f.metadata().map(|m| m.len()).unwrap_or(0);
    let (start, end) = req
        .headers()
        .get(header::RANGE)
        .and_then(|v| v.to_str().ok())
        .and_then(parse_range)
        .unwrap_or((0, None));
    if total == 0 || start >= total {
        return reply(416, vec![], &[("Content-Range", format!("bytes */{total}"))]);
    }
    let last = end.unwrap_or(start + CHUNK * 4 - 1).min(start + CHUNK * 4 - 1).min(total - 1);
    let mut body = vec![0u8; (last - start + 1) as usize];
    if f.seek(SeekFrom::Start(start)).is_err() || f.read_exact(&mut body).is_err() {
        return reply(500, vec![], &[]);
    }
    let ext = rel.rsplit('.').next().unwrap_or("").to_lowercase();
    let ct = match ext.as_str() {
        "webm" | "weba" => "audio/webm",
        "opus" | "ogg" | "oga" => "audio/ogg",
        "m4a" | "mp4" | "aac" => "audio/mp4",
        "mp3" => "audio/mpeg",
        "flac" => "audio/flac",
        "wav" => "audio/wav",
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        _ => "application/octet-stream",
    };
    // Copertine: file intero con risposta normale.
    if ct.starts_with("image/") && req.headers().get(header::RANGE).is_none() && last + 1 == total {
        return reply(200, body, &[("Content-Type", ct.to_string()), ("Cache-Control", "max-age=86400".to_string())]);
    }
    reply(206, body, &[
        ("Content-Type", ct.to_string()),
        ("Accept-Ranges", "bytes".to_string()),
        ("Content-Range", format!("bytes {start}-{last}/{total}")),
    ])
}
