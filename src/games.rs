use crate::keys::{compile, Chord, Rules};
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, BTreeSet},
    path::Path,
};
use windows_sys::{
    w,
    Win32::{
        Foundation::{CloseHandle, HWND, LPARAM, POINT, RECT},
        Graphics::Gdi::{
            ClientToScreen, GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONULL,
        },
        System::Threading::{
            OpenProcess, QueryFullProcessImageNameW, PROCESS_QUERY_LIMITED_INFORMATION,
        },
        UI::{Controls::Dialogs::*, WindowsAndMessaging::*},
    },
};

#[derive(Clone, Serialize, Deserialize)]
pub struct Game {
    pub name: String,
    pub paths: Vec<String>,
    pub selected: Vec<Chord>,
}

#[derive(Clone, Default, Serialize, Deserialize)]
pub struct Config {
    pub automatic: bool,
    #[serde(default)]
    pub fullscreen: bool,
    pub games: Vec<Game>,
    pub selected: Vec<Chord>,
}

pub type Targets = BTreeMap<String, (String, Rules)>;

fn path_key(path: &str) -> String {
    path.replace('/', "\\").to_lowercase()
}

impl Config {
    // Keep disabled profiles for editing, but never activate an empty rule set.
    pub fn targets(&self) -> Result<Targets, String> {
        let mut targets = Targets::new();
        let mut seen = BTreeSet::new();
        for game in &self.games {
            if game.name.trim().is_empty()
                || game.name.chars().count() > 40
                || game.paths.is_empty()
            {
                return Err("请输入游戏名称并选择至少一个程序".into());
            }
            let rules = if game.selected.is_empty() {
                None
            } else {
                Some(compile(&game.selected)?)
            };
            for raw in &game.paths {
                let path = path_key(raw);
                if !Path::new(&path).is_absolute() || !path.ends_with(".exe") {
                    return Err("请选择完整的 EXE 文件路径".into());
                }
                if !seen.insert(path.clone()) {
                    return Err("同一程序只能绑定到一个游戏配置".into());
                }
                if let Some(rules) = rules {
                    targets.insert(path, (game.name.clone(), rules));
                }
            }
        }
        if targets.is_empty() {
            return Err("请至少为一个游戏选择快捷键".into());
        }
        Ok(targets)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Focus {
    window: usize,
    pid: u32,
}

impl Focus {
    pub fn current() -> Option<Self> {
        unsafe {
            let window = GetForegroundWindow();
            let mut pid = 0;
            if window.is_null() || GetWindowThreadProcessId(window, &mut pid) == 0 || pid == 0 {
                return None;
            }
            Some(Self {
                window: window as usize,
                pid,
            })
        }
    }
}

fn executable(pid: u32) -> Option<String> {
    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if handle.is_null() {
            return None;
        }
        let mut buf = vec![0u16; 32768];
        let mut len = buf.len() as u32;
        let ok = QueryFullProcessImageNameW(handle, 0, buf.as_mut_ptr(), &mut len);
        CloseHandle(handle);
        if ok == 0 {
            return None;
        }
        String::from_utf16(&buf[..len as usize]).ok()
    }
}

// Process access is confined to the watcher and the explicit game picker.
pub fn foreground() -> Option<(Focus, String)> {
    let focus = Focus::current()?;
    if focus.pid == std::process::id() {
        return None;
    }
    let path = executable(focus.pid)?;
    (Focus::current() == Some(focus)).then(|| (focus, path_key(&path)))
}

fn covers_monitor(origin: POINT, client: RECT, monitor: RECT) -> bool {
    origin.x == monitor.left
        && origin.y == monitor.top
        && client.right == monitor.right - monitor.left
        && client.bottom == monitor.bottom - monitor.top
        && client.right > 0
        && client.bottom > 0
}

pub fn fullscreen() -> Option<(Focus, String)> {
    let focus = Focus::current()?;
    if focus.pid == std::process::id() {
        return None;
    }
    let hwnd = focus.window as HWND;
    unsafe {
        if hwnd == GetDesktopWindow() || hwnd == GetShellWindow() || IsIconic(hwnd) != 0 {
            return None;
        }
        let mut class = [0u16; 128];
        let n = GetClassNameW(hwnd, class.as_mut_ptr(), class.len() as i32);
        if n == 0
            || matches!(
                String::from_utf16_lossy(&class[..n as usize]).as_str(),
                "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd"
            )
        {
            return None;
        }
        let mut info = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        let mut client = RECT::default();
        let mut origin = POINT::default();
        let screen = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONULL);
        if screen.is_null()
            || GetMonitorInfoW(screen, &mut info) == 0
            || GetClientRect(hwnd, &mut client) == 0
            || ClientToScreen(hwnd, &mut origin) == 0
            || !covers_monitor(origin, client, info.rcMonitor)
        {
            return None;
        }
    }
    (Focus::current() == Some(focus)).then_some((focus, String::new()))
}

