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

#[derive(serde::Serialize)]
pub struct Outcome {
    pub main: Option<Chord>,
    pub win: bool,
    pub trigger: bool,
    pub whitelisted: bool,
    pub unavailable: bool,
    pub once: Option<Chord>,
}

#[tauri::command]
pub fn test_rule(
    chord: Chord,
    selected: Vec<Chord>,
    flex: Vec<Chord>,
    whitelist: Option<Vec<Chord>>,
) -> Result<Outcome, String> {
    simulate(
        chord,
        selected,
        flex,
        crate::native::pass_trigger(),
        whitelist.unwrap_or_default(),
    )
}

fn simulate(
    chord: Chord,
    selected: Vec<Chord>,
    flex: Vec<Chord>,
    pass_key: u8,
    whitelist: Vec<Chord>,
) -> Result<Outcome, String> {
    preview(chord, selected, flex, pass_key, whitelist, |_| false)
}

#[tauri::command]
pub fn explain_rule(
    state: tauri::State<'_, crate::Shared>,
    chord: Chord,
    selected: Vec<Chord>,
    flex: Vec<Chord>,
    whitelist: Vec<Chord>,
) -> Result<Outcome, String> {
    let controls = {
        let g = state.lock().unwrap();
        g.worker
            .as_ref()
            .filter(|w| w.active())
            .map(|w| w.controls.clone())
    };
    preview(
        chord,
        selected,
        flex,
        crate::native::pass_trigger(),
        whitelist,
        |hit| {
            controls
                .as_ref()
                .is_some_and(|c| c.pending_pass(hit).is_some())
        },
    )
}

fn preview(
    chord: Chord,
    selected: Vec<Chord>,
    flex: Vec<Chord>,
    pass_key: u8,
    whitelist: Vec<Chord>,
    pending_pass: impl Fn(Chord) -> bool,
) -> Result<Outcome, String> {
    if !chord.allowed() {
        return Err("invalidRule".into());
    }
    let rules = if selected.is_empty() {
        keys::EMPTY
    } else {
        keys::build(&selected, &flex)?
    };
    let rules = keys::RuleOptions {
        whitelist,
        ..Default::default()
    }
    .configure(rules, false)?;
    let mut kb = Keyboard::new([false; 256]);
    let mut win = None;
    let mut once = None;
    for (flag, key) in [(CTRL, 162), (ALT, 164), (SHIFT, 160), (WIN, LWIN)] {
        if chord.mods & flag != 0 {
            kb.event(&rules, key, false);
            if flag == WIN {
                if kb.hit.is_some_and(&pending_pass) {
                    once = kb.hit;
                    kb.allow_press(key);
                } else {
                    win = kb.hit;
                }
            }
        }
    }
    let trigger = kb.trigger(chord.key, pass_key);
    if !trigger {
        kb.event(&rules, chord.key, false);
    }
    if once.is_none() {
        once = kb.hit.filter(|&hit| kb.can_pass(hit) && pending_pass(hit));
    }
    Ok(Outcome {
        once,
        trigger,
        whitelisted: !trigger && rules.exempts(chord),
        unavailable: kb.hit.is_some_and(|hit| !kb.can_pass(hit)),
        main: kb.hit,
        win: win.is_some(),
    })
}

struct Picker {
    owner: usize,
    keyboard: Keyboard,
    win: Option<u8>,
    mixed: bool,
    result: Option<Chord>,
    finished: bool,
    deadline: Instant,
}

