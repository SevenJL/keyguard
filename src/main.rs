#![windows_subsystem = "windows"]

mod capture;
mod exit_pause;
mod games;
mod gestures;
mod keys;
mod library;
mod native;
mod settings;
mod tray_extra;

use games::{Binding, Config, Focus, Targets};
use native::Worker;
use serde::Serialize;
use std::collections::BTreeSet;
use std::sync::{atomic::Ordering, Arc, Mutex};
use tauri::{
    menu::{Menu, MenuItem, Submenu},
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
    generation: u64,
    menu_generation: u64,
    worker: Option<Worker>,
    config: Config,
    targets: Targets,
    exclusions: Arc<BTreeSet<String>>,
    matched: Option<(Focus, String)>,
    suspended: BTreeSet<String>,
    until_exit: std::collections::BTreeMap<String, Arc<exit_pause::Session>>,
}

#[derive(Serialize)]
struct Status {
    active: bool,
    count: u64,
    replay_failures: u64,
    game: Option<String>,
    suspended: Vec<String>,
    until_exit: Vec<String>,
    suspended_game: Option<String>,
    config: Option<Config>,
    paused: u64,
    once: u64,
}

impl Guard {
    fn active(&self) -> bool {
        self.worker.as_ref().is_some_and(Worker::active)
    }

    fn status(&self, restore: bool) -> Status {
        Status {
            active: self.active(),
            replay_failures: self
                .worker
                .as_ref()
                .map_or(0, |w| w.controls.replay_failures.load(Ordering::Relaxed)),
            count: self
                .worker
                .as_ref()
                .map_or(0, |w| w.controls.count.load(Ordering::Relaxed)),
            game: self
                .matched
                .as_ref()
                .filter(|(_, name)| self.active() && !self.suspended.contains(name))
                .map(|(_, name)| name.clone()),
            suspended: if self.active() {
                self.suspended.iter().cloned().collect()
            } else {
                Vec::new()
            },
            suspended_game: self.suspended_game().map(String::from),
            until_exit: if self.active() {
                self.until_exit.keys().cloned().collect()
            } else {
                Vec::new()
            },
            config: (restore && self.active()).then(|| self.config.clone()),
            paused: self.paused(),
            once: self.once(),
        }
    }

