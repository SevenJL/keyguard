//! Per-session game controls and opt-in, non-activating status messages.
use crate::{
    games::{path_key, Config, Game},
    settings::{loc, TITLES},
    Guard, Shared, Status,
};
use std::{
    collections::BTreeSet,
    sync::atomic::{AtomicBool, Ordering},
};
use tauri::{
    menu::{MenuItem, Submenu},
    AppHandle, Manager, State, Wry,
};

fn eligible(game: &Game) -> bool {
    !game.disabled && !game.selected.is_empty()
}

impl Guard {
    pub(crate) fn suspended_game(&self) -> Option<&str> {
        self.matched
            .as_ref()
            .filter(|(_, name)| self.active() && self.suspended.contains(name))
            .map(|(_, name)| name.as_str())
    }

    // Renaming a profile should not silently turn its protection back on.
    // Respect the current session only, never persist exceptions to disk.
    pub(crate) fn retain_suspended(&mut self, next: &Config) {
        if !next.automatic || self.suspended.is_empty() {
            self.suspended.clear();
            return;
        }
        let old_paths: BTreeSet<_> = self
            .config
            .games
            .iter()
            .filter(|g| self.suspended.contains(&g.name))
            .flat_map(|g| g.paths.iter().map(|p| path_key(p)))
            .collect();
        self.suspended = next
            .games
            .iter()
            .filter(|g| {
                eligible(g)
                    && (self.suspended.contains(&g.name)
                        || g.paths.iter().any(|p| old_paths.contains(&path_key(p))))
            })
            .map(|g| g.name.clone())
            .collect();
    }

    fn suspend(&mut self, name: &str, paused: bool) -> Result<(), String> {
        if !self.active()
            || !self.config.automatic
            || !self
                .config
                .games
                .iter()
                .any(|g| g.name == name && eligible(g))
        {
            return Err("inactive".into());
        }
        if paused == self.suspended.contains(name) {
            return Ok(());
        }
        if paused {
            self.suspended.insert(name.to_owned());
        } else {
            self.suspended.remove(name);
        }
        self.generation = self.generation.wrapping_add(1);
        if self.matched.as_ref().is_some_and(|(_, game)| name == game) {
            // Clear the old binding synchronously. Only the watcher may reactivate
            // a resumed profile, after checking the latest foreground identity.
            let controls = &self.worker.as_ref().unwrap().controls;
            controls.arm(false, None);
            *controls.binding.write().unwrap() = None;
            if !paused {
                self.matched = None
            }
        }
        crate::wake();
        Ok(())
    }
}

#[tauri::command]
pub fn suspend_game(
    state: State<'_, Shared>,
    name: String,
    paused: bool,
) -> Result<Status, String> {
    let mut g = state.lock().unwrap();
    g.suspend(&name, paused)?;
    Ok(g.status(false))
}

pub fn tray_action(app: &AppHandle, id: &str) {
    let Some((generation, index)) = id.strip_prefix("game:").and_then(|s| s.split_once(':')) else {
        return;
    };
    let (Ok(generation), Ok(index)) = (generation.parse::<u64>(), index.parse::<usize>()) else {
        return;
    };
    let state = app.state::<Shared>();
    let mut g = state.lock().unwrap();
    if g.generation != generation {
        return;
    }
    if let Some(name) = g.config.games.get(index).map(|game| game.name.clone()) {
        let paused = !g.suspended.contains(&name);
        let _ = g.suspend(&name, paused);
    }
}

static TIPS: AtomicBool = AtomicBool::new(false);

#[tauri::command]
pub fn game_tips(enabled: bool) {
    TIPS.store(enabled, Ordering::Relaxed);
    if !enabled {
        popup::hide()
    }
    crate::wake();
}

