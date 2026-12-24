use serde::{Deserialize, Serialize};
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, PhysicalPosition, PhysicalSize, WebviewWindow,
};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

const GITHUB_LATEST_RELEASE_API: &str =
    "https://api.github.com/repos/JuvenZhuZJ/Floatable-Metronome/releases/latest";

#[derive(Clone, Serialize)]
struct MonitorFlashPayload {
    intensity: f32,
    color: String,
}

#[derive(Clone, Serialize)]
struct UpdateCheckResult {
    current_version: String,
    latest_version: String,
    has_update: bool,
    download_url: Option<String>,
    asset_name: Option<String>,
    release_url: Option<String>,
    notes: String,
}

#[derive(Clone, Serialize)]
struct UpdateStatusPayload {
    stage: String,
    message: String,
}

#[derive(Deserialize)]
struct GitHubRelease {
    tag_name: String,
    html_url: String,
    body: Option<String>,
    assets: Vec<GitHubAsset>,
}

#[derive(Deserialize)]
struct GitHubAsset {
    name: String,
    browser_download_url: String,
}

fn parse_semver(v: &str) -> (u64, u64, u64) {
    let trimmed = v.trim().trim_start_matches(['v', 'V']);
    let core = trimmed.split(['-', '+']).next().unwrap_or(trimmed);
    let mut parts = core.split('.').map(|p| p.parse::<u64>().unwrap_or(0));
    (
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
        parts.next().unwrap_or(0),
    )
}

#[tauri::command]
fn get_app_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

#[tauri::command]
fn check_for_update() -> Result<UpdateCheckResult, String> {
    let current_version = env!("CARGO_PKG_VERSION").to_string();
    let client = reqwest::blocking::Client::builder()
        .user_agent("Floatable-Metronome-Updater")
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))?;

    let resp = client
        .get(GITHUB_LATEST_RELEASE_API)
        .send()
        .map_err(|e| format!("Failed to reach GitHub: {e}"))?;

    if resp.status().as_u16() == 404 {
        return Ok(UpdateCheckResult {
            current_version: current_version.clone(),
            latest_version: current_version,
            has_update: false,
            download_url: None,
            asset_name: None,
            release_url: Some(
                "https://github.com/JuvenZhuZJ/Floatable-Metronome/releases".to_string(),
            ),
            notes: "No releases published yet.".to_string(),
        });
    }

    if !resp.status().is_success() {
        return Err(format!("GitHub API returned HTTP {}", resp.status()));
    }

    let release: GitHubRelease = resp
        .json()
        .map_err(|e| format!("Failed to parse release info: {e}"))?;

    let latest_clean = release.tag_name.trim().trim_start_matches(['v', 'V']).to_string();
    let has_update = parse_semver(&latest_clean) > parse_semver(&current_version);

    // Prefer portable .exe for seamless in-place self-swap, fallback to NSIS setup.exe
    let chosen_asset = release
        .assets
        .iter()
        .find(|a| a.name.eq_ignore_ascii_case("floatable-metronome.exe"))
        .or_else(|| {
            release
                .assets
                .iter()
                .find(|a| a.name.to_ascii_lowercase().ends_with("-setup.exe"))
        })
        .or_else(|| {
            release
                .assets
                .iter()
                .find(|a| a.name.to_ascii_lowercase().ends_with(".exe"))
        });

    Ok(UpdateCheckResult {
        current_version,
        latest_version: latest_clean,
        has_update,
        download_url: chosen_asset.map(|a| a.browser_download_url.clone()),
        asset_name: chosen_asset.map(|a| a.name.clone()),
        release_url: Some(release.html_url),
        notes: release.body.unwrap_or_default(),
    })
}

