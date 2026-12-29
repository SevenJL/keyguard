//! A pause is tied to real process lifetimes in this Windows session.
//! Keep read-only handles, not PIDs: a PID can be reused after a game exits.
use crate::{games::path_key, Guard, Shared, Status};
use std::{
    collections::BTreeSet,
    os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle},
    sync::Arc,
};
use windows_sys::Win32::{
    Foundation::{
        GetLastError, ERROR_INVALID_PARAMETER, ERROR_NO_MORE_FILES, FILETIME, INVALID_HANDLE_VALUE,
        WAIT_OBJECT_0, WAIT_TIMEOUT,
    },
    System::{
        Diagnostics::ToolHelp::{
            CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
            TH32CS_SNAPPROCESS,
        },
        RemoteDesktop::ProcessIdToSessionId,
        Threading::{
            GetProcessTimes, OpenProcess, QueryFullProcessImageNameW, WaitForSingleObject,
            PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SYNCHRONIZE,
        },
    },
};

const UNAVAILABLE: &str = "processUnavailable";

pub(crate) struct Session {
    paths: BTreeSet<String>,
    handles: Vec<OwnedHandle>,
}

fn times(handle: &OwnedHandle) -> Result<(u64, u64), &'static str> {
    let mut times = [FILETIME::default(); 4];
    let [start, end, kernel, user] = &mut times;
    if unsafe { GetProcessTimes(handle.as_raw_handle(), start, end, kernel, user) } == 0 {
        return Err(UNAVAILABLE);
    }
    let ticks = |v: FILETIME| ((v.dwHighDateTime as u64) << 32) | u64::from(v.dwLowDateTime);
    Ok((ticks(*start), ticks(*end)))
}

fn session_id(pid: u32) -> Result<u32, &'static str> {
    let mut session = 0;
    if unsafe { ProcessIdToSessionId(pid, &mut session) } == 0 {
        return Err(UNAVAILABLE);
    }
    Ok(session)
}

// ToolHelp includes processes with no visible window. Only open candidates
// with a matching basename, then require the exact normalized image path.
fn running(paths: &BTreeSet<String>, latest: u64) -> Result<Vec<OwnedHandle>, &'static str> {
    let names: BTreeSet<_> = paths.iter().filter_map(|s| s.rsplit('\\').next()).collect();
    let me = std::process::id();
    let desktop = session_id(me)?;
    let mut matched = Vec::new();
    let mut buf = Vec::<u16>::new();
    unsafe {
        let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snapshot == INVALID_HANDLE_VALUE {
            return Err(UNAVAILABLE);
        }
        let snapshot = OwnedHandle::from_raw_handle(snapshot);
        let mut entry = PROCESSENTRY32W {
            dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32,
            ..Default::default()
        };
        let mut more = Process32FirstW(snapshot.as_raw_handle(), &mut entry);
        while more != 0 {
            let pid = entry.th32ProcessID;
            let len = entry
                .szExeFile
                .iter()
                .position(|v| *v == 0)
                .unwrap_or(entry.szExeFile.len());
            if pid != me
                && names.contains(
                    String::from_utf16_lossy(&entry.szExeFile[..len])
                        .to_lowercase()
                        .as_str(),
                )
            {
                let raw = OpenProcess(
                    PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_SYNCHRONIZE,
                    0,
                    pid,
                );
                if raw.is_null() {
                    // The process may have gone away since the snapshot.
                    if GetLastError() != ERROR_INVALID_PARAMETER && session_id(pid)? == desktop {
                        return Err(UNAVAILABLE);
                    }
                } else {
                    let handle = OwnedHandle::from_raw_handle(raw);
                    if session_id(pid)? == desktop && times(&handle)?.0 <= latest {
                        buf.resize(32768, 0);
                        let mut n = buf.len() as u32;
                        if QueryFullProcessImageNameW(raw, 0, buf.as_mut_ptr(), &mut n) == 0 {
                            return Err(UNAVAILABLE);
                        }
                        let image =
                            String::from_utf16(&buf[..n as usize]).map_err(|_| UNAVAILABLE)?;
                        if paths.contains(&path_key(&image))
                            && WaitForSingleObject(raw, 0) == WAIT_TIMEOUT
                        {
                            matched.push(handle);
                        }
                    }
                }
            }
            more = Process32NextW(snapshot.as_raw_handle(), &mut entry);
        }
        if GetLastError() != ERROR_NO_MORE_FILES {
            return Err(UNAVAILABLE);
        }
    }
    Ok(matched)
}

impl Session {
    fn start(paths: &[String]) -> Result<Self, &'static str> {
        let paths = paths.iter().map(|p| path_key(p)).collect();
        let handles = running(&paths, u64::MAX)?;
        if handles.is_empty() {
            return Err("gameNotRunning");
        }
        Ok(Self { paths, handles })
    }

    // The ordinary tick only checks existing handles with a zero timeout.
    // On exit, accept a replacement only if its lifetime overlaps the old
    // group. A fast relaunch after a complete exit begins a fresh session.
    fn poll(&self) -> Result<Option<Self>, &'static str> {
        let mut last_exit = 0;
        for handle in &self.handles {
            match unsafe { WaitForSingleObject(handle.as_raw_handle(), 0) } {
                WAIT_TIMEOUT => return Ok(None),
                WAIT_OBJECT_0 => last_exit = last_exit.max(times(handle)?.1),
                _ => return Err(UNAVAILABLE),
            }
        }
        let handles = running(&self.paths, last_exit)?;
        Ok(Some(Self {
            paths: self.paths.clone(),
            handles,
        }))
    }
}

