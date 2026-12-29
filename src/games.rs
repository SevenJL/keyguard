use crate::keys::{profile, Chord, RuleOptions, Rules, EMPTY};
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
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_id: Option<String>,
    #[serde(flatten)]
    pub options: RuleOptions,
    pub name: String,
    #[serde(default)]
    pub disabled: bool,
    #[serde(default)]
    pub flex: Vec<Chord>,
    #[serde(default)]
    pub double: Vec<Chord>,
    #[serde(default)]
    pub hold: Vec<Chord>,
    pub paths: Vec<String>,
    pub selected: Vec<Chord>,
}

#[derive(Clone, Default, Serialize, Deserialize)]
pub struct Config {
    #[serde(flatten)]
    pub options: RuleOptions,
    #[serde(default)]
    pub no_replay: bool,
    pub automatic: bool,
    #[serde(default)]
    pub fullscreen: bool,
    pub games: Vec<Game>,
    #[serde(default)]
    pub flex: Vec<Chord>,
    #[serde(default)]
    pub double: Vec<Chord>,
    #[serde(default)]
    pub hold: Vec<Chord>,
    #[serde(default)]
    pub exclude: Vec<String>,
    #[serde(default)]
    pub games_full: bool,
    pub selected: Vec<Chord>,
}

pub type Targets = BTreeMap<String, (String, Rules)>;

pub fn path_key(path: &str) -> String {
    path.replace('/', "\\").to_lowercase()
}

fn path_ok(raw: &str) -> bool {
    let p = path_key(raw);
    if !Path::new(&p).is_absolute() || !p.ends_with(".exe") || p.encode_utf16().count() > 32767 {
        return false;
    }
    let unc = p.starts_with(r"\\");
    let parts: Vec<_> = if unc {
        p[2..].split('\\').collect()
    } else if p.as_bytes().get(1..3) == Some(b":\\") {
        p[3..].split('\\').collect()
    } else {
        return false;
    };
    if unc && parts.len() < 3 {
        return false;
    }
    parts.iter().all(|part| {
        !part.is_empty()
            && !part.ends_with(['.', ' '])
            && !part
                .chars()
                .any(|c| c.is_control() || "<>:\"|*?".contains(c))
    }) && parts.last().is_some_and(|f| f.len() > 4)
}

fn check_paths(paths: &[String], seen: &mut BTreeSet<String>) -> Result<(), String> {
    for raw in paths {
        if !path_ok(raw) {
            return Err("invalidPath".into());
        }
        if !seen.insert(path_key(raw)) {
            return Err("duplicatePath".into());
        }
    }
    Ok(())
}

impl Game {
    fn rules(&self, no_replay: bool) -> Result<Rules, String> {
        let rules = if self.selected.is_empty()
            && self.flex.is_empty()
            && self.double.is_empty()
            && self.hold.is_empty()
        {
            EMPTY
        } else {
            profile(&self.selected, &self.flex, &self.double, &self.hold)?
        };
        self.options.configure(rules, no_replay)
    }
}

impl Config {
    pub fn rules(&self) -> Result<Rules, String> {
        self.options.configure(
            profile(&self.selected, &self.flex, &self.double, &self.hold)?,
            self.no_replay,
        )
    }
    // Reuse the normalized paths built during validation for the foreground watcher.
    pub fn validate(&self) -> Result<BTreeSet<String>, String> {
        if self.automatic && self.fullscreen {
            return Err("badMode".into());
        }
        let mut names = BTreeSet::new();
        let mut sources = BTreeSet::new();
        let mut seen = BTreeSet::new();
        let mut exclusions = BTreeSet::new();
        check_paths(&self.exclude, &mut exclusions)?;
        if !self.selected.is_empty()
            || !self.flex.is_empty()
            || !self.double.is_empty()
            || !self.hold.is_empty()
        {
            self.rules()?;
        } else {
            self.options.configure(EMPTY, self.no_replay)?;
        }
        for game in &self.games {
            if game.source_id.as_ref().is_some_and(|s| {
                s.trim().is_empty() || s.chars().count() > 128 || s.chars().any(char::is_control)
            }) || game.name.trim().is_empty()
                || game.name.chars().any(char::is_control)
                || game.name.encode_utf16().count() > 40
                || game.paths.is_empty()
                || !names.insert(game.name.trim().to_lowercase())
            {
                return Err("invalidGame".into());
            }
            if game
                .source_id
                .as_deref()
                .is_some_and(|id| !sources.insert(id))
            {
                return Err("duplicateSource".into());
            }
            check_paths(&game.paths, &mut seen)?;
            game.rules(self.no_replay)?;
        }
        Ok(exclusions)
    }
    pub fn targets(&self) -> Result<Targets, String> {
        self.validate()?;
        let mut targets = Targets::new();
        for game in &self.games {
            if game.disabled || game.selected.is_empty() {
                continue;
            }
            let rules = game.rules(self.no_replay)?;
            for raw in &game.paths {
                targets.insert(path_key(raw), (game.name.clone(), rules));
            }
        }
        if targets.is_empty() {
            return Err("emptyRules".into());
        }
        Ok(targets)
    }
}