pub struct Binding {
    pub focus: Option<Focus>,
    pub rules: Rules,
}

impl Binding {
    pub fn applies(&self, current: impl FnOnce() -> Option<Focus>) -> bool {
        self.focus.is_none() || self.focus == current()
    }
}

#[tauri::command]
pub async fn running_apps() -> Vec<String> {
    unsafe extern "system" fn collect(hwnd: HWND, data: LPARAM) -> i32 {
        if IsWindowVisible(hwnd) != 0 && GetWindowTextLengthW(hwnd) > 0 {
            let mut pid = 0;
            GetWindowThreadProcessId(hwnd, &mut pid);
            if pid != 0 && pid != std::process::id() {
                (*(data as *mut BTreeSet<u32>)).insert(pid);
            }
        }
        1
    }
    let mut ids = BTreeSet::<u32>::new();
    unsafe {
        EnumWindows(Some(collect), std::ptr::addr_of_mut!(ids) as LPARAM);
    }
    let mut paths: Vec<_> = ids
        .into_iter()
        .filter_map(executable)
        .filter(|path| path_key(path).ends_with(".exe"))
        .collect();
    paths.sort_by_cached_key(|path| path_key(path));
    paths.dedup_by(|a, b| path_key(a) == path_key(b));
    paths
}

