#![windows_subsystem = "windows"]

mod keys;
mod native;

use keys::Chord;
use native::Worker;
use serde::Serialize;
use std::sync::{atomic::Ordering, Mutex};
use tauri::{
    menu::{Menu, MenuItem},
    tray::{TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, State,
};
use windows_sys::{
    w,
    Win32::{
        Foundation::{GetLastError, ERROR_ALREADY_EXISTS},
        System::Threading::CreateMutexW,
        UI::WindowsAndMessaging::{FindWindowW, SetForegroundWindow, ShowWindow, SW_RESTORE},
    },
};

#[derive(Default)]
struct Guard {
    worker: Option<Worker>,
    selected: Vec<Chord>,
}

#[derive(Serialize)]
struct Status {
    active: bool,
    count: u64,
    selected: Vec<Chord>,
}

impl Guard {
    fn status(&self) -> Status {
        Status {
            active: self.worker.as_ref().is_some_and(Worker::active),
            count: self
                .worker
                .as_ref()
                .map_or(0, |w| w.controls.count.load(Ordering::Relaxed)),
            selected: self.selected.clone(),
        }
    }

    fn stop(&self) -> Result<(), String> {
        if let Some(worker) = &self.worker {
            worker.stop()?;
        }
        Ok(())
    }
}

type Shared = Mutex<Guard>;

#[tauri::command]
fn status(state: State<'_, Shared>) -> Status {
    state.lock().unwrap().status()
}

#[tauri::command]
fn protect(state: State<'_, Shared>, selected: Vec<Chord>, start: bool) -> Result<Status, String> {
    let rules = keys::compile(&selected)?;
    let mut guard = state.lock().unwrap();
    if let Some(w) = guard.worker.as_ref().filter(|w| w.active()) {
        *w.controls.rules.write().unwrap() = rules;
    } else if start {
        guard.worker = Some(Worker::start(rules)?);
    } else {
        return Ok(guard.status());
    }
    guard.selected = selected;
    Ok(guard.status())
}

#[tauri::command]
fn stop(state: State<'_, Shared>) -> Result<Status, String> {
    let guard = state.lock().unwrap();
    guard.stop()?;
    Ok(guard.status())
}

#[tauri::command]
async fn scan() -> Result<native::Scan, String> {
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let _ = tx.send(native::probe());
    });
    tauri::async_runtime::spawn_blocking(move || rx.recv())
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())?
}

fn show(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn main() {
    // A second independent hook would make the on/off switch misleading.
    unsafe {
        let instance = CreateMutexW(std::ptr::null(), 0, w!("Local\\KeyGuard.Desktop.0.1"));
        if instance.is_null() {
            return;
        }
        if GetLastError() == ERROR_ALREADY_EXISTS {
            let hwnd = FindWindowW(std::ptr::null(), w!("KeyGuard · 快捷键防误触"));
            if !hwnd.is_null() {
                ShowWindow(hwnd, SW_RESTORE);
                SetForegroundWindow(hwnd);
            }
            return;
        }
    }
    tauri::Builder::default()
        .manage(Shared::default())
        .invoke_handler(tauri::generate_handler![status, protect, stop, scan])
        .setup(|app| {
            let open = MenuItem::with_id(app, "open", "打开 KeyGuard", true, None::<&str>)?;
            let disable = MenuItem::with_id(app, "stop", "立即解除保护", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "退出", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open, &disable, &quit])?;
            TrayIconBuilder::new()
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("KeyGuard · 快捷键防误触")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_tray_icon_event(|tray, e| {
                    if matches!(e, TrayIconEvent::Click { .. }) {
                        show(tray.app_handle());
                    }
                })
                .on_menu_event(|app, e| match e.id.as_ref() {
                    "open" => show(app),
                    "stop" => {
                        if stop(app.state()).is_err() {
                            app.exit(1);
                        }
                    }
                    "quit" => app.exit(0),
                    _ => {}
                })
                .build(app)?;
            Ok(())
        })
        .on_window_event(|window, e| {
            if matches!(e, tauri::WindowEvent::CloseRequested { .. }) {
                window.app_handle().exit(0);
            }
        })
        .run(tauri::generate_context!())
        .expect("无法启动 KeyGuard");
}
