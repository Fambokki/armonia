// Integrazione con Windows: controlli multimediali di sistema (tasti della tastiera, riquadro del volume,
// schermata di blocco), pulsanti nella miniatura della barra delle applicazioni e avanzamento sull'icona.
use serde::Deserialize;
use tauri::window::{ProgressBarState, ProgressBarStatus};
use tauri::WebviewWindow;

#[derive(Deserialize, Clone, Debug)]
#[allow(dead_code)]
pub struct PlayerState {
    title: String,
    artist: String,
    album: Option<String>,
    artwork: Option<String>,
    playing: bool,
    progress: f64,
    position: Option<f64>,
    duration: Option<f64>,
}

/// Chiamato dall'interfaccia quando cambia qualcosa e ogni pochi secondi durante l'ascolto.
/// Senza "async": Tauri lo esegue sul thread principale, dove vivono gli oggetti di Windows.
#[tauri::command]
pub fn player_state(window: WebviewWindow, mut state: PlayerState) {
    // Copertina presa da un file audio: Windows la legge dal disco.
    if let Some(rel) = state.artwork.as_deref().filter(|a| a.starts_with("covers/")) {
        use tauri::Manager;
        state.artwork = window
            .app_handle()
            .path()
            .app_data_dir()
            .ok()
            .and_then(|d| crate::files::resolve(&d, rel))
            .map(|p| format!("file:///{}", p.to_string_lossy().replace('\\', "/")));
    }
    let title = if state.title.is_empty() { "Armonia".to_string() } else { format!("{} · {} — Armonia", state.title, state.artist) };
    if window.title().ok().as_deref() != Some(title.as_str()) {
        let _ = window.set_title(&title);
    }
    let bar = if state.playing && state.progress >= 0.0 {
        ProgressBarState { status: Some(ProgressBarStatus::Normal), progress: Some((state.progress * 100.0).clamp(0.0, 100.0) as u64) }
    } else {
        ProgressBarState { status: Some(ProgressBarStatus::None), progress: None }
    };
    let _ = window.set_progress_bar(bar);
    #[cfg(windows)]
    win::update(&window, &state);
}

pub fn init(window: &WebviewWindow) {
    #[cfg(windows)]
    win::init(window);
    #[cfg(not(windows))]
    let _ = window;
}