    fn refresh(&mut self, foreground: Option<(Focus, String)>) {
        if !(self.config.automatic || self.config.fullscreen) || !self.active() {
            return;
        }
        let hit = foreground.and_then(|(focus, path)| {
            self.targets
                .get(&path)
                .map(|(name, rules)| (focus, name, rules))
        });
        let next = hit.map(|(f, name, _)| (f, name.clone()));
        if self.matched != next {
            if self.matched.is_some() {
                self.worker.as_ref().unwrap().controls.arm(false, None);
            }
            let binding = hit
                .filter(|(_, name, _)| !self.suspended.contains(*name))
                .map(|(f, name, rules)| Binding {
                    bucket: self
                        .config
                        .automatic
                        .then(|| self.worker.as_ref().unwrap().controls.group(name)),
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

    fn once(&self) -> u64 {
        self.worker
            .as_ref()
            .filter(|w| w.active())
            .map_or(0, |w| w.controls.once_remaining())
    }
    fn paused(&self) -> u64 {
        self.worker
            .as_ref()
            .filter(|w| w.active())
            .map_or(0, |w| w.controls.remaining())
    }

    fn tray_label(&self) -> String {
        use settings::loc;
        if !self.active() {
            return loc(["未开启", "Off", "未開啟", "オフ"]).into();
        }
        if self.once() > 0 {
            return format!(
                "{} · {}s",
                loc(["放行一次", "Allow once", "放行一次", "一度許可"]),
                self.once()
            );
        }
        if self.paused() > 0 {
            return format!(
                "{} · {}s",
                loc(["已暂停", "Paused", "已暫停", "一時停止"]),
                self.paused()
            );
        }
        if let Some(name) = self.suspended_game() {
            return format!(
                "{} · {name}",
                if self.until_exit.contains_key(name) {
                    loc([
                        "暂停至游戏退出",
                        "Paused until game exit",
                        "暫停至遊戲退出",
                        "ゲーム終了まで停止",
                    ])
                } else {
                    loc(["本轮暂停", "Paused for session", "本輪暫停", "今回のみ停止"])
                }
            );
        }
        if self.config.fullscreen {
            return if self.matched.is_some() {
                loc([
                    "全屏保护中",
                    "Protecting fullscreen",
                    "全螢幕保護中",
                    "全画面を保護中",
                ])
            } else {
                loc([
                    "等待全屏",
                    "Waiting for fullscreen",
                    "等待全螢幕",
                    "全画面待機中",
                ])
            }
            .into();
        }
        if !self.config.automatic {
            return loc([
                "全局保护中",
                "Global protection",
                "全域保護中",
                "全体を保護中",
            ])
            .into();
        }
        self.matched.as_ref().map_or_else(
            || loc(["等待游戏", "Waiting for a game", "等待遊戲", "ゲーム待機中"]).into(),
            |(_, name)| {
                format!(
                    "{} · {name}",
                    loc(["保护中", "Protecting", "保護中", "保護中"])
                )
            },
        )
    }

    fn stop(&mut self) -> Result<(), String> {
        if let Some(worker) = &self.worker {
            worker.stop()?;
        }
        self.suspended.clear();
        self.until_exit.clear();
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
    // targets() already validates game mode. Exclusions apply to fullscreen mode only.
    let exclusions = if config.automatic {
        BTreeSet::new()
    } else {
        config.validate()?
    };
    let (targets, binding) = if config.automatic {
        (config.targets()?, None)
    } else if config.fullscreen {
        (
            Targets::from([(String::new(), ("fullscreen".into(), config.rules()?))]),
            None,
        )
    } else {
        (
            Targets::new(),
            Some(Binding {
                focus: None,
                bucket: None,
                rules: config.rules()?,
            }),
        )
    };
    let mut guard = state.lock().unwrap();
    if let Some(w) = guard.worker.as_ref().filter(|w| w.active()) {
        // Invalidate held gestures while the previous rules cannot arm another
        // replay, including when switching to physical input only.
        let mut active = w.controls.binding.write().unwrap();
        w.controls.arm(false, None);
        *active = binding;
    } else if start {
        guard.worker = Some(Worker::start(binding)?);
        guard.suspended.clear();
        guard.until_exit.clear();
        guard.menu_generation = guard.menu_generation.wrapping_add(1);
    } else {
        return Ok(guard.status(false));
    }
    guard.generation = guard.generation.wrapping_add(1);
    guard.matched = None;
    guard.reconcile_profiles(&config);
    guard.config = config;
    guard.exclusions = Arc::new(exclusions);
    guard.targets = targets;
    wake();
    Ok(guard.status(false))
}

#[tauri::command]
fn stop(state: State<'_, Shared>) -> Result<Status, String> {
    capture::cancel_capture();
    let mut guard = state.lock().unwrap();
    guard.stop()?;
    wake();
    Ok(guard.status(false))
}

#[tauri::command]
fn pause(state: State<'_, Shared>, seconds: u64) -> Result<Status, String> {
    if !matches!(seconds, 0 | 10 | 30 | 60) {
        return Err("Invalid duration".into());
    }
    let guard = state.lock().unwrap();
    if let Some(w) = guard.worker.as_ref().filter(|w| w.active()) {
        w.controls.pause(seconds);
        wake();
    }
    Ok(guard.status(false))
}

#[tauri::command]
fn allow_once(
    state: State<'_, Shared>,
    enabled: bool,
    rule: Option<keys::Chord>,
) -> Result<Status, String> {
    let guard = state.lock().unwrap();
    if let Some(w) = guard.worker.as_ref().filter(|w| w.active()) {
        if rule.is_some_and(|c| !c.allowed()) {
            return Err("invalidRule".into());
        }
        w.controls.arm(enabled, rule);
    }
    wake();
    Ok(guard.status(false))
}

#[tauri::command]
async fn verify_hook(window: tauri::Window, state: State<'_, Shared>) -> Result<bool, String> {
    let controls = {
        let g = state.lock().unwrap();
        g.worker
            .as_ref()
            .filter(|w| w.active())
            .map(|w| w.controls.clone())
            .ok_or("inactive")?
    };
    let owner = window.hwnd().map_err(|e| e.to_string())?.0 as usize;
    controls
        .checking
        .compare_exchange(0, owner, Ordering::AcqRel, Ordering::Relaxed)
        .map_err(|_| "busy")?;
    tauri::async_runtime::spawn_blocking(move || {
        for _ in 0..80 {
            std::thread::sleep(std::time::Duration::from_millis(100));
            if controls.checking.load(Ordering::Acquire) == 0 {
                return true;
            }
            if unsafe { windows_sys::Win32::UI::WindowsAndMessaging::GetForegroundWindow() }
                as usize
                != owner
            {
                break;
            }
        }
        controls.checking.swap(0, Ordering::AcqRel) == 0
    })
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn game_counts(state: State<'_, Shared>) -> Vec<(String, Vec<(keys::Chord, u64)>)> {
    state
        .lock()
        .unwrap()
        .worker
        .as_ref()
        .map(|w| w.controls.grouped())
        .unwrap_or_default()
}
#[tauri::command]
fn statistics(state: State<'_, Shared>) -> Vec<(keys::Chord, u64)> {
    let guard = state.lock().unwrap();
    guard
        .worker
        .as_ref()
        .map(|w| w.controls.breakdown())
        .unwrap_or_default()
}

static WATCH: std::sync::OnceLock<std::thread::Thread> = std::sync::OnceLock::new();
fn wake() {
    if let Some(w) = WATCH.get() {
        w.unpark();
    }
}

unsafe extern "system" fn focus_changed(
    _: windows_sys::Win32::UI::Accessibility::HWINEVENTHOOK,
    _: u32,
    _: windows_sys::Win32::Foundation::HWND,
    _: i32,
    _: i32,
    _: u32,
    _: u32,
) {
    native::cancel_gestures();
    wake();
}

fn tray_image(app: &AppHandle, kind: u8) -> tauri::image::Image<'static> {
    let icon = app.default_window_icon().unwrap();
    let (w, h) = (icon.width(), icon.height());
    let mut pixels = icon.rgba().to_vec();
    let color = match kind {
        1 => [46, 227, 161],
        2 => [255, 195, 64],
        3 => [255, 116, 91],
        _ => [160, 170, 177],
    };
    for (i, p) in pixels.as_chunks_mut::<4>().0.iter_mut().enumerate() {
        let x = (i as u32 % w) as f32 / w as f32 - 0.74;
        let y = (i as u32 / w) as f32 / h as f32 - 0.74;
        if x * x + y * y < 0.056 {
            p[..3].copy_from_slice(&color);
            p[3] = 255;
        }
    }
    tauri::image::Image::new_owned(pixels, w, h)
}

// Runs independently of WebView timer throttling when KeyGuard is minimized.
fn watch(
    app: AppHandle,
    label: MenuItem<tauri::Wry>,
    items: [MenuItem<tauri::Wry>; 5],
    games_menu: Submenu<tauri::Wry>,
) {
    let state = app.state::<Shared>();
    let _ = WATCH.set(std::thread::current());
    let mut observer = games::Observer::default();
    let mut previous = String::new();
    let mut old_kind = 255;
    let mut extras = tray_extra::Updates::default();
    let mut check_exits = std::time::Instant::now();
    loop {
        if std::time::Instant::now() >= check_exits {
            exit_pause::poll(&state);
            check_exits = std::time::Instant::now() + std::time::Duration::from_millis(300);
        }
        let (scope, generation) = {
            let g = state.lock().unwrap();
            let scope = (g.active() && (g.config.automatic || g.config.fullscreen)).then(|| {
                (
                    g.config.fullscreen,
                    g.config.automatic && g.config.games_full,
                    Arc::clone(&g.exclusions),
                )
            });
            (scope, g.generation)
        };
        let monitoring = scope.is_some();
        let foreground = if let Some((fullscreen, require_full, exclude)) = scope {
            observer.inspect(fullscreen, require_full, &exclude)
        } else {
            observer = games::Observer::default();
            None
        };
        let (message, active, paused, once, kind, update) = {
            let mut g = state.lock().unwrap();
            if generation != g.generation {
                continue;
            }
            if monitoring {
                g.refresh(foreground);
            }
            // The emergency shortcut stops the worker without a stop() command.
            // Release process handles before parking the watcher.
            if !g.active() {
                g.until_exit.clear();
                g.suspended.clear();
            }
            let kind = if !g.active() {
                0
            } else if g.paused() > 0 || g.once() > 0 || g.suspended_game().is_some() {
                3
            } else if monitoring && g.matched.is_none() {
                2
            } else {
                1
            };
            (
                g.tray_label(),
                g.active(),
                g.paused() > 0,
                g.once() > 0,
                kind,
                extras.changes(&g),
            )
        };
        update.apply(&app, &games_menu);
        if kind != old_kind {
            if let Some(tray) = app.tray_by_id("guard") {
                let _ = tray.set_icon(Some(tray_image(&app, kind)));
            }
            old_kind = kind;
        }
        if message != previous {
            use settings::loc;
            let words = [
                loc([
                    "打开 KeyGuard",
                    "Open KeyGuard",
                    "開啟 KeyGuard",
                    "KeyGuard を開く",
                ]),
                if paused {
                    loc(["立即恢复", "Resume", "立即恢復", "再開"])
                } else {
                    loc(["暂停 30 秒", "Pause for 30s", "暫停 30 秒", "30 秒停止"])
                },
                loc([
                    "立即解除保护",
                    "Stop protection",
                    "立即解除保護",
                    "保護を停止",
                ]),
                loc(["退出", "Quit", "結束", "終了"]),
                if once {
                    loc(["取消放行", "Cancel pass", "取消放行", "許可を取消"])
                } else {
                    loc([
                        "放行下一条规则（10 秒）",
                        "Allow next rule (10s)",
                        "放行下一條規則（10 秒）",
                        "次のルールを許可 (10 秒)",
                    ])
                },
            ];
            for (item, text) in items.iter().zip(words) {
                let _ = item.set_text(text);
            }
            let _ = items[1].set_enabled(active);
            let _ = items[4].set_enabled(active && !paused);
            let _ = label.set_text(message.replace('&', "&&"));
            if let Some(tray) = app.tray_by_id("guard") {
                let _ = tray.set_tooltip(Some(format!("KeyGuard · {message}")));
            }
            previous = message;
        }
        if active {
            // Keep a bounded fallback for fullscreen changes and emergency stops.
            std::thread::park_timeout(std::time::Duration::from_millis(if monitoring {
                120
            } else {
                300
            }));
        } else {
            // protect() and language changes explicitly wake us, even if the
            // notification arrives between dropping the lock and parking.
            std::thread::park();
        }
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
            for title in settings::TITLES {
                let title: Vec<u16> = title.encode_utf16().chain([0]).collect();
                let hwnd = FindWindowW(std::ptr::null(), title.as_ptr());
                if !hwnd.is_null() {
                    ShowWindow(hwnd, SW_RESTORE);
                    SetForegroundWindow(hwnd);
                    break;
                }
            }
            return;
        }
    }
    tauri::Builder::default()
        .manage(Shared::default())
        .invoke_handler(tauri::generate_handler![
            pause,
            allow_once,
            verify_hook,
            game_counts,
            games::validate_config,
            games::diagnose,
            games::cancel_diagnosis,
            native::pass_key,
            tray_extra::game_tips,
            tray_extra::suspend_game,
            exit_pause::pause_until_exit,
            settings::tray_start,
            statistics,
            capture::test_rule,
            capture::explain_rule,
            settings::signature_status,
            capture::capture,
            capture::cancel_capture,
            settings::language,
            settings::startup,
            settings::version,
            settings::open_release,
            settings::export_config,
            status,
            protect,
            stop,
            scan,
            library::library_roots,
            library::add_library_root,
            library::pick_migration_folder,
            library::remove_library_root,
            library::check_game_paths,
            library::discover_games,
            library::discovery_progress,
            library::cancel_discovery,
            games::running_apps,
            games::browse_exe
        ])
        .setup(|app| {
            let open = MenuItem::with_id(app, "open", "打开 KeyGuard", true, None::<&str>)?;
            let disable = MenuItem::with_id(app, "stop", "立即解除保护", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "退出", true, None::<&str>)?;
            let label = MenuItem::with_id(app, "state", "未开启", false, None::<&str>)?;
            let suspend = MenuItem::with_id(app, "pause", "暂停 30 秒", false, None::<&str>)?;
            let pass =
                MenuItem::with_id(app, "pass", "放行下一条规则（10 秒）", false, None::<&str>)?;
            let games_menu = Submenu::new(app, "本轮暂停游戏", false)?;
            let menu = Menu::with_items(
                app,
                &[&label, &open, &suspend, &games_menu, &pass, &disable, &quit],
            )?;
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
                    "pause" => {
                        let state = app.state::<Shared>();
                        let seconds = if state.lock().unwrap().paused() > 0 {
                            0
                        } else {
                            30
                        };
                        let _ = pause(state, seconds);
                    }
                    "pass" => {
                        let state = app.state::<Shared>();
                        let enable = state.lock().unwrap().once() == 0;
                        let _ = allow_once(state, enable, None);
                    }
                    "stop" => {
                        if stop(app.state()).is_err() {
                            app.exit(1);
                        }
                    }
                    "quit" => app.exit(0),
                    id if id.starts_with("game:") => tray_extra::tray_action(app, id),
                    _ => {}
                })
                .build(app)?;
            if std::env::args_os().any(|arg| arg == "--tray") {
                if let Some(window) = app.get_webview_window("main") {
                    window.hide()?;
                }
            }
            // The Tauri main thread supplies the message loop. Polling remains a fallback.
            unsafe {
                use windows_sys::Win32::UI::{
                    Accessibility::SetWinEventHook,
                    WindowsAndMessaging::{EVENT_SYSTEM_FOREGROUND, WINEVENT_OUTOFCONTEXT},
                };
                SetWinEventHook(
                    EVENT_SYSTEM_FOREGROUND,
                    EVENT_SYSTEM_FOREGROUND,
                    std::ptr::null_mut(),
                    Some(focus_changed),
                    0,
                    0,
                    WINEVENT_OUTOFCONTEXT,
                );
            }
            let handle = app.handle().clone();
            std::thread::Builder::new()
                .name("keyguard-focus".into())
                .spawn(move || {
                    watch(
                        handle,
                        label,
                        [open, suspend, disable, quit, pass],
                        games_menu,
                    )
                })?;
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
