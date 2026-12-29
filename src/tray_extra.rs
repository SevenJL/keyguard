//! Per-session game controls and opt-in, non-activating status messages.
use crate::{
    games::{Config, Game},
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

    // A live edit may rename one profile and replace all its paths in one save.
    // Its slot is stable during that operation. Adding/removing profiles changes
    // the length, and bulk operations never rename or reorder the list. Full
    // imports are only allowed while stopped. No session data goes into backups.
    pub(crate) fn reconcile_profiles(&mut self, next: &Config) {
        let previous = &self.config.games;
        let same_slots = previous.len() == next.games.len();
        let mut renamed = None;
        let mut single_edit = same_slots;
        let mut changed = !same_slots || self.config.automatic != next.automatic;
        for (old, new) in previous.iter().zip(&next.games) {
            if old.name != new.name {
                changed = true;
                if renamed.replace((&old.name, &new.name)).is_some() {
                    single_edit = false;
                }
            }
            changed |= eligible(old) != eligible(new);
        }
        if changed {
            self.menu_generation = self.menu_generation.wrapping_add(1);
        }
        if !next.automatic || self.suspended.is_empty() {
            self.suspended.clear();
            self.until_exit.clear();
            return;
        }
        if single_edit {
            if let Some((old, new)) = renamed {
                if self.suspended.remove(old) {
                    self.suspended.insert(new.clone());
                }
                if let Some(session) = self.until_exit.remove(old) {
                    self.until_exit.insert(new.clone(), session);
                }
            }
            return;
        }
        // Keep a paused profile even while its rules are temporarily empty,
        // but never pass a deleted profile's pause to its neighbour.
        let names: BTreeSet<_> = next.games.iter().map(|g| g.name.as_str()).collect();
        self.suspended.retain(|name| names.contains(name.as_str()));
        self.until_exit
            .retain(|name, _| names.contains(name.as_str()));
    }

    pub(crate) fn suspend(&mut self, name: &str, paused: bool) -> Result<(), String> {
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
            self.pause_changed(name, true);
        } else {
            self.resume_game(name);
        }
        Ok(())
    }

    // An automatic expiry also applies during a temporary edit that disabled
    // this profile or removed all of its rules.
    pub(crate) fn resume_game(&mut self, name: &str) {
        self.until_exit.remove(name);
        if self.suspended.remove(name) {
            self.pause_changed(name, false);
        }
    }

    fn pause_changed(&mut self, name: &str, paused: bool) {
        self.generation = self.generation.wrapping_add(1);
        if self.matched.as_ref().is_some_and(|(_, game)| name == game) {
            // Clear the old binding synchronously. Only the watcher may reactivate
            // a resumed profile, after checking the latest foreground identity.
            let controls = &self.worker.as_ref().unwrap().controls;
            let mut binding = controls.binding.write().unwrap();
            controls.arm(false, None);
            *binding = None;
            if !paused {
                self.matched = None
            }
        }
        crate::wake();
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
    if g.menu_generation != generation {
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
    generation: u64,
    paused: BTreeSet<String>,
    // Only the most recent foreground game is needed to detect a transition.
    last: Option<(String, bool)>,
}
pub struct Update {
    rows: Option<Vec<(String, String)>>,
    relabel: Vec<(usize, String)>,
    notice: Option<String>,
}

impl Updates {
    pub fn changes(&mut self, g: &Guard) -> Update {
        let active = g.active() && g.config.automatic;
        let key = (g.menu_generation, loc(TITLES), active);
        let mut relabel = Vec::new();
        let mut rows = None;
        if self.menu != Some(key) || self.generation != g.generation {
            let rebuild = self.menu != Some(key);
            self.menu = Some(key);
            self.generation = g.generation;
            if rebuild {
                rows = Some(Vec::new());
            }
            if active && (rebuild || self.paused != g.suspended) {
                for (slot, (index, game)) in g
                    .config
                    .games
                    .iter()
                    .enumerate()
                    .filter(|(_, game)| eligible(game))
                    .enumerate()
                {
                    let paused = g.suspended.contains(&game.name);
                    if !rebuild && paused == self.paused.contains(&game.name) {
                        continue;
                    }
                    let verb = if g.until_exit.contains_key(&game.name) {
                        loc([
                            "恢复（暂停至退出）",
                            "Resume (paused until exit)",
                            "恢復（暫停至退出）",
                            "再開（終了まで停止中）",
                        ])
                    } else if paused {
                        loc(["恢复", "Resume", "恢復", "再開"])
                    } else {
                        loc(["暂停", "Pause", "暫停", "停止"])
                    };
                    let text = format!("{verb} · {}", game.name.replace('&', "&&"));
                    if let Some(rows) = rows.as_mut() {
                        rows.push((format!("game:{}:{index}", g.menu_generation), text));
                    } else {
                        relabel.push((slot, text));
                    }
                }
                self.paused.clone_from(&g.suspended);
            } else if !active {
                self.paused.clear();
            }
        }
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
        Update {
            rows,
            relabel,
            notice,
        }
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
        if self.rows.is_none() && self.relabel.is_empty() && self.notice.is_none() {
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
            } else if !self.relabel.is_empty() {
                let _ = relabel_games(&menu, self.relabel);
            }
        });
    }
}