#[tauri::command]
pub async fn browse_exe(window: tauri::Window) -> Result<Option<String>, String> {
    let owner = window.hwnd().map_err(|e| e.to_string())?.0 as usize;
    tauri::async_runtime::spawn_blocking(move || unsafe {
        let mut buffer = vec![0u16; 32768];
        let mut dialog = OPENFILENAMEW {
            lStructSize: std::mem::size_of::<OPENFILENAMEW>() as u32,
            hwndOwner: owner as HWND,
            lpstrFilter: if crate::settings::english() {
                w!("Game executable (*.exe)\0*.exe\0")
            } else {
                w!("游戏程序 (*.exe)\0*.exe\0")
            },
            lpstrTitle: if crate::settings::english() {
                w!("Choose the game executable")
            } else {
                w!("选择游戏主程序")
            },
            lpstrFile: buffer.as_mut_ptr(),
            nMaxFile: buffer.len() as u32,
            Flags: OFN_FILEMUSTEXIST | OFN_PATHMUSTEXIST | OFN_NOCHANGEDIR | OFN_EXPLORER,
            ..Default::default()
        };
        if GetOpenFileNameW(&mut dialog) == 0 {
            return match CommDlgExtendedError() {
                0 => Ok(None),
                code => Err(format!("无法打开文件选择器 ({code})")),
            };
        }
        let len = buffer.iter().position(|&c| c == 0).unwrap_or(buffer.len());
        String::from_utf16(&buffer[..len])
            .map(Some)
            .map_err(|_| "文件路径无法识别".into())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn config() -> Config {
        Config {
            automatic: true,
            fullscreen: false,
            games: vec![
                Game {
                    name: "A".into(),
                    paths: vec![r"C:\A\Game.exe".into(), r"C:\A\client.exe".into()],
                    selected: vec![Chord { mods: 1, key: 9 }],
                },
                Game {
                    name: "B".into(),
                    paths: vec![r"D:\B\Game.exe".into()],
                    selected: vec![Chord { mods: 0, key: 20 }],
                },
            ],
            selected: vec![],
        }
    }

    #[test]
    fn fullscreen_requires_client_area_of_one_monitor() {
        let screen = RECT {
            left: -1920,
            top: 40,
            right: 0,
            bottom: 1120,
        };
        let client = RECT {
            left: 0,
            top: 0,
            right: 1920,
            bottom: 1080,
        };
        let origin = POINT { x: -1920, y: 40 };
        assert!(covers_monitor(origin, client, screen));
        assert!(!covers_monitor(
            origin,
            RECT {
                bottom: 1040,
                ..client
            },
            screen
        ));
        assert!(!covers_monitor(POINT { x: 0, y: 0 }, client, screen));
    }

    #[test]
    fn paths_distinguish_same_name_and_support_aliases() {
        let plan = config().targets().unwrap();
        let a = &plan[&path_key("c:/a/GAME.EXE")];
        let b = &plan[&path_key("d:/b/game.exe")];
        assert_eq!(a, &plan[&path_key("C:/A/client.exe")]);
        assert_ne!(a.1, b.1);
        assert!(!plan.contains_key(&path_key("X:/other/game.exe")));
    }

    #[test]
    fn duplicate_paths_and_empty_profiles() {
        let mut c = config();
        c.games[0].selected.clear();
        assert_eq!(c.targets().unwrap().len(), 1);
        c.games[1].paths.push("c:/A/GAME.exe".into());
        assert!(c.targets().is_err());
        c.games.pop();
        assert!(c.targets().is_err());
    }

    #[test]
    fn focus_change_immediately_disables_old_binding() {
        let f = Focus {
            window: 123,
            pid: 42,
        };
        let b = Binding {
            focus: Some(f),
            rules: [0; 256],
        };
        assert!(b.applies(|| Some(f)));
        assert!(!b.applies(|| None));
        assert!(!b.applies(|| Some(Focus { pid: 43, ..f })));
        assert!(!b.applies(|| Some(Focus { window: 124, ..f })));
    }

    #[test]
    fn game_switch_desktop_and_explicit_stop() {
        let config = config();
        let mut guard = crate::Guard {
            targets: config.targets().unwrap(),
            config,
            worker: Some(crate::native::Worker::start(None).unwrap()),
            ..Default::default()
        };
        // Fake window identities are never eligible in the real hook.
        let a = Focus { window: 1, pid: 0 };
        let b = Focus { window: 2, pid: 0 };
        let rules = |guard: &crate::Guard| {
            guard
                .worker
                .as_ref()
                .unwrap()
                .controls
                .binding
                .read()
                .unwrap()
                .as_ref()
                .map(|b| b.rules)
                .unwrap_or([0; 256])
        };
        assert_eq!(guard.tray_label(), "等待游戏");
        guard.refresh(Some((a, path_key("C:/A/Game.exe"))));
        assert_eq!(guard.status(false).game.as_deref(), Some("A"));
        let mut keyboard = crate::keys::Keyboard::new([false; 256]);
        use crate::keys::Action;
        keyboard.event(&rules(&guard), 164, false);
        assert_eq!(keyboard.event(&rules(&guard), 9, false), Action::Block);
        guard.refresh(None);
        assert_eq!(guard.tray_label(), "等待游戏");
        assert_eq!(keyboard.event(&rules(&guard), 9, true), Action::Repeat);
        assert_eq!(keyboard.event(&rules(&guard), 9, false), Action::Pass);
        guard.refresh(Some((b, path_key("D:/B/Game.exe"))));
        assert_eq!(guard.tray_label(), "保护中 · B");
        assert_eq!(rules(&guard)[20], 1);
        assert_eq!(rules(&guard)[9], 0);
        guard.refresh(Some((b, path_key("D:/other/Game.exe"))));
        assert!(guard.status(false).game.is_none());
        guard.refresh(Some((a, path_key("C:/A/client.exe"))));
        assert_eq!(rules(&guard)[9], 2);
        guard.stop().unwrap();
        guard.refresh(Some((a, path_key("C:/A/Game.exe"))));
        assert!(!guard.active());
        assert_eq!(guard.tray_label(), "未开启");
        assert!(guard.status(true).config.is_none());
    }

    #[test]
    #[ignore = "requires an interactive Windows desktop with a visible foreground window"]
    fn live_foreground_is_resolvable() {
        let (focus, path) = foreground().expect("No accessible foreground application");
        assert!(Path::new(&path).is_absolute());
        assert!(path.ends_with(".exe"));
        assert_eq!(Some(focus), Focus::current());
        let apps = tauri::async_runtime::block_on(running_apps());
        assert!(apps.iter().any(|p| path_key(p) == path));
    }

    #[test]
    fn resolves_current_process_path() {
        assert_eq!(
            path_key(&executable(std::process::id()).unwrap()),
            path_key(&std::env::current_exe().unwrap().to_string_lossy())
        );
    }
}