#[tauri::command]
pub fn validate_config(config: Config) -> Result<(), String> {
    config.validate().map(|_| ())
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

#[cfg(test)]
fn executable(pid: u32) -> Option<String> {
    query_path(pid, &mut [0u16; 32768])
}
fn query_path(pid: u32, buf: &mut [u16]) -> Option<String> {
    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
        if handle.is_null() {
            return None;
        }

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
#[cfg(test)]
pub fn foreground() -> Option<(Focus, String)> {
    let focus = Focus::current()?;
    if focus.pid == std::process::id() {
        return None;
    }
    let path = executable(focus.pid)?;
    (Focus::current() == Some(focus)).then(|| (focus, path_key(&path)))
}

#[derive(Default)]
pub struct Observer {
    cached: Option<(Focus, String, std::time::Instant)>,
    buf: Vec<u16>,
}
impl Observer {
    fn lookup(&mut self, focus: Focus) -> Option<&str> {
        if !self
            .cached
            .as_ref()
            .is_some_and(|(last, _, time)| focus == *last && time.elapsed().as_millis() < 750)
        {
            self.cached = None;
            self.buf.resize(32768, 0);
            let path = query_path(focus.pid, &mut self.buf)?;
            self.cached = Some((focus, path_key(&path), std::time::Instant::now()));
        }
        self.cached.as_ref().map(|(_, path, _)| path.as_str())
    }
    pub fn inspect(
        &mut self,
        full: bool,
        require_full: bool,
        exclude: &BTreeSet<String>,
    ) -> Option<(Focus, String)> {
        let f = if full || require_full {
            fullscreen()?.0
        } else {
            Focus::current()?
        };
        if f.pid == std::process::id() {
            return None;
        }
        let path = if full {
            if !exclude.is_empty() && exclude.contains(self.lookup(f)?) {
                return None;
            }
            String::new()
        } else {
            self.lookup(f)?.to_owned()
        };
        (Focus::current() == Some(f)).then_some((f, path))
    }
}

#[derive(Serialize)]
pub struct Diagnosis {
    path: Option<String>,
    full: bool,
}
use std::sync::atomic::{AtomicU64, Ordering};
static INSPECTION: AtomicU64 = AtomicU64::new(0);
#[tauri::command]
pub fn cancel_diagnosis() {
    INSPECTION.fetch_add(1, Ordering::Relaxed);
}
#[tauri::command]
pub async fn diagnose() -> Result<Diagnosis, String> {
    let request = INSPECTION.fetch_add(1, Ordering::Relaxed) + 1;
    tauri::async_runtime::spawn_blocking(move || {
        let mut buf = vec![0u16; 32768];
        for _ in 0..150 {
            std::thread::sleep(std::time::Duration::from_millis(100));
            if INSPECTION.load(Ordering::Relaxed) != request {
                break;
            }
            if let Some(f) = Focus::current() {
                if f.pid == std::process::id() {
                    continue;
                }
                // Diagnostics display the original spelling, not the watcher's lookup key.
                let path = query_path(f.pid, &mut buf);
                let full = fullscreen().is_some_and(|(id, _)| id == f);
                if Focus::current() == Some(f) {
                    return Ok(Diagnosis { path, full });
                }
            }
        }
        Err("noWindow".into())
    })
    .await
    .map_err(|e| e.to_string())?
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
    pub bucket: Option<crate::native::Bucket>,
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
        // Some visible foreground windows do not appear in EnumWindows.
        // Include the actual focused process, even if its title is empty.
        if let Some(focus) = Focus::current() {
            if focus.pid != std::process::id() && IsWindowVisible(focus.window as HWND) != 0 {
                ids.insert(focus.pid);
            }
        }
    }
    let mut buf = vec![0u16; 32768];
    let mut paths: Vec<_> = ids
        .into_iter()
        .filter_map(|pid| query_path(pid, &mut buf))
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
            lpstrFilter: w!("EXE (*.exe)\0*.exe\0"),
            lpstrFile: buffer.as_mut_ptr(),
            nMaxFile: buffer.len() as u32,
            Flags: OFN_FILEMUSTEXIST | OFN_PATHMUSTEXIST | OFN_NOCHANGEDIR | OFN_EXPLORER,
            ..Default::default()
        };
        if GetOpenFileNameW(&mut dialog) == 0 {
            return match CommDlgExtendedError() {
                0 => Ok(None),
                code => Err(format!("dialogError ({code})")),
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
                    source_id: None,
                    options: Default::default(),
                    disabled: false,
                    flex: vec![],
                    double: vec![],
                    hold: vec![],
                    name: "A".into(),
                    paths: vec![r"C:\A\Game.exe".into(), r"C:\A\client.exe".into()],
                    selected: vec![Chord { mods: 1, key: 9 }],
                },
                Game {
                    source_id: None,
                    options: Default::default(),
                    disabled: false,
                    flex: vec![],
                    double: vec![],
                    hold: vec![],
                    name: "B".into(),
                    paths: vec![r"D:\B\Game.exe".into()],
                    selected: vec![Chord { mods: 0, key: 20 }],
                },
            ],
            selected: vec![],
            ..Default::default()
        }
    }

    #[test]
    fn old_profiles_and_independent_game_overrides() {
        let legacy = serde_json::json!({"automatic":true,"selected":[{"key":9,"mods":1}],
          "games":[{"name":"Sample","paths":["C:\\Game.exe"],"selected":[{"key":9,"mods":1}],
          "hold":[{"key":9,"mods":1}]}]});
        let mut cfg: Config = serde_json::from_value(legacy).unwrap();
        let path = path_key(r"C:\Game.exe");
        let before = cfg.targets().unwrap()[&path].1;
        assert_eq!((before.double_ms, before.hold_ms), (400, 800));
        assert_ne!(before.masks[9] >> 48, 0);
        cfg.games[0].options.hold_ms = Some(1500);
        cfg.games[0].source_id = Some("steam:123".into());
        cfg.no_replay = true;
        let encoded = serde_json::to_string(&cfg).unwrap();
        let restored: Config = serde_json::from_str(&encoded).unwrap();
        let after = restored.targets().unwrap()[&path].1;
        assert_eq!(restored.rules().unwrap().hold_ms, 800);
        assert_eq!(after.hold_ms, 1500);
        assert_eq!(after.masks[9] >> 48, 0);
        assert_eq!(restored.games[0].source_id.as_deref(), Some("steam:123"));
        cfg.games[0].source_id = Some("bad\nsource".into());
        assert!(cfg.validate().is_err());
    }

    #[test]
    fn platform_source_must_be_unique_even_for_disabled_games() {
        let mut c = config();
        c.games[0].source_id = Some("steam:123".into());
        c.games[1].source_id = Some("steam:123".into());
        c.games[1].disabled = true;
        assert_eq!(c.validate().unwrap_err(), "duplicateSource");
        c.games[1].source_id = Some("gog:123".into());
        assert!(c.validate().is_ok());
        c.games[1].source_id = None;
        assert!(c.validate().is_ok());
    }

    #[test]
    fn exclusions_are_normalized_and_deduplicated_before_watching() {
        let mut c = config();
        c.exclude = vec!["C:/Media/Video.EXE".into(), r"D:\Media\Video.exe".into()];
        let paths = c.validate().unwrap();
        assert!(paths.contains(r"c:\media\video.exe"));
        assert!(paths.contains(r"d:\media\video.exe"));
        assert!(!paths.contains(r"e:\media\video.exe"));
        c.exclude.push(r"c:\media\VIDEO.exe".into());
        assert_eq!(c.validate().unwrap_err(), "duplicatePath");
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
    fn validate_before_import_and_ignore_disabled_games() {
        for raw in [
            r"\\bad.exe",
            r"C:\..\Other.exe",
            r"C:\dir:bad\g.exe",
            r"C:\.exe",
            r"C:\test.\Game.exe",
        ] {
            assert!(!path_ok(raw));
        }
        assert!(path_ok(r"\\server\share\A.exe"));
        let mut c = config();
        c.games[0].disabled = true;
        assert_eq!(c.targets().unwrap().len(), 1);
        c.games[0].paths[0] = r"\\bad.exe".into();
        assert!(validate_config(c).is_err());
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
            rules: EMPTY,
            bucket: None,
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
                .unwrap_or(EMPTY)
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
        assert_eq!(rules(&guard).masks[20], 1);
        assert_eq!(rules(&guard).masks[9], 0);
        guard.refresh(Some((b, path_key("D:/other/Game.exe"))));
        assert!(guard.status(false).game.is_none());
        guard.refresh(Some((a, path_key("C:/A/client.exe"))));
        assert_eq!(rules(&guard).masks[9], 2);
        guard.stop().unwrap();
        guard.refresh(Some((a, path_key("C:/A/Game.exe"))));
        assert!(!guard.active());
        assert_eq!(guard.tray_label(), "未开启");
        assert!(guard.status(true).config.is_none());
    }

    #[test]
    #[ignore = "requires an interactive Windows desktop with a visible foreground window"]
    fn live_foreground_is_resolvable() {
        // The two calls sample the desktop independently. Retry only a focus
        // transition, never a missing entry for a stable visible window.
        for _ in 0..30 {
            if let Some((focus, path)) = foreground() {
                let visible = || unsafe { IsWindowVisible(focus.window as HWND) != 0 };
                if visible() {
                    let apps = tauri::async_runtime::block_on(running_apps());
                    if Focus::current() == Some(focus) && visible() {
                        assert!(Path::new(&path).is_absolute());
                        assert!(path.ends_with(".exe"));
                        assert!(apps.iter().any(|p| path_key(p) == path));
                        return;
                    }
                }
            }
            std::thread::sleep(std::time::Duration::from_millis(50));
        }
        panic!("No stable, accessible foreground application");
    }

    #[test]
    fn resolves_current_process_path() {
        assert_eq!(
            path_key(&executable(std::process::id()).unwrap()),
            path_key(&std::env::current_exe().unwrap().to_string_lossy())
        );
    }
}
