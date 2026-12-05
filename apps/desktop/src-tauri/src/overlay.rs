//! Overlay : petite fenêtre transparente, sans bordure et toujours au premier plan, posée par-dessus une vidéo
//! (YouTube, une série…) pour rouler sans regarder le jeu. Elle affiche `overlay.html` (apps/client/src/overlay/),
//! que la fenêtre du jeu nourrit ~4 fois par seconde (`overlay_push` → événement `overlay:state`).
//!
//! Verrou : la fenêtre laisse passer les clics à la vidéo (`set_ignore_cursor_events`). Pour pouvoir la
//! déverrouiller, un fil surveille la souris et ne rend la main à la fenêtre que lorsque le pointeur passe sur le
//! petit cadenas du coin haut droit (`LOCK_HOT_PX`).
//!
//! Position et taille sont gardées dans `overlay.json` du dossier de données.

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};

use crate::error::{io_error, AppResult};

const LABEL: &str = "overlay";
/// Zone sensible du cadenas (px logiques, coin haut droit) quand la fenêtre est verrouillée.
const LOCK_HOT_PX: f64 = 44.0;

/// Verrou en cours (le fil de surveillance s'arrête quand il repasse à faux).
#[derive(Default, Clone)]
pub struct OverlayState {
    locked: Arc<AtomicBool>,
}

#[derive(Serialize, Deserialize, Clone, Copy)]
struct Bounds {
    x: i32,
    y: i32,
    w: u32,
    h: u32,
}

fn bounds_file() -> Option<PathBuf> {
    crate::storage::app_local_dir().map(|d| d.join("overlay.json"))
}

fn load_bounds() -> Option<Bounds> {
    serde_json::from_str(&std::fs::read_to_string(bounds_file()?).ok()?).ok()
}

fn save_bounds(w: &WebviewWindow) {
    let (Ok(p), Ok(s)) = (w.outer_position(), w.inner_size()) else { return };
    if s.width < 100 || s.height < 40 {
        return;
    }
    let b = Bounds { x: p.x, y: p.y, w: s.width, h: s.height };
    if let (Some(f), Ok(json)) = (bounds_file(), serde_json::to_string(&b)) {
        let _ = std::fs::write(f, json);
    }
}

/// Position gardée seulement si un coin de la fenêtre tombe encore sur un écran (écran débranché depuis).
fn on_some_monitor(app: &AppHandle, b: &Bounds) -> bool {
    let Ok(monitors) = app.available_monitors() else { return false };
    monitors.iter().any(|m| {
        let (p, s) = (m.position(), m.size());
        b.x + 40 >= p.x && b.y >= p.y && b.x + 40 < p.x + s.width as i32 && b.y + 20 < p.y + s.height as i32
    })
}

/// Ouvre l'overlay (ou le ramène devant). `width`/`height` : taille logique voulue au premier lancement
/// (compacte ou étendue) ; ensuite la dernière taille est reprise. Commande asynchrone : sous Windows, créer une
/// fenêtre depuis une commande synchrone peut bloquer.
#[tauri::command]
pub async fn overlay_open(app: AppHandle, width: f64, height: f64) -> AppResult<()> {
    if let Some(w) = app.get_webview_window(LABEL) {
        let _ = w.show();
        let _ = w.unminimize();
        return Ok(());
    }
    // Même environnement WebView2 que la fenêtre du jeu : les options du navigateur doivent être identiques.
    let args = app.config().app.windows.first().and_then(|c| c.additional_browser_args.clone());
    let mut b = WebviewWindowBuilder::new(&app, LABEL, WebviewUrl::App("overlay.html".into()))
        .title("Allez Robert ! — overlay")
        .transparent(true)
        .decorations(false)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(true)
        .focused(false)
        .min_inner_size(240.0, 60.0)
        .inner_size(width.clamp(240.0, 1600.0), height.clamp(60.0, 1200.0));
    if let Some(a) = args.as_deref() {
        b = b.additional_browser_args(a);
    }
    let saved = load_bounds().filter(|s| on_some_monitor(&app, s));
    if saved.is_none() {
        // Premier lancement : en haut à droite de l'écran principal.
        if let Ok(Some(m)) = app.primary_monitor() {
            let k = m.scale_factor();
            let x = (m.position().x as f64 + m.size().width as f64 - (width + 32.0) * k) / k;
            let y = (m.position().y as f64 + 32.0 * k) / k;
            b = b.position(x, y);
        }
    }
    let w = b.build().map_err(|e| io_error("Ouverture de l'overlay", e))?;
    if let Some(s) = saved {
        let _ = w.set_position(PhysicalPosition::new(s.x, s.y));
        let _ = w.set_size(PhysicalSize::new(s.w, s.h));
    }
    let state = app.state::<OverlayState>().inner().clone();
    let win = w.clone();
    w.on_window_event(move |e| match e {
        WindowEvent::CloseRequested { .. } | WindowEvent::Destroyed => {
            state.locked.store(false, Ordering::SeqCst);
            save_bounds(&win);
        }
        WindowEvent::Moved(_) | WindowEvent::Resized(_) => save_bounds(&win),
        _ => {}
    });
    Ok(())
}