impl Guard {
    fn pause_paths(&self, name: &str) -> Result<Vec<String>, &'static str> {
        if !self.active() || !self.config.automatic || self.suspended.contains(name) {
            return Err("inactive");
        }
        self.config
            .games
            .iter()
            .find(|g| g.name == name && !g.disabled && !g.selected.is_empty())
            .map(|game| game.paths.clone())
            .ok_or("inactive")
    }
}

#[tauri::command]
pub async fn pause_until_exit(
    state: tauri::State<'_, Shared>,
    name: String,
) -> Result<Status, String> {
    let (generation, paths) = {
        let g = state.lock().unwrap();
        (g.generation, g.pause_paths(&name)?)
    };
    let session = tauri::async_runtime::spawn_blocking(move || Session::start(&paths))
        .await
        .map_err(|_| UNAVAILABLE)??;
    let mut g = state.lock().unwrap();
    if generation != g.generation {
        return Err("inactive".into());
    }
    g.suspend(&name, true)?;
    g.until_exit.insert(name, Arc::new(session));
    Ok(g.status(false))
}

pub fn poll(state: &Shared) {
    let pending = {
        let g = state.lock().unwrap();
        if !g.active() || g.until_exit.is_empty() {
            return;
        }
        g.until_exit.clone()
    };
    for (name, session) in pending {
        // Unknown status must never be interpreted as an exit. Retry at the
        // next tick; the normal manual resume control is always available.
        let Ok(Some(next)) = session.poll() else {
            continue;
        };
        let mut g = state.lock().unwrap();
        if !g
            .until_exit
            .get(&name)
            .is_some_and(|s| Arc::ptr_eq(s, &session))
        {
            continue;
        }
        if next.handles.is_empty() {
            g.resume_game(&name);
        } else {
            g.until_exit.insert(name, Arc::new(next));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::{Child, Command, Stdio};

    // The child process waits for its parent's pipe to close. No global
    // process names, keyboard events, window focus or real games are needed.
    #[test]
    fn wait_for_parent() {
        if std::env::var_os("KEYGUARD_WAIT_FOR_TEST_PARENT").is_some() {
            std::io::copy(&mut std::io::stdin(), &mut std::io::sink()).unwrap();
        }
    }

    fn child() -> Child {
        Command::new(std::env::current_exe().unwrap())
            .args(["--exact", "exit_pause::tests::wait_for_parent"])
            .env("KEYGUARD_WAIT_FOR_TEST_PARENT", "1")
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .spawn()
            .unwrap()
    }

    #[test]
    fn process_pause_follows_overlaps_but_not_relaunches() {
        let image = std::env::current_exe().unwrap();
        let missing = format!("C:/Absent/{}", image.file_name().unwrap().to_string_lossy());
        let path = image.to_string_lossy().into_owned();
        let mut first = child();
        assert!(matches!(
            Session::start(std::slice::from_ref(&missing)),
            Err("gameNotRunning")
        ));
        let session = Session::start(&[missing, path]).unwrap();
        assert_eq!(session.handles.len(), 1);
        let mut second = child();
        assert!(session.poll().unwrap().is_none());
        // Child::wait closes the pipe, letting the process exit normally.
        assert!(first.wait().unwrap().success());
        let next = session.poll().unwrap().unwrap();
        assert_eq!(next.handles.len(), 1);
        assert!(next.poll().unwrap().is_none());
        assert!(second.wait().unwrap().success());
        std::thread::sleep(std::time::Duration::from_millis(40));
        let mut fresh = child();
        assert!(next.poll().unwrap().unwrap().handles.is_empty());
        assert!(fresh.wait().unwrap().success());
    }

    #[test]
    fn exit_pause_tracks_rename_and_manual_resume() {
        let config = serde_json::from_value(serde_json::json!({
            "automatic":true,"selected":[],"games":[
                {"name":"A","paths":["C:\\Games\\a.exe"],"selected":[{"mods":1,"key":9}]}
            ]
        }))
        .unwrap();
        let mut g = Guard {
            config,
            ..Default::default()
        };
        let session = Arc::new(Session {
            paths: BTreeSet::new(),
            handles: vec![],
        });
        g.suspended.insert("A".into());
        g.until_exit.insert("A".into(), session.clone());
        let mut edited = g.config.clone();
        edited.games[0].name = "B".into();
        edited.games[0].paths = vec!["C:\\Moved\\b.exe".into()];
        g.reconcile_profiles(&edited);
        g.config = edited;
        assert!(Arc::ptr_eq(&g.until_exit["B"], &session));
        assert!(g.suspended.contains("B"));
        assert!(!g.until_exit.contains_key("A"));
        g.resume_game("B");
        assert!(g.until_exit.is_empty() && g.suspended.is_empty());
        g.suspended.insert("B".into());
        g.until_exit.insert("B".into(), session);
        g.stop().unwrap();
        assert!(g.until_exit.is_empty() && g.suspended.is_empty());
    }
}