#[derive(Default)]
pub struct Updates {
    menu: Option<(u64, &'static str, bool)>,
    // Only the most recent foreground game is needed to detect a transition.
    last: Option<(String, bool)>,
}
pub struct Update {
    rows: Option<Vec<(String, String)>>,
    notice: Option<String>,
}

impl Updates {
    pub fn changes(&mut self, g: &Guard) -> Update {
        let active = g.active() && g.config.automatic;
        let key = (g.generation, loc(TITLES), active);
        let rows = (self.menu != Some(key)).then(|| {
            self.menu = Some(key);
            if !active {
                return Vec::new();
            }
            g.config
                .games
                .iter()
                .enumerate()
                .filter(|(_, game)| eligible(game))
                .map(|(index, game)| {
                    let verb = if g.suspended.contains(&game.name) {
                        loc(["恢复", "Resume", "恢復", "再開"])
                    } else {
                        loc(["暂停", "Pause", "暫停", "停止"])
                    };
                    (
                        format!("game:{}:{index}", g.generation),
                        format!("{verb} · {}", game.name.replace('&', "&&")),
                    )
                })
                .collect()
        });
        let notice = if active && TIPS.load(Ordering::Relaxed) {
            let next = g
                .matched
                .as_ref()
                .map(|(_, name)| (name.as_str(), g.paused() > 0 || g.suspended.contains(name)));
            self.transition(next)
        } else {
            self.last = None;
            None
        };
        Update { rows, notice }
    }
    fn transition(&mut self, next: Option<(&str, bool)>) -> Option<String> {
        if self
            .last
            .as_ref()
            .map(|(name, paused)| (name.as_str(), *paused))
            == next
        {
            return None;
        }
        let (verb, name) = match next {
            Some((name, paused)) => {
                self.last = Some((name.to_owned(), paused));
                let verb = if paused {
                    loc(["已暂停", "Paused", "已暫停", "一時停止"])
                } else {
                    loc(["保护中", "Protecting", "保護中", "保護中"])
                };
                (verb, name.to_owned())
            }
            None => (
                loc([
                    "已离开游戏",
                    "Left game",
                    "已離開遊戲",
                    "ゲームを離れました",
                ]),
                self.last.take()?.0,
            ),
        };
        Some(format!("KeyGuard · {verb} · {name}"))
    }
}

impl Update {
    pub fn apply(self, app: &AppHandle, menu: &Submenu<Wry>) {
        if self.rows.is_none() && self.notice.is_none() {
            return;
        }
        let menu = menu.clone();
        let _ = app.run_on_main_thread(move || {
            // A stop or a mode change can arrive before the popup's own timer.
            if self.rows.as_ref().is_some_and(Vec::is_empty) {
                popup::hide();
            }
            if let Some(notice) = self.notice {
                if TIPS.load(Ordering::Relaxed) {
                    popup::show(&notice)
                }
            }
            if let Some(rows) = self.rows {
                let _ = update_menu(&menu, rows);
            }
        });
    }
}

fn update_menu(menu: &Submenu<Wry>, rows: Vec<(String, String)>) -> tauri::Result<()> {
    menu.set_text(loc([
        "本轮暂停游戏",
        "Pause games this session",
        "本輪暫停遊戲",
        "今回のみゲームを停止",
    ]))?;
    menu.set_enabled(false)?;
    for item in menu.items()? {
        menu.remove(&item)?
    }
    let app = menu.app_handle();
    for (page, chunk) in rows.chunks(20).enumerate() {
        let parent = if rows.len() <= 20 {
            menu.clone()
        } else {
            let sub = Submenu::new(
                app,
                format!("{}–{}", 20 * page + 1, 20 * page + chunk.len()),
                true,
            )?;
            menu.append(&sub)?;
            sub
        };
        for (id, text) in chunk {
            parent.append(&MenuItem::with_id(
                app,
                id.as_str(),
                text,
                true,
                None::<&str>,
            )?)?;
        }
    }
    menu.set_enabled(!rows.is_empty())
}

// A short-lived, click-through Win32 popup owned by KeyGuard's UI thread.
// No game window is modified, no additional WebView or worker is needed.
mod popup {
    use std::{
        cell::Cell,
        mem::size_of,
        ptr::{null, null_mut},
        sync::OnceLock,
    };
    use windows_sys::{
        w,
        Win32::{
            Foundation::{HWND, LPARAM, LRESULT, RECT, WPARAM},
            Graphics::Gdi::*,
            System::LibraryLoader::GetModuleHandleW,
            UI::{HiDpi::GetDpiForWindow, WindowsAndMessaging::*},
        },
    };
    thread_local! {
        static CURRENT:Cell<HWND>=const { Cell::new(null_mut()) };
    }
    const CLASS: *const u16 = w!("SevenJL.KeyGuard.GameTip");
    static REGISTERED: OnceLock<bool> = OnceLock::new();