/// Ferme l'overlay (sans effet s'il n'est pas ouvert).
#[tauri::command]
pub fn overlay_close(app: AppHandle) {
    if let Some(w) = app.get_webview_window(LABEL) {
        app.state::<OverlayState>().locked.store(false, Ordering::SeqCst);
        save_bounds(&w);
        let _ = w.close();
    }
}

/// Overlay ouvert ?
#[tauri::command]
pub fn overlay_is_open(app: AppHandle) -> bool {
    app.get_webview_window(LABEL).is_some()
}

/// État vu du jeu (et de l'appli compagnon) : ouvert, verrouillé.
#[derive(Serialize)]
pub struct OverlayStatus {
    open: bool,
    locked: bool,
}

#[tauri::command]
pub fn overlay_status(app: AppHandle) -> OverlayStatus {
    let open = app.get_webview_window(LABEL).is_some();
    OverlayStatus { open, locked: open && app.state::<OverlayState>().locked.load(Ordering::SeqCst) }
}

/// Pilotage depuis l'appli compagnon : `lock` bascule le verrou ici ; `mode` (compacte/étendue) et `alpha`
/// (transparence) sont relayés à la page de l'overlay (`overlay:cmd`), qui garde ces réglages.
#[tauri::command]
pub fn overlay_command(app: AppHandle, act: String) -> AppResult<()> {
    if app.get_webview_window(LABEL).is_none() {
        return Ok(());
    }
    if act == "lock" {
        let on = !app.state::<OverlayState>().locked.load(Ordering::SeqCst);
        return overlay_lock(app, on);
    }
    let _ = app.emit_to(LABEL, "overlay:cmd", act);
    Ok(())
}

/// La fenêtre overlay n'a pas le parcours du HUD (ouverte ou rechargée en cours de sortie) : le jeu le renvoie.
#[tauri::command]
pub fn overlay_need_hud(app: AppHandle) {
    let _ = app.emit_to("main", "overlay:need-hud", ());
}

/// Données de la sortie, relayées telles quelles à l'overlay (forme : `OverlayState` de apps/client/src/overlay).
#[tauri::command]
pub fn overlay_push(app: AppHandle, state: serde_json::Value) {
    if app.get_webview_window(LABEL).is_some() {
        let _ = app.emit_to(LABEL, "overlay:state", state);
    }
}

/// Taille logique de l'overlay (passage compacte / étendue).
#[tauri::command]
pub fn overlay_resize(app: AppHandle, width: f64, height: f64) -> AppResult<()> {
    let Some(w) = app.get_webview_window(LABEL) else { return Ok(()) };
    w.set_size(tauri::LogicalSize::new(width.clamp(240.0, 1600.0), height.clamp(60.0, 1200.0))).map_err(|e| io_error("Taille de l'overlay", e))
}

/// Ramène la fenêtre du jeu devant (bouton « Revenir au jeu » de l'overlay).
#[tauri::command]
pub fn overlay_focus_game(app: AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

/// Verrouille (les clics passent à la vidéo) ou déverrouille l'overlay.
#[tauri::command]
pub fn overlay_lock(app: AppHandle, on: bool) -> AppResult<()> {
    let Some(w) = app.get_webview_window(LABEL) else { return Ok(()) };
    let state = app.state::<OverlayState>().inner().clone();
    let was = state.locked.swap(on, Ordering::SeqCst);
    w.set_ignore_cursor_events(on).map_err(|e| io_error("Verrou de l'overlay", e))?;
    let _ = app.emit_to(LABEL, "overlay:lock", serde_json::json!({ "locked": on, "hot": false }));
    if on && !was {
        // Surveillance de la souris : sur le cadenas, la fenêtre reprend les clics ; ailleurs, elle les laisse passer.
        let app2 = app.clone();
        std::thread::spawn(move || {
            let mut hot = false;
            while state.locked.load(Ordering::SeqCst) {
                std::thread::sleep(Duration::from_millis(80));
                let Some(w) = app2.get_webview_window(LABEL) else { break };
                let (Ok(c), Ok(p), Ok(s), Ok(k)) = (w.cursor_position(), w.outer_position(), w.outer_size(), w.scale_factor()) else { continue };
                let zone = LOCK_HOT_PX * k;
                let right = p.x as f64 + s.width as f64;
                let now = c.x >= right - zone && c.x < right && c.y >= p.y as f64 && c.y < p.y as f64 + zone;
                if now != hot && state.locked.load(Ordering::SeqCst) {
                    hot = now;
                    let _ = w.set_ignore_cursor_events(!hot);
                    let _ = app2.emit_to(LABEL, "overlay:lock", serde_json::json!({ "locked": true, "hot": hot }));
                }
            }
        });
    }
    Ok(())
}
