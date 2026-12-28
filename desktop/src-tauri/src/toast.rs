//! Avviso "In riproduzione" in basso a destra quando cambia brano e Armonia non è in primo piano.
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;
use tauri::{AppHandle, Manager, PhysicalPosition, WebviewUrl, WebviewWindowBuilder};

static SEQ: AtomicU64 = AtomicU64::new(0);
const W: f64 = 340.0;
const H: f64 = 96.0;

#[derive(serde::Deserialize, serde::Serialize)]
pub struct Toast {
    title: String,
    artist: String,
    art: Option<String>,
}

fn place(app: &AppHandle, win: &tauri::WebviewWindow) {
    let monitor = app
        .get_webview_window("main")
        .and_then(|m| m.current_monitor().ok().flatten())
        .or_else(|| win.primary_monitor().ok().flatten());
    if let Some(m) = monitor {
        let wa = m.work_area();
        let s = m.scale_factor();
        let x = wa.position.x + wa.size.width as i32 - ((W + 12.0) * s) as i32;
        let y = wa.position.y + wa.size.height as i32 - ((H + 12.0) * s) as i32;
        let _ = win.set_position(PhysicalPosition::new(x, y));
    }
}

#[tauri::command]
pub async fn toast_show(app: AppHandle, toast: Toast) -> Result<(), String> {
    let seq = SEQ.fetch_add(1, Ordering::SeqCst) + 1;
    let fresh = app.get_webview_window("toast").is_none();
    let win = match app.get_webview_window("toast") {
        Some(w) => w,
        None => WebviewWindowBuilder::new(&app, "toast", WebviewUrl::App("toast.html".into()))
            .title("Armonia")
            .inner_size(W, H)
            .decorations(false)
            .transparent(true)
            .shadow(false)
            .resizable(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .focused(false)
            .focusable(false)
            .visible(false)
            .additional_browser_args(crate::BROWSER_ARGS)
            .build()
            .map_err(|e| e.to_string())?,
    };
    if fresh {
        // La prima volta si aspetta che la pagina sia pronta.
        tokio::time::sleep(Duration::from_millis(600)).await;
    }
    place(&app, &win);
    let js = format!("window.armoniaToast && window.armoniaToast({})", serde_json::to_string(&toast).map_err(|e| e.to_string())?);
    win.eval(&js).map_err(|e| e.to_string())?;
    let _ = win.show();
    tokio::time::sleep(Duration::from_millis(4500)).await;
    if SEQ.load(Ordering::SeqCst) == seq {
        let _ = win.eval("window.armoniaToastHide && window.armoniaToastHide()");
        tokio::time::sleep(Duration::from_millis(250)).await;
        if SEQ.load(Ordering::SeqCst) == seq {
            let _ = win.hide();
        }
    }
    Ok(())
}

/// Clic sull'avviso: riporta in primo piano la finestra di Armonia.
#[tauri::command]
pub fn toast_click(app: AppHandle) {
    SEQ.fetch_add(1, Ordering::SeqCst);
    if let Some(t) = app.get_webview_window("toast") {
        let _ = t.hide();
    }
    if let Some(m) = app.get_webview_window("main") {
        let _ = m.unminimize();
        let _ = m.show();
        let _ = m.set_focus();
    }
}
