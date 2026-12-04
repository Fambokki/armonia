// Piccolo server locale (solo 127.0.0.1) che passa l'audio di YouTube al lettore:
// YouTube vuole lo stesso User-Agent del client che ha dato il link, e il browser non lo permette.
// Serve anche le copertine con il permesso CORS, per leggerne i colori.
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::sync::{Arc, RwLock};
use std::thread;
use std::time::Duration;
use tiny_http::{Header, Response, Server, StatusCode};

pub struct Proxy {
    port: u16,
    token: String,
    agents: RwLock<HashMap<String, String>>,
}

impl Proxy {
    pub fn base(&self) -> String {
        format!("http://127.0.0.1:{}/{}", self.port, self.token)
    }
}

const AUDIO_HOSTS: &[&str] = &["googlevideo.com"];
const IMAGE_HOSTS: &[&str] = &["ytimg.com", "ggpht.com", "googleusercontent.com"];
const FALLBACK_UA: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15";

pub fn start() -> std::io::Result<Arc<Proxy>> {
    let server = Server::http("127.0.0.1:0").map_err(std::io::Error::other)?;
    let port = server.server_addr().to_ip().map(|a| a.port()).unwrap_or(0);
    // Un codice casuale nel percorso: solo Armonia conosce l'indirizzo completo.
    let seed = format!("{:?}{}{:p}", std::time::SystemTime::now(), std::process::id(), &server);
    let token: String = Sha256::digest(seed.as_bytes()).iter().take(12).map(|b| format!("{b:02x}")).collect();
    let proxy = Arc::new(Proxy { port, token, agents: RwLock::new(HashMap::new()) });

    let client = reqwest::blocking::Client::builder()
        .connect_timeout(Duration::from_secs(15))
        .timeout(None::<Duration>)
        .no_gzip()
        .no_brotli()
        .build()
        .map_err(std::io::Error::other)?;

    let p = proxy.clone();
    thread::spawn(move || {
        for req in server.incoming_requests() {
            let (p, c) = (p.clone(), client.clone());
            thread::spawn(move || handle(req, &p, &c));
        }
    });
    Ok(proxy)
}

fn handle(req: tiny_http::Request, p: &Proxy, client: &reqwest::blocking::Client) {
    let Ok(local) = reqwest::Url::parse(&format!("http://local{}", req.url())) else {
        let _ = req.respond(Response::empty(400));
        return;
    };
    let mut parts = local.path().trim_start_matches('/').splitn(2, '/');
    let (token, kind) = (parts.next().unwrap_or(""), parts.next().unwrap_or(""));
    let target = local.query_pairs().find(|(k, _)| k == "u").and_then(|(_, v)| reqwest::Url::parse(&v).ok());
    let Some(target) = target.filter(|_| token == p.token) else {
        let _ = req.respond(Response::empty(404));
        return;
    };

    let mut rb = client.get(target.clone());
    match kind {
        "a" if crate::net::allowed(&target, AUDIO_HOSTS) => {
            let c = target.query_pairs().find(|(k, _)| k == "c").map(|(_, v)| v.to_string()).unwrap_or_default();
            let agents = p.agents.read().unwrap();
            let ua = agents.get(&c).or_else(|| agents.get("VISIONOS")).map(String::as_str).unwrap_or(FALLBACK_UA);
            rb = rb.header("User-Agent", ua);
            if let Some(range) = req.headers().iter().find(|h| h.field.equiv("Range")) {
                rb = rb.header("Range", range.value.as_str());
            }
        }
        "i" if crate::net::allowed(&target, IMAGE_HOSTS) => {}
        _ => {
            let _ = req.respond(Response::empty(403));
            return;
        }
    }

    match rb.send() {
        Ok(up) => {
            let mut headers = vec![Header::from_bytes("Access-Control-Allow-Origin", "*").unwrap()];
            for name in ["Content-Type", "Content-Range", "Accept-Ranges", "Cache-Control"] {
                if let Some(v) = up.headers().get(name).and_then(|v| v.to_str().ok()) {
                    if let Ok(h) = Header::from_bytes(name, v) {
                        headers.push(h);
                    }
                }
            }
            let status = StatusCode(up.status().as_u16());
            let len = up.content_length().map(|l| l as usize);
            let _ = req.respond(Response::new(status, headers, up, len, None));
        }
        Err(_) => {
            let _ = req.respond(Response::empty(502));
        }
    }
}

/// Elenco aggiornato dei client di YouTube (nome → User-Agent), da clients.json.
#[tauri::command]
pub fn set_user_agents(state: tauri::State<'_, Arc<Proxy>>, map: HashMap<String, String>) {
    state.agents.write().unwrap().extend(map);
}
