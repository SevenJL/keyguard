use crate::games::{Binding, Focus};
use crate::keys::{self, Action, Chord, Keyboard};
use serde::Serialize;
use std::{
    cell::RefCell,
    io,
    ptr::null_mut,
    sync::{
        atomic::{AtomicU64, Ordering},
        mpsc, Arc, RwLock,
    },
    thread::{self, JoinHandle},
};
use windows_sys::Win32::{
    Foundation::{GetLastError, ERROR_HOTKEY_ALREADY_REGISTERED, LPARAM, LRESULT, WPARAM},
    System::{LibraryLoader::GetModuleHandleW, Threading::GetCurrentThreadId},
    UI::{
        Input::KeyboardAndMouse::{GetAsyncKeyState, RegisterHotKey, UnregisterHotKey},
        WindowsAndMessaging::*,
    },
};

#[derive(Serialize)]
pub struct Scan {
    checked: usize,
    busy: Vec<Chord>,
    unknown: usize,
}

// Use a short-lived thread with its own hotkey namespace. Never synthesize a press.
pub fn probe() -> Result<Scan, String> {
    let mut scan = Scan {
        checked: 0,
        busy: Vec::new(),
        unknown: 0,
    };
    for c in keys::candidates() {
        scan.checked += 1;
        unsafe {
            if RegisterHotKey(null_mut(), 1, c.mods.into(), c.key.into()) != 0 {
                if UnregisterHotKey(null_mut(), 1) == 0 {
                    return Err(format!(
                        "无法释放探测热键，扫描已停止 ({})",
                        io::Error::last_os_error()
                    ));
                }
            } else if GetLastError() == ERROR_HOTKEY_ALREADY_REGISTERED {
                scan.busy.push(c);
            } else {
                scan.unknown += 1;
            }
        }
    }
    Ok(scan)
}

pub struct Controls {
    pub binding: RwLock<Option<Binding>>,
    pub count: AtomicU64,
}

struct Session {
    keyboard: Keyboard,
    controls: Arc<Controls>,
}
thread_local! {
    static SESSION: RefCell<Option<Session>> = const { RefCell::new(None) };
}

// WH_KEYBOARD_LL runs on the thread that installed it. Never wait for the UI here.
unsafe extern "system" fn hook(code: i32, wp: WPARAM, lp: LPARAM) -> LRESULT {
    if code == 0 && lp != 0 {
        let data = &*(lp as *const KBDLLHOOKSTRUCT);
        if let Ok(key) = u8::try_from(data.vkCode) {
            let block = SESSION.with(|state| {
                let Ok(mut guard) = state.try_borrow_mut() else {
                    return false;
                };
                let Some(s) = guard.as_mut() else {
                    return false;
                };
                let up = data.flags & LLKHF_UP != 0;
                let binding = s.controls.binding.try_read().ok();
                let rules = binding
                    .as_deref()
                    .and_then(Option::as_ref)
                    .filter(|b| b.applies(Focus::current))
                    .map_or(&[0; 256], |b| &b.rules);
                match s.keyboard.event(rules, key, up) {
                    Action::Block => {
                        s.controls.count.fetch_add(1, Ordering::Relaxed);
                        true
                    }
                    Action::Repeat => true,
                    Action::Pass => false,
                    Action::Stop => {
                        PostQuitMessage(0);
                        true
                    }
                }
            });
            if block {
                return 1;
            }
        }
    }
    CallNextHookEx(null_mut(), code, wp, lp)
}

pub struct Worker {
    pub controls: Arc<Controls>,
    id: u32,
    thread: JoinHandle<()>,
}

impl Worker {
    pub fn start(binding: Option<Binding>) -> Result<Self, String> {
        let controls = Arc::new(Controls {
            binding: RwLock::new(binding),
            count: AtomicU64::new(0),
        });
        let shared = controls.clone();
        let (tx, rx) = mpsc::channel();
        let thread = thread::Builder::new()
            .name("keyguard-hook".into())
            .spawn(move || unsafe {
                let mut msg = MSG::default();
                PeekMessageW(&mut msg, null_mut(), 0, 0, PM_NOREMOVE);
                let held = std::array::from_fn(|i| GetAsyncKeyState(i as i32) < 0);
                SESSION.set(Some(Session {
                    keyboard: Keyboard::new(held),
                    controls: shared,
                }));
                let handle =
                    SetWindowsHookExW(WH_KEYBOARD_LL, Some(hook), GetModuleHandleW(null_mut()), 0);
                if handle.is_null() {
                    let _ = tx.send(Err(format!(
                        "无法开启键盘保护 ({})",
                        io::Error::last_os_error()
                    )));
                    return;
                }
                if tx.send(Ok(GetCurrentThreadId())).is_ok() {
                    while GetMessageW(&mut msg, null_mut(), 0, 0) > 0 {
                        TranslateMessage(&msg);
                        DispatchMessageW(&msg);
                    }
                }
                UnhookWindowsHookEx(handle);
                SESSION.set(None);
            })
            .map_err(|e| e.to_string())?;
        let id = rx.recv().map_err(|e| e.to_string())??;
        Ok(Self {
            controls,
            id,
            thread,
        })
    }

    pub fn active(&self) -> bool {
        !self.thread.is_finished()
    }

    pub fn stop(&self) -> Result<(), String> {
        if self.active()
            && unsafe { PostThreadMessageW(self.id, WM_QUIT, 0, 0) } == 0
            && self.active()
        {
            return Err("无法停止保护，请退出 KeyGuard".into());
        }
        while !self.thread.is_finished() {
            thread::sleep(std::time::Duration::from_millis(1));
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn real_hotkey_is_detected_and_released() {
        let c = Chord { mods: 7, key: 135 };
        unsafe {
            assert_ne!(
                RegisterHotKey(null_mut(), 7, c.mods.into(), c.key.into()),
                0
            );
            let scan = thread::spawn(probe).join().unwrap().unwrap();
            assert_ne!(UnregisterHotKey(null_mut(), 7), 0);
            assert!(scan.busy.contains(&c));
            println!(
                "{} candidates, {} busy including test, {} unknown",
                scan.checked,
                scan.busy.len(),
                scan.unknown
            );
            assert!(!thread::spawn(probe)
                .join()
                .unwrap()
                .unwrap()
                .busy
                .contains(&c));
        }
    }

    #[test]
    fn start_and_remove_empty_hook() {
        let worker = Worker::start(None).unwrap();
        assert!(worker.active());
        worker.stop().unwrap();
    }
}
