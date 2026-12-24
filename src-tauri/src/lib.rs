use serde::Serialize;
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, LogicalSize, Manager, PhysicalPosition, PhysicalSize, WebviewWindow,
};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

#[derive(Clone, Serialize)]
struct MonitorFlashPayload {
    intensity: f32,
    color: String,
}

#[tauri::command]
fn set_always_on_top(window: WebviewWindow, enabled: bool) -> Result<(), String> {
    window.set_always_on_top(enabled).map_err(|e| e.to_string())
}

#[tauri::command]
fn set_click_through(window: WebviewWindow, enabled: bool) -> Result<(), String> {
    window
        .set_ignore_cursor_events(enabled)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn set_window_opacity(window: WebviewWindow, opacity: f64) -> Result<(), String> {
    let clamped = opacity.clamp(0.25, 1.0);

    #[cfg(windows)]
    {
        use windows_sys::Win32::UI::WindowsAndMessaging::{
            GetWindowLongPtrW, SetLayeredWindowAttributes, SetWindowLongPtrW, GWL_EXSTYLE,
            LWA_ALPHA, WS_EX_LAYERED,
        };
        let hwnd = window.hwnd().map_err(|e| e.to_string())?;
        unsafe {
            let ex_style = GetWindowLongPtrW(hwnd.0 as _, GWL_EXSTYLE);
            SetWindowLongPtrW(hwnd.0 as _, GWL_EXSTYLE, ex_style | WS_EX_LAYERED as isize);
            let alpha = (clamped * 255.0).round() as u8;
            SetLayeredWindowAttributes(hwnd.0 as _, 0, alpha, LWA_ALPHA);
        }
    }

    #[cfg(not(windows))]
    {
        let _ = (window, clamped);
    }

    Ok(())
}

#[tauri::command]
fn set_window_mode(window: WebviewWindow, mode: String) -> Result<(), String> {
    let (w, h) = match mode.as_str() {
        "mini" => (420.0, 108.0),
        "normal" => (420.0, 620.0),
        _ => (790.0, 620.0), // expanded
    };
    window
        .set_size(LogicalSize::new(w, h))
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn hide_to_tray(window: WebviewWindow) -> Result<(), String> {
    window.hide().map_err(|e| e.to_string())
}

#[tauri::command]
fn trigger_monitor_flash(app: AppHandle, intensity: f32, color: String) -> Result<(), String> {
    if let Some(overlay) = app.get_webview_window("flash-overlay") {
        // Match the monitor where the main metronome window currently lives
        if let Some(main_win) = app.get_webview_window("main") {
            if let Ok(Some(monitor)) = main_win.current_monitor() {
                let pos = monitor.position();
                let size = monitor.size();
                let _ = overlay.set_position(PhysicalPosition::new(pos.x, pos.y));
                let _ = overlay.set_size(PhysicalSize::new(size.width, size.height));
            }
        }
        let _ = overlay.set_ignore_cursor_events(true);
        let _ = overlay.set_always_on_top(true);
        if !overlay.is_visible().unwrap_or(false) {
            let _ = overlay.show();
        }
        let _ = overlay.emit("monitor-flash", MonitorFlashPayload { intensity, color });
    }
    Ok(())
}

fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let play_item = MenuItem::with_id(app, "tray_play", "Play / Pause", true, None::<&str>)?;
    let aot_item = MenuItem::with_id(app, "tray_aot", "Toggle Always on Top", true, None::<&str>)?;
    let ghost_item = MenuItem::with_id(
        app,
        "tray_exit_ghost",
        "Exit Click-Through Ghost Mode",
        true,
        None::<&str>,
    )?;
    let show_item = MenuItem::with_id(app, "tray_show", "Show / Hide", true, None::<&str>)?;
    let quit_item = MenuItem::with_id(app, "tray_quit", "Quit", true, None::<&str>)?;

    let menu = Menu::with_items(
        app,
        &[&play_item, &aot_item, &ghost_item, &show_item, &quit_item],
    )?;

    let mut builder = TrayIconBuilder::new()
        .menu(&menu)
        .tooltip("Floatable Metronome")
        .on_menu_event(|app, event| match event.id.as_ref() {
            "tray_play" => {
                let _ = app.emit("hotkey-toggle-play", ());
            }
            "tray_aot" => {
                let _ = app.emit("tray-toggle-aot", ());
            }
            "tray_exit_ghost" => {
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.set_ignore_cursor_events(false);
                }
                let _ = app.emit("hotkey-toggle-ghost", ());
            }
            "tray_show" => {
                if let Some(win) = app.get_webview_window("main") {
                    if win.is_visible().unwrap_or(false) {
                        let _ = win.hide();
                    } else {
                        let _ = win.show();
                        let _ = win.set_focus();
                    }
                }
            }
            "tray_quit" => {
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                let app = tray.app_handle();
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.show();
                    let _ = win.set_focus();
                }
            }
        });

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }

    builder.build(app)?;
    Ok(())
}

fn setup_global_hotkeys(app: &AppHandle) {
    let mods = Modifiers::CONTROL | Modifiers::ALT;
    let sc_play = Shortcut::new(Some(mods), Code::Space);
    let sc_tap = Shortcut::new(Some(mods), Code::KeyT);
    let sc_up = Shortcut::new(Some(mods), Code::ArrowUp);
    let sc_down = Shortcut::new(Some(mods), Code::ArrowDown);
    let sc_ghost = Shortcut::new(Some(mods), Code::KeyG);
    let sc_mini = Shortcut::new(Some(mods), Code::KeyM);

    let shortcuts = [sc_play, sc_tap, sc_up, sc_down, sc_ghost, sc_mini];
    let gs = app.global_shortcut();

    for sc in shortcuts {
        let _ = gs.on_shortcut(sc, move |app_handle, shortcut, event| {
            if event.state() != ShortcutState::Pressed {
                return;
            }
            if shortcut == &sc_play {
                let _ = app_handle.emit("hotkey-toggle-play", ());
            } else if shortcut == &sc_tap {
                let _ = app_handle.emit("hotkey-tap-tempo", ());
            } else if shortcut == &sc_up {
                let _ = app_handle.emit("hotkey-bpm-delta", 1);
            } else if shortcut == &sc_down {
                let _ = app_handle.emit("hotkey-bpm-delta", -1);
            } else if shortcut == &sc_ghost {
                let _ = app_handle.emit("hotkey-toggle-ghost", ());
            } else if shortcut == &sc_mini {
                let _ = app_handle.emit("hotkey-toggle-mini", ());
            }
        });
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .setup(|app| {
            if let Some(overlay) = app.get_webview_window("flash-overlay") {
                let _ = overlay.set_ignore_cursor_events(true);
            }
            let _ = setup_tray(app.handle());
            setup_global_hotkeys(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            set_always_on_top,
            set_click_through,
            set_window_opacity,
            set_window_mode,
            hide_to_tray,
            trigger_monitor_flash
        ])
        .run(tauri::generate_context!())
        .expect("error while running Floatable Metronome");
}
