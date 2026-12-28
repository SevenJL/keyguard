//! Short, foreground-only shortcut picker. No stream of keys leaves the callback.
use crate::keys::{self, Chord, Keyboard, ALT, CTRL, LWIN, RWIN, SHIFT, WIN};
use std::{
    cell::RefCell,
    ptr::null_mut,
    sync::atomic::{AtomicBool, Ordering},
    time::{Duration, Instant},
};
use windows_sys::Win32::{
    Foundation::{LPARAM, LRESULT, WPARAM},
    System::LibraryLoader::GetModuleHandleW,
    UI::{Input::KeyboardAndMouse::GetAsyncKeyState, WindowsAndMessaging::*},
};

#[tauri::command]
pub fn test_rule(chord: Chord, selected: Vec<Chord>) -> Result<Option<Chord>, String> {
    if !chord.allowed() {
        return Err("Unsupported shortcut".into());
    }
    if selected.is_empty() {
        return Ok(None);
    }
    let rules = keys::compile(&selected)?;
    let mut kb = Keyboard::new([false; 256]);
    let mut win = None;
    for (flag, key) in [(CTRL, 162), (ALT, 164), (SHIFT, 160), (WIN, LWIN)] {
        if chord.mods & flag != 0 {
            kb.event(&rules, key, false);
            if flag == WIN {
                win = kb.hit;
            }
        }
    }
    kb.event(&rules, chord.key, false);
    Ok(kb.hit.or(win))
}

struct Picker {
    owner: usize,
    keyboard: Keyboard,
    win: bool,
    result: Option<Chord>,
    finished: bool,
    deadline: Instant,
}

impl Picker {
    fn new(owner: usize) -> Self {
        Self {
            owner,
            keyboard: Keyboard::new([false; 256]),
            win: false,
            result: None,
            finished: false,
            deadline: Instant::now() + Duration::from_secs(8),
        }
    }
    fn key(&mut self, key: u8, up: bool) -> bool {
        if let Some(c) = self.result {
            if key == c.key {
                self.finished = up;
                return true;
            }
            return false;
        }
        self.keyboard.event(&[0; 256], key, up);
        let mods = self.keyboard.modifiers();
        if matches!(key, LWIN | RWIN) {
            if up && self.win {
                self.result = Some(Chord { key: LWIN, mods: 0 });
                self.finished = true;
            }
            self.win = !up;
            return true;
        }
        if up || matches!(key, 160..=165) {
            return false;
        }
        let c = Chord { key, mods };
        if !c.allowed() {
            self.finished = true;
            return !c.escape_route();
        }
        self.result = Some(c);
        true
    }

    fn listening(&self) -> bool {
        !self.finished
            && !CANCEL.load(Ordering::Relaxed)
            && Instant::now() < self.deadline
            && unsafe { GetForegroundWindow() as usize == self.owner }
    }
}

static BUSY: AtomicBool = AtomicBool::new(false);
static CANCEL: AtomicBool = AtomicBool::new(false);
thread_local! {
    static PICKER: RefCell<Option<Picker>> = const {RefCell::new(None)};
}

unsafe extern "system" fn one_key(code: i32, wp: WPARAM, lp: LPARAM) -> LRESULT {
    if code == 0 && lp != 0 {
        let data = &*(lp as *const KBDLLHOOKSTRUCT);
        if PICKER.with(|cell| {
            let Ok(mut slot) = cell.try_borrow_mut() else {
                return false;
            };
            let Some(p) = slot.as_mut() else { return false };
            if !p.listening() {
                p.finished = true;
                return false;
            }
            p.key(data.vkCode as u8, data.flags & LLKHF_UP != 0)
        }) {
            return 1;
        }
    }
    CallNextHookEx(null_mut(), code, wp, lp)
}

fn listen(owner: usize) -> Result<Option<Chord>, String> {
    unsafe {
        if GetForegroundWindow() as usize != owner {
            return Ok(None);
        }
        let mut msg = MSG::default();
        // A modifier may already be down when the user clicks Record.
        // In particular, Ctrl + Shift + F11 must still reach the emergency stop.
        let mut picker = Picker::new(owner);
        for key in [LWIN, RWIN, 160, 161, 162, 163, 164, 165] {
            if GetAsyncKeyState(key.into()) < 0 {
                picker.keyboard.event(&[0; 256], key, false);
            }
        }
        let hook = SetWindowsHookExW(
            WH_KEYBOARD_LL,
            Some(one_key),
            GetModuleHandleW(null_mut()),
            0,
        );
        if hook.is_null() {
            return Err(std::io::Error::last_os_error().to_string());
        }
        PICKER.set(Some(picker));
        while PICKER.with(|slot| slot.borrow().as_ref().is_some_and(Picker::listening)) {
            // Pump the installing thread's messages, including sent hook callbacks.
            PeekMessageW(&mut msg, null_mut(), 0, 0, PM_REMOVE);
            std::thread::sleep(Duration::from_millis(4));
        }
        UnhookWindowsHookEx(hook);
        let p = PICKER.take().unwrap();
        if p.finished && !CANCEL.load(Ordering::Relaxed) && GetForegroundWindow() as usize == owner
        {
            Ok(p.result)
        } else {
            Ok(None)
        }
    }
}

#[tauri::command]
pub fn cancel_capture() {
    CANCEL.store(true, Ordering::Relaxed);
}

#[tauri::command]
pub async fn capture(window: tauri::Window) -> Result<Option<Chord>, String> {
    let owner = window.hwnd().map_err(|e| e.to_string())?.0 as usize;
    if BUSY.swap(true, Ordering::AcqRel) {
        return Err("Already recording".into());
    }
    CANCEL.store(false, Ordering::Relaxed);
    let result = tauri::async_runtime::spawn_blocking(move || listen(owner)).await;
    BUSY.store(false, Ordering::Release);
    result.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn shortcut_picker_does_not_accept_text_or_recovery_keys() {
        let mut p = Picker::new(0);
        assert!(p.key(b'X', false));
        assert!(p.finished && p.result.is_none());
        let mut p = Picker::new(0);
        p.key(162, false);
        p.key(160, false);
        assert!(!p.key(122, false));
        assert!(p.finished && p.result.is_none());
    }
    #[test]
    fn picker_and_rule_simulation() {
        let mut p = Picker::new(0);
        p.key(164, false);
        assert!(p.key(115, false));
        assert!(p.key(115, true));
        let c = p.result.unwrap();
        assert_eq!(
            c,
            Chord {
                mods: ALT,
                key: 115
            }
        );
        assert_eq!(test_rule(c, vec![c]).unwrap(), Some(c));
        assert_eq!(test_rule(c, vec![]).unwrap(), None);
        let w = Chord { mods: 0, key: LWIN };
        assert_eq!(
            test_rule(
                Chord {
                    mods: WIN,
                    key: b'D'
                },
                vec![w]
            )
            .unwrap(),
            Some(w)
        );
        let mut p = Picker::new(0);
        p.key(RWIN, false);
        p.key(RWIN, true);
        assert_eq!(p.result, Some(w));
    }
}