#[cfg(windows)]
mod win {
    use super::PlayerState;
    use souvlaki::{MediaControlEvent, MediaControls, MediaMetadata, MediaPlayback, MediaPosition, PlatformConfig};
    use std::cell::RefCell;
    use std::time::Duration;
    use tauri::{AppHandle, Emitter, Manager, WebviewWindow};
    use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_INPROC_SERVER};
    use windows::Win32::UI::Shell::{
        DefSubclassProc, ITaskbarList3, SetWindowSubclass, TaskbarList, THBF_ENABLED, THBN_CLICKED, THB_FLAGS, THB_ICON,
        THB_TOOLTIP, THUMBBUTTON,
    };
    use windows::Win32::UI::WindowsAndMessaging::{CreateIconFromResourceEx, HICON, LR_DEFAULTCOLOR, WM_COMMAND};

    const ICON_PREV: &[u8] = include_bytes!("../assets/thumbar/prev.png");
    const ICON_PLAY: &[u8] = include_bytes!("../assets/thumbar/play.png");
    const ICON_PAUSE: &[u8] = include_bytes!("../assets/thumbar/pause.png");
    const ICON_NEXT: &[u8] = include_bytes!("../assets/thumbar/next.png");

    #[derive(Default)]
    struct Native {
        hwnd: Option<HWND>,
        smtc: Option<MediaControls>,
        taskbar: Option<ITaskbarList3>,
        icons: Vec<HICON>,
        thumbs_added: bool,
        playing: Option<bool>,
        track: String,
    }

    thread_local! {
        static NATIVE: RefCell<Native> = RefCell::new(Native::default());
    }

    fn emit(app: &AppHandle, cmd: &str) {
        let _ = app.emit_to("main", "media", cmd);
    }

    pub fn init(window: &WebviewWindow) {
        let Ok(hwnd) = window.hwnd() else { return };
        let app = window.app_handle().clone();

        // Controlli multimediali di Windows
        let smtc = MediaControls::new(PlatformConfig { display_name: "Armonia", dbus_name: "armonia", hwnd: Some(hwnd.0) })
            .ok()
            .and_then(|mut c| {
                let app = app.clone();
                c.attach(move |e: MediaControlEvent| match e {
                    MediaControlEvent::Play => emit(&app, "play"),
                    MediaControlEvent::Pause => emit(&app, "pause"),
                    MediaControlEvent::Toggle => emit(&app, "toggle"),
                    MediaControlEvent::Next => emit(&app, "next"),
                    MediaControlEvent::Previous => emit(&app, "previous"),
                    MediaControlEvent::Stop => emit(&app, "pause"),
                    MediaControlEvent::SetPosition(MediaPosition(d)) => {
                        let _ = app.emit_to("main", "media-seek", d.as_secs_f64());
                    }
                    _ => {}
                })
                .ok()?;
                Some(c)
            });

        // Clic sui pulsanti della miniatura: arrivano come WM_COMMAND alla finestra.
        let data = Box::into_raw(Box::new(app)) as usize;
        unsafe {
            let _ = SetWindowSubclass(hwnd, Some(subclass), 0xA4A0, data);
        }

        let icons = [ICON_PREV, ICON_PLAY, ICON_PAUSE, ICON_NEXT]
            .iter()
            .map(|b| unsafe { CreateIconFromResourceEx(b, true, 0x0003_0000, 32, 32, LR_DEFAULTCOLOR).unwrap_or(HICON(std::ptr::null_mut())) })
            .collect();
        let taskbar: Option<ITaskbarList3> = unsafe { CoCreateInstance(&TaskbarList, None::<&windows::core::IUnknown>, CLSCTX_INPROC_SERVER).ok() };
        if let Some(t) = &taskbar {
            unsafe {
                let _ = t.HrInit();
            }
        }

        NATIVE.with(|n| {
            let mut n = n.borrow_mut();
            n.hwnd = Some(hwnd);
            n.smtc = smtc;
            n.taskbar = taskbar;
            n.icons = icons;
        });
    }

    unsafe extern "system" fn subclass(hwnd: HWND, msg: u32, wp: WPARAM, lp: LPARAM, _id: usize, data: usize) -> LRESULT {
        if msg == WM_COMMAND && ((wp.0 >> 16) & 0xffff) as u32 == THBN_CLICKED {
            let app = unsafe { &*(data as *const AppHandle) };
            match wp.0 & 0xffff {
                1 => emit(app, "previous"),
                2 => emit(app, "toggle"),
                3 => emit(app, "next"),
                _ => {}
            }
            return LRESULT(0);
        }
        unsafe { DefSubclassProc(hwnd, msg, wp, lp) }
    }

    fn tip(s: &str) -> [u16; 260] {
        let mut out = [0u16; 260];
        for (i, c) in s.encode_utf16().take(259).enumerate() {
            out[i] = c;
        }
        out
    }

    fn button(id: u32, icon: HICON, text: &str) -> THUMBBUTTON {
        THUMBBUTTON {
            dwMask: THB_ICON | THB_TOOLTIP | THB_FLAGS,
            iId: id,
            iBitmap: 0,
            hIcon: icon,
            szTip: tip(text),
            dwFlags: THBF_ENABLED,
        }
    }

    pub fn update(_window: &WebviewWindow, s: &PlayerState) {
        NATIVE.with(|n| {
            let mut n = n.borrow_mut();

            // Pulsanti nella miniatura: si aggiungono una volta, poi si cambia solo play/pausa.
            if let (Some(hwnd), Some(tb), 4) = (n.hwnd, n.taskbar.clone(), n.icons.len()) {
                let toggle = if s.playing { button(2, n.icons[2], "Pausa") } else { button(2, n.icons[1], "Riproduci") };
                if !n.thumbs_added {
                    let all = [button(1, n.icons[0], "Precedente"), toggle, button(3, n.icons[3], "Successivo")];
                    if unsafe { tb.ThumbBarAddButtons(hwnd, &all) }.is_ok() {
                        n.thumbs_added = true;
                        n.playing = Some(s.playing);
                    }
                } else if n.playing != Some(s.playing) {
                    let _ = unsafe { tb.ThumbBarUpdateButtons(hwnd, &[toggle]) };
                    n.playing = Some(s.playing);
                }
            }

            // Riquadro multimediale di Windows
            let key = format!("{}\u{1}{}", s.title, s.artist);
            let changed = key != n.track;
            if let Some(smtc) = n.smtc.as_mut() {
                if s.title.is_empty() {
                    let _ = smtc.set_playback(MediaPlayback::Stopped);
                } else {
                    if changed {
                        let _ = smtc.set_metadata(MediaMetadata {
                            title: Some(&s.title),
                            artist: Some(&s.artist),
                            album: s.album.as_deref(),
                            cover_url: s.artwork.as_deref(),
                            duration: s.duration.filter(|d| *d > 0.0).map(Duration::from_secs_f64),
                        });
                    }
                    let progress = s.position.filter(|p| *p >= 0.0).map(|p| MediaPosition(Duration::from_secs_f64(p)));
                    let _ = smtc.set_playback(if s.playing { MediaPlayback::Playing { progress } } else { MediaPlayback::Paused { progress } });
                }
            }
            n.track = key;
        });
    }
}