    pub(super) fn hide() {
        let previous = CURRENT.replace(null_mut());
        if !previous.is_null() {
            unsafe {
                DestroyWindow(previous);
            }
        }
    }

    pub(super) fn show(notice: &str) {
        hide();
        unsafe {
            let instance = GetModuleHandleW(null());
            if !*REGISTERED.get_or_init(|| {
                let class = WNDCLASSW {
                    lpfnWndProc: Some(proc),
                    hInstance: instance,
                    lpszClassName: CLASS,
                    ..Default::default()
                };
                RegisterClassW(&class) != 0
            }) {
                return;
            }
            let target = GetForegroundWindow();
            if target.is_null() {
                return;
            }
            let mut info = MONITORINFO {
                cbSize: size_of::<MONITORINFO>() as u32,
                ..Default::default()
            };
            if GetMonitorInfoW(
                MonitorFromWindow(target, MONITOR_DEFAULTTONEAREST),
                &mut info,
            ) == 0
            {
                return;
            }
            let dpi = GetDpiForWindow(target).max(96) as i32;
            let scale = |n| n * dpi / 96;
            let area = info.rcWork;
            let margin = scale(18);
            let width = scale(370).min(area.right - area.left - 2 * margin);
            if width < 120 {
                return;
            }
            let text: Vec<_> = notice.encode_utf16().chain([0]).collect();
            let window = CreateWindowExW(
                WS_EX_NOACTIVATE
                    | WS_EX_TOOLWINDOW
                    | WS_EX_TRANSPARENT
                    | WS_EX_LAYERED
                    | WS_EX_TOPMOST,
                CLASS,
                text.as_ptr(),
                WS_POPUP | WS_DISABLED,
                area.right - width - margin,
                area.top + margin,
                width,
                scale(46),
                null_mut(),
                null_mut(),
                instance,
                null(),
            );
            if window.is_null() {
                return;
            }
            CURRENT.set(window);
            if SetLayeredWindowAttributes(window, 0, 240, LWA_ALPHA) == 0
                || SetTimer(window, 1, 1800, None) == 0
            {
                hide();
                return;
            }
            ShowWindow(window, SW_SHOWNOACTIVATE);
        }
    }