#[tauri::command]
fn install_update(app: AppHandle, download_url: String, asset_name: String) -> Result<(), String> {
    let _ = app.emit(
        "update-status",
        UpdateStatusPayload {
            stage: "downloading".into(),
            message: format!("Downloading {asset_name}..."),
        },
    );

    let client = reqwest::blocking::Client::builder()
        .user_agent("Floatable-Metronome-Updater")
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))?;

    let bytes = client
        .get(&download_url)
        .send()
        .map_err(|e| format!("Download failed: {e}"))?
        .error_for_status()
        .map_err(|e| format!("Download HTTP error: {e}"))?
        .bytes()
        .map_err(|e| format!("Failed reading update bytes: {e}"))?;

    let temp_dir = std::env::temp_dir().join("floatable-metronome-update");
    std::fs::create_dir_all(&temp_dir).map_err(|e| format!("Failed creating temp dir: {e}"))?;
    let downloaded_path = temp_dir.join(&asset_name);
    std::fs::write(&downloaded_path, &bytes)
        .map_err(|e| format!("Failed saving update file: {e}"))?;

    let _ = app.emit(
        "update-status",
        UpdateStatusPayload {
            stage: "installing".into(),
            message: "Installing update and restarting...".into(),
        },
    );

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        use std::process::Command;

        const CREATE_NO_WINDOW: u32 = 0x08000000;
        let lower_name = asset_name.to_ascii_lowercase();

        if lower_name.ends_with("-setup.exe") {
            // Silent NSIS installer replaces the app and relaunches
            Command::new(&downloaded_path)
                .arg("/S")
                .creation_flags(CREATE_NO_WINDOW)
                .spawn()
                .map_err(|e| format!("Failed to launch installer: {e}"))?;
        } else {
            // Portable .exe self-swap via transient batch helper
            let current_exe =
                std::env::current_exe().map_err(|e| format!("Cannot locate current exe: {e}"))?;
            let script_path = temp_dir.join("apply-update.cmd");
            let script = format!(
                "@echo off\r\n\
                 ping 127.0.0.1 -n 3 > nul\r\n\
                 copy /Y \"{src}\" \"{dst}\" > nul\r\n\
                 start \"\" \"{dst}\"\r\n\
                 del /F /Q \"{src}\" > nul 2>&1\r\n\
                 del /F /Q \"%~f0\" > nul 2>&1\r\n",
                src = downloaded_path.display(),
                dst = current_exe.display()
            );
            std::fs::write(&script_path, script)
                .map_err(|e| format!("Failed writing updater script: {e}"))?;

            Command::new("cmd")
                .args(["/C", &script_path.to_string_lossy()])
                .creation_flags(CREATE_NO_WINDOW)
                .spawn()
                .map_err(|e| format!("Failed to spawn updater script: {e}"))?;
        }

        app.exit(0);
        Ok(())
    }

    #[cfg(not(windows))]
    {
        let _ = downloaded_path;
        Err("In-place Windows update installation is only supported on Windows.".to_string())
    }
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
    let (logical_w, logical_h): (f64, f64) = match mode.as_str() {
        "mini" => (440.0, 114.0),
        "normal" => (440.0, 630.0),
        _ => (820.0, 630.0), // expanded
    };

    let scale = window.scale_factor().unwrap_or(1.0);
    let target_w = (logical_w * scale).round() as u32;
    let target_h = (logical_h * scale).round() as u32;

    window
        .set_size(PhysicalSize::new(target_w, target_h))
        .map_err(|e| e.to_string())?;

    // On Windows with decorations:false + resizable:true, SetWindowPos can include
    // invisible Win32 resize borders in the requested size, shrinking the inner WebView2
    // client area and clipping the UI. Compensate by the exact deficit if inner_size < target.
    if let Ok(actual) = window.inner_size() {
        let deficit_w = target_w.saturating_sub(actual.width);
        let deficit_h = target_h.saturating_sub(actual.height);
        if deficit_w > 0 || deficit_h > 0 {
            let _ = window.set_size(PhysicalSize::new(
                target_w + deficit_w,
                target_h + deficit_h,
            ));
        }
    }

    Ok(())
}

#[tauri::command]
fn hide_to_tray(window: WebviewWindow) -> Result<(), String> {
    window.hide().map_err(|e| e.to_string())
}

#[tauri::command]
fn quit_app(app: AppHandle) {
    app.exit(0);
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
    let update_item =
        MenuItem::with_id(app, "tray_update", "Check for Updates", true, None::<&str>)?;
    let show_item = MenuItem::with_id(app, "tray_show", "Show / Hide", true, None::<&str>)?;
    let quit_item = MenuItem::with_id(app, "tray_quit", "Quit", true, None::<&str>)?;

    let menu = Menu::with_items(
        app,
        &[
            &play_item,
            &aot_item,
            &ghost_item,
            &update_item,
            &show_item,
            &quit_item,
        ],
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
            "tray_update" => {
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.show();
                    let _ = win.set_focus();
                }
                let _ = app.emit("tray-check-update", ());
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
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.show();
                let _ = win.unminimize();
                let _ = win.set_focus();
            }
        }))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .on_window_event(|window, event| {
            if window.label() == "main" {
                if let tauri::WindowEvent::CloseRequested { .. } = event {
                    window.app_handle().exit(0);
                }
            }
        })
        .setup(|app| {
            if let Some(overlay) = app.get_webview_window("flash-overlay") {
                let _ = overlay.set_ignore_cursor_events(true);
            }
            let _ = setup_tray(app.handle());
            setup_global_hotkeys(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_app_version,
            check_for_update,
            install_update,
            set_always_on_top,
            set_click_through,
            set_window_opacity,
            set_window_mode,
            hide_to_tray,
            quit_app,
            trigger_monitor_flash
        ])
        .run(tauri::generate_context!())
        .expect("error while running Floatable Metronome");
}
