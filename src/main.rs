#![windows_subsystem = "windows"]

mod games;
mod keys;
mod native;

use games::{Binding, Config, Focus, Targets};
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
    config: Config,
    targets: Targets,
    matched: Option<(Focus, String)>,
}

#[derive(Serialize)]
struct Status {
    active: bool,
    count: u64,
    game: Option<String>,
    config: Option<Config>,
}

impl Guard {
    fn active(&self) -> bool {
        self.worker.as_ref().is_some_and(Worker::active)
    }

    fn status(&self, restore: bool) -> Status {
        Status {
            active: self.active(),
            count: self
                .worker
                .as_ref()
                .map_or(0, |w| w.controls.count.load(Ordering::Relaxed)),
            game: self
                .matched
                .as_ref()
                .filter(|_| self.active())
                .map(|(_, name)| name.clone()),
            config: (restore && self.active()).then(|| self.config.clone()),
        }
    }

    fn refresh(&mut self, foreground: Option<(Focus, String)>) {
        if !self.config.automatic || !self.active() {
            return;
        }
        let hit = foreground.and_then(|(focus, path)| {
            self.targets
                .get(&path)
                .map(|(name, rules)| (focus, name, rules))
        });
        let next = hit.map(|(f, name, _)| (f, name.clone()));
        if self.matched != next {
            let binding = hit.map(|(f, _, rules)| Binding {
                focus: Some(f),
                rules: *rules,
            });
            *self
                .worker
                .as_ref()
                .unwrap()
                .controls
                .binding
                .write()
                .unwrap() = binding;
            self.matched = next;
        }
    }

    fn tray_label(&self) -> String {
        if !self.active() {
            return "未开启".into();
        }
        if !self.config.automatic {
            return "全局保护中".into();
        }
        self.matched
            .as_ref()
            .map_or_else(|| "等待游戏".into(), |(_, name)| format!("保护中 · {name}"))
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
fn status(state: State<'_, Shared>, restore: Option<bool>) -> Status {
    state.lock().unwrap().status(restore.unwrap_or(false))
}

#[tauri::command]
fn protect(state: State<'_, Shared>, config: Config, start: bool) -> Result<Status, String> {
    let (targets, binding) = if config.automatic {
        (config.targets()?, None)
    } else {
        (
            Targets::new(),
            Some(Binding {
                focus: None,
                rules: keys::compile(&config.selected)?,
            }),
        )
    };
    let mut guard = state.lock().unwrap();
    if let Some(w) = guard.worker.as_ref().filter(|w| w.active()) {
        *w.controls.binding.write().unwrap() = binding;
    } else if start {
        guard.worker = Some(Worker::start(binding)?);
    } else {
        return Ok(guard.status(false));
    }
    guard.matched = None;
    guard.config = config;
    guard.targets = targets;
    Ok(guard.status(false))
}

#[tauri::command]
fn stop(state: State<'_, Shared>) -> Result<Status, String> {
    let guard = state.lock().unwrap();
    guard.stop()?;
    Ok(guard.status(false))
}

// Runs independently of WebView timer throttling when KeyGuard is minimized.
fn watch(app: AppHandle, label: MenuItem<tauri::Wry>) {
    let state = app.state::<Shared>();
    let mut previous = String::new();
    loop {
        let monitoring = {
            let guard = state.lock().unwrap();
            guard.active() && guard.config.automatic
        };
        let foreground = monitoring.then(games::foreground).flatten();
        let message = {
            let mut guard = state.lock().unwrap();
            if monitoring {
                guard.refresh(foreground);
            }
            guard.tray_label()
        };
        if message != previous {
            let _ = label.set_text(&message);
            if let Some(tray) = app.tray_by_id("guard") {
                let _ = tray.set_tooltip(Some(format!("KeyGuard · {message}")));
            }
            previous = message;
        }
        std::thread::sleep(std::time::Duration::from_millis(if monitoring {
            120
        } else {
            300
        }));
    }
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
        .invoke_handler(tauri::generate_handler![
            status,
            protect,
            stop,
            scan,
            games::running_apps,
            games::browse_exe
        ])
        .setup(|app| {
            let open = MenuItem::with_id(app, "open", "打开 KeyGuard", true, None::<&str>)?;
            let disable = MenuItem::with_id(app, "stop", "立即解除保护", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "退出", true, None::<&str>)?;
            let label = MenuItem::with_id(app, "state", "未开启", false, None::<&str>)?;
            let menu = Menu::with_items(app, &[&label, &open, &disable, &quit])?;
            TrayIconBuilder::with_id("guard")
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("KeyGuard · 快捷键防误触")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_tray_icon_event(|tray, e| {
                    if matches!(
                        e,
                        TrayIconEvent::Click {
                            button: tauri::tray::MouseButton::Left,
                            ..
                        }
                    ) {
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
            let handle = app.handle().clone();
            std::thread::Builder::new()
                .name("keyguard-focus".into())
                .spawn(move || watch(handle, label))?;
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