impl Picker {
    fn new(owner: usize) -> Self {
        Self {
            owner,
            keyboard: Keyboard::new([false; 256]),
            win: None,
            mixed: false,
            result: None,
            finished: false,
            deadline: Instant::now() + Duration::from_secs(8),
        }
    }
    fn key(&mut self, key: u8, up: bool) -> bool {
        self.keyboard.event(&keys::EMPTY, key, up);
        let mods = self.keyboard.modifiers();
        if !up && (Chord { mods, key }).escape_route() {
            self.result = None;
            self.finished = true;
            return false;
        }
        if let Some(c) = self.result {
            if key == c.key {
                self.finished = up;
                return true;
            }
            return false;
        }
        if matches!(key, LWIN | RWIN) {
            if up {
                // Never swallow a release whose press preceded capture.
                if self.win != Some(key) {
                    return false;
                }
                if !self.mixed && mods == 0 {
                    self.result = Some(Chord { key: LWIN, mods: 0 });
                }
                self.finished = true;
            } else {
                self.mixed |= mods & !WIN != 0 || self.win.is_some_and(|vk| vk != key);
                self.win = Some(key);
            }
            return true;
        }
        if self.win.is_some() && matches!(key, 160..=165) {
            self.mixed = true;
        }
        if up || matches!(key, 160..=165) {
            return false;
        }
        let c = Chord { key, mods };
        if !c.allowed() {
            self.finished = true;
            return true;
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
        // Require a clean boundary, including non-modifiers held before the click.
        if (8..=254).any(|key| GetAsyncKeyState(key) < 0) {
            return Err("releaseKeys".into());
        }
        let picker = Picker::new(owner);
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
    fn release_without_press_and_mixed_win_are_safe() {
        let mut p = Picker::new(0);
        assert!(!p.key(LWIN, true));
        p.key(162, false);
        p.key(LWIN, false);
        p.key(LWIN, true);
        assert!(p.finished && p.result.is_none());
    }
    #[test]
    fn reserved_keys_interrupt_capture_even_while_holding_f11() {
        let mut p = Picker::new(0);
        assert!(p.key(122, false));
        p.key(162, false);
        p.key(160, false);
        assert!(!p.key(122, false));
        assert!(p.finished && p.result.is_none());
    }
    #[test]
    fn practice_shows_exceptions_but_keeps_pass_trigger_priority() {
        let trigger = Chord {
            mods: CTRL | SHIFT,
            key: 120,
        };
        let base = Chord {
            mods: CTRL,
            key: 120,
        };
        for (key, whitelisted) in [(0, true), (120, false)] {
            let result = simulate(trigger, vec![base], vec![base], key, vec![trigger]).unwrap();
            assert_eq!(result.whitelisted, whitelisted);
            assert_eq!(result.trigger, !whitelisted);
            assert_eq!(result.main, None);
        }
    }

    #[test]
    fn simulate_uses_pass_priority_and_hidden_win() {
        let pass = Chord {
            mods: CTRL | SHIFT,
            key: 120,
        };
        let out = simulate(pass, vec![pass], vec![], 120, vec![]).unwrap();
        assert!(out.trigger && out.main.is_none());
        let desktop = Chord {
            mods: WIN,
            key: b'D',
        };
        let out = simulate(
            desktop,
            vec![Chord { mods: 0, key: LWIN }, desktop],
            vec![],
            120,
            vec![],
        )
        .unwrap();
        assert!(out.win && out.unavailable && out.main == Some(desktop));
        let flex = vec![Chord { mods: ALT, key: 9 }, Chord { mods: CTRL, key: 9 }];
        let out = simulate(
            Chord {
                mods: CTRL | ALT,
                key: 9,
            },
            flex.clone(),
            flex,
            0,
            vec![],
        )
        .unwrap();
        assert_eq!(out.main, Some(Chord { mods: CTRL, key: 9 }));
    }

    #[test]
    fn diagnostic_pass_is_targeted_and_spent_at_most_once() {
        let win = Chord { mods: 0, key: LWIN };
        let desktop = Chord {
            mods: WIN,
            key: b'D',
        };
        let result = preview(desktop, vec![win, desktop], vec![], 0, vec![], |_| true).unwrap();
        assert_eq!(result.once, Some(win));
        assert_eq!(result.main, Some(desktop));
        assert!(!result.win);
        let blocked = preview(desktop, vec![win, desktop], vec![], 0, vec![], |c| {
            c == desktop
        })
        .unwrap();
        assert!(blocked.win && blocked.unavailable && blocked.once.is_none());
        let tab = Chord { mods: ALT, key: 9 };
        let extra = Chord {
            mods: ALT | SHIFT,
            key: 9,
        };
        let allowed = preview(extra, vec![tab], vec![tab], 0, vec![], |c| c == tab).unwrap();
        assert_eq!(allowed.once, Some(tab));
        let exception = preview(extra, vec![tab], vec![tab], 0, vec![extra], |_| true).unwrap();
        assert!(exception.whitelisted && exception.once.is_none());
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
        assert_eq!(test_rule(c, vec![c], vec![], None).unwrap().main, Some(c));
        assert_eq!(test_rule(c, vec![], vec![], None).unwrap().main, None);
        let w = Chord { mods: 0, key: LWIN };
        let result = test_rule(
            Chord {
                mods: WIN,
                key: b'D',
            },
            vec![w],
            vec![],
            None,
        )
        .unwrap();
        assert!(result.win && result.main.is_none());
        let mut p = Picker::new(0);
        p.key(RWIN, false);
        p.key(RWIN, true);
        assert_eq!(p.result, Some(w));
    }
}