    unsafe extern "system" fn proc(hwnd: HWND, msg: u32, wp: WPARAM, lp: LPARAM) -> LRESULT {
        match msg {
            WM_NCDESTROY => {
                if CURRENT.get() == hwnd {
                    CURRENT.set(null_mut());
                }
                DefWindowProcW(hwnd, msg, wp, lp)
            }
            WM_TIMER => {
                KillTimer(hwnd, 1);
                if CURRENT.get() == hwnd {
                    hide()
                }
                0
            }
            WM_PAINT => {
                let mut ps = PAINTSTRUCT::default();
                let dc = BeginPaint(hwnd, &mut ps);
                let mut rect = RECT::default();
                GetClientRect(hwnd, &mut rect);
                SetDCBrushColor(dc, 0x002c2820);
                FillRect(dc, &rect, GetStockObject(DC_BRUSH));
                let height = rect.bottom;
                let mut stripe = rect;
                stripe.right = height / 10;
                SetDCBrushColor(dc, 0x00a8db4f);
                FillRect(dc, &stripe, GetStockObject(DC_BRUSH));
                let font = CreateFontW(
                    -height / 3,
                    0,
                    0,
                    0,
                    FW_SEMIBOLD as i32,
                    0,
                    0,
                    0,
                    DEFAULT_CHARSET as u32,
                    0,
                    0,
                    CLEARTYPE_QUALITY as u32,
                    0,
                    w!("Segoe UI"),
                );
                let old = SelectObject(dc, font);
                SetTextColor(dc, 0x00FFFFFF);
                SetBkMode(dc, TRANSPARENT as i32);
                let mut text = [0u16; 128];
                let len = GetWindowTextW(hwnd, text.as_mut_ptr(), text.len() as i32);
                rect.left = height / 3;
                rect.right -= height / 4;
                DrawTextW(
                    dc,
                    text.as_ptr(),
                    len,
                    &mut rect,
                    DT_VCENTER | DT_SINGLELINE | DT_END_ELLIPSIS | DT_NOPREFIX,
                );
                if !old.is_null() {
                    SelectObject(dc, old);
                }
                if !font.is_null() {
                    DeleteObject(font);
                }
                EndPaint(hwnd, &ps);
                0
            }
            _ => DefWindowProcW(hwnd, msg, wp, lp),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn tips_only_report_transitions() {
        let mut state = Updates::default();
        assert!(state.transition(None).is_none());
        assert!(state.transition(Some(("A", false))).unwrap().contains("A"));
        assert!(state.transition(Some(("A", false))).is_none());
        assert!(state.transition(Some(("A", true))).is_some());
        assert!(state.transition(Some(("B", false))).unwrap().contains("B"));
        assert!(state.transition(None).unwrap().contains("B"));
        assert!(state.transition(None).is_none());
    }

    #[test]
    fn temporary_pause_survives_rename_and_clears_on_stop() {
        let config: Config = serde_json::from_value(serde_json::json!({
          "automatic":true,"selected":[],"games":[
            {"name":"A","paths":["C:\\Games\\one.exe"],"selected":[{"mods":0,"key":20}]},
            {"name":"B","paths":["C:\\Games\\two.exe"],"selected":[{"mods":1,"key":9}]}
          ]
        }))
        .unwrap();
        let mut guard = Guard {
            targets: config.targets().unwrap(),
            worker: Some(crate::native::Worker::start(None).unwrap()),
            config,
            ..Default::default()
        };
        let mut updates = Updates::default();
        let rows = updates.changes(&guard).rows.unwrap();
        assert_eq!(rows.len(), 2);
        assert!(updates.changes(&guard).rows.is_none());
        assert!(guard.suspend("Unknown", true).is_err());
        guard.suspend("A", true).unwrap();
        let paused = updates.changes(&guard).rows.unwrap();
        assert_ne!(rows[0].0, paused[0].0);
        assert_ne!(rows[0].1, paused[0].1);
        assert_eq!(rows[1].1, paused[1].1);
        if let Some(focus) = crate::Focus::current() {
            // Never intercept real input during a desktop test.
            for (_, rules) in guard.targets.values_mut() {
                *rules = crate::keys::EMPTY;
            }
            let controls = guard.worker.as_ref().unwrap().controls.clone();
            let a = (focus, path_key("C:/Games/one.exe"));
            guard.refresh(Some(a.clone()));
            assert_eq!(guard.suspended_game(), Some("A"));
            assert!(guard.status(false).game.is_none());
            assert!(controls.binding.read().unwrap().is_none());
            guard.refresh(Some((focus, path_key("C:/Games/two.exe"))));
            assert_eq!(guard.status(false).game.as_deref(), Some("B"));
            assert!(controls.binding.read().unwrap().is_some());
            guard.refresh(Some(a.clone()));
            guard.suspend("A", false).unwrap();
            guard.refresh(Some(a));
            assert!(controls.binding.read().unwrap().is_some());
            guard.suspend("A", true).unwrap();
            assert!(controls.binding.read().unwrap().is_none());
            guard.refresh(None);
        }
        let mut next = guard.config.clone();
        next.games[0].name = "Renamed".into();
        guard.retain_suspended(&next);
        guard.config = next;
        assert_eq!(guard.status(false).suspended, vec!["Renamed"]);
        assert!(guard.config.games.iter().all(|game| !game.disabled));
        guard.suspend("Renamed", false).unwrap();
        assert!(guard.status(false).suspended.is_empty());
        guard.suspend("B", true).unwrap();
        guard.stop().unwrap();
        assert!(updates.changes(&guard).rows.unwrap().is_empty());
        assert!(guard.status(false).suspended.is_empty());
        assert!(guard.suspended.is_empty());
    }
}
