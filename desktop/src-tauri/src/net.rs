// Richieste a YouTube Music, GitHub e Spotify per conto dell'interfaccia.
// Servono intestazioni (User-Agent, Origin) che il browser non permette di impostare.
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::sync::LazyLock;
use std::time::Duration;

const ALLOWED: &[&str] = &["youtube.com", "googlevideo.com", "githubusercontent.com", "github.com", "spotify.com", "lrclib.net"];

static CLIENT: LazyLock<reqwest::Client> = LazyLock::new(|| {
    reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(10))
        .build()
        .expect("client http")
});

pub fn allowed(url: &reqwest::Url, hosts: &[&str]) -> bool {
    url.scheme() == "https"
        && url.host_str().is_some_and(|h| hosts.iter().any(|d| h == *d || h.ends_with(&format!(".{d}"))))
}

#[derive(Deserialize)]
pub struct Request {
    url: String,
    method: Option<String>,
    headers: Option<HashMap<String, String>>,
    body: Option<String>,
    timeout: Option<u64>,
}

#[derive(Serialize)]
pub struct Response {
    status: u16,
    body: String,
}

#[tauri::command]
pub async fn http(req: Request) -> Result<Response, String> {
    let url = reqwest::Url::parse(&req.url).map_err(|_| "indirizzo non valido".to_string())?;
    if !allowed(&url, ALLOWED) {
        return Err("indirizzo non consentito".into());
    }
    let method = reqwest::Method::from_bytes(req.method.as_deref().unwrap_or("GET").as_bytes())
        .map_err(|_| "metodo non valido".to_string())?;
    let mut rb = CLIENT
        .request(method, url)
        .timeout(Duration::from_millis(req.timeout.unwrap_or(20_000)));
    for (k, v) in req.headers.unwrap_or_default() {
        rb = rb.header(k, v);
    }
    if let Some(b) = req.body {
        rb = rb.body(b);
    }
    let r = rb.send().await.map_err(|e| if e.is_timeout() { "timeout" } else { "network" }.to_string())?;
    let status = r.status().as_u16();
    let body = r.text().await.map_err(|e| if e.is_timeout() { "timeout" } else { "network" }.to_string())?;
    Ok(Response { status, body })
}