const PAGE_SIZE: usize = 20;

// Only touch menu items whose pause label changed. Tauri schedules updates
// on the UI thread in order, so slots match the last completed rebuild.
fn relabel_games(menu: &Submenu<Wry>, labels: Vec<(usize, String)>) -> tauri::Result<()> {
    let root = menu.items()?;
    for (slot, label) in labels {
        let Some(item) = root.get(slot / PAGE_SIZE) else {
            continue;
        };
        if let Some(page) = item.as_submenu() {
            if let Some(entry) = page
                .items()?
                .get(slot % PAGE_SIZE)
                .and_then(|e| e.as_menuitem())
            {
                entry.set_text(label)?;
            }
        } else if let Some(entry) = root.get(slot).and_then(|e| e.as_menuitem()) {
            entry.set_text(label)?;
        }
    }
    Ok(())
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
    for (page, chunk) in rows.chunks(PAGE_SIZE).enumerate() {
        let parent = if rows.len() <= PAGE_SIZE {
            menu.clone()
        } else {
            let sub = Submenu::new(
                app,
                format!(
                    "{}–{}",
                    PAGE_SIZE * page + 1,
                    PAGE_SIZE * page + chunk.len()
                ),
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
    use crate::games::path_key;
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
        let update = updates.changes(&guard);
        assert!(update.rows.is_none());
        assert_eq!(update.relabel.len(), 1);
        assert_eq!(update.relabel[0].0, 0);
        assert_ne!(update.relabel[0].1, rows[0].1);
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
        next.games[0].paths = vec![r"C:\Moved\new.exe".into()];
        guard.reconcile_profiles(&next);
        guard.config = next;
        assert_eq!(guard.status(false).suspended, vec!["Renamed"]);
        assert!(guard.config.games.iter().all(|game| !game.disabled));
        assert!(updates.changes(&guard).rows.is_some());
        let mut empty = guard.config.clone();
        empty.games[0].selected.clear();
        guard.reconcile_profiles(&empty);
        let original = std::mem::replace(&mut guard.config, empty);
        assert_eq!(updates.changes(&guard).rows.unwrap().len(), 1);
        guard.reconcile_profiles(&original);
        guard.config = original;
        assert_eq!(guard.status(false).suspended, vec!["Renamed"]);
        assert_eq!(updates.changes(&guard).rows.unwrap().len(), 2);
        let mut timing = guard.config.clone();
        timing.games[0].options.double_ms = Some(520);
        guard.reconcile_profiles(&timing);
        guard.generation += 1;
        guard.config = timing;
        let update = updates.changes(&guard);
        assert!(update.rows.is_none() && update.relabel.is_empty());
        guard.suspend("Renamed", false).unwrap();
        assert!(guard.status(false).suspended.is_empty());
        guard.suspend("B", true).unwrap();
        let mut smaller = guard.config.clone();
        smaller.games.remove(1);
        guard.reconcile_profiles(&smaller);
        guard.config = smaller;
        assert!(guard.suspended.is_empty());
        guard.suspend("Renamed", true).unwrap();
        guard.stop().unwrap();
        assert!(updates.changes(&guard).rows.unwrap().is_empty());
        assert!(guard.status(false).suspended.is_empty());
        assert!(guard.suspended.is_empty());
    }
}
