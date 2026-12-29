use crate::games::{Binding, Focus};
use crate::gestures::{Pending, Press};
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
    time::Instant,
};
use std::{collections::BTreeMap, sync::atomic::AtomicUsize};
use windows_sys::Win32::{
    Foundation::{GetLastError, ERROR_HOTKEY_ALREADY_REGISTERED, LPARAM, LRESULT, WPARAM},
    System::{LibraryLoader::GetModuleHandleW, Threading::GetCurrentThreadId},
    UI::{
        Input::KeyboardAndMouse::{
            GetAsyncKeyState, RegisterHotKey, SendInput, UnregisterHotKey, INPUT, INPUT_0,
            INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_EXTENDEDKEY, KEYEVENTF_KEYUP,
        },
        WindowsAndMessaging::*,
    },
};

#[derive(Serialize)]
pub struct Scan {
    checked: usize,
    busy: Vec<Chord>,
    unknown: usize,
    uncertain: Vec<Chord>,
}

// Use a short-lived thread with its own hotkey namespace. Never synthesize a press.
pub fn probe() -> Result<Scan, String> {
    let mut scan = Scan {
        checked: 0,
        busy: Vec::new(),
        unknown: 0,
        uncertain: Vec::new(),
    };
    for c in keys::candidates() {
        scan.checked += 1;
        unsafe {
            if RegisterHotKey(null_mut(), 1, c.mods.into(), c.key.into()) != 0 {
                if UnregisterHotKey(null_mut(), 1) == 0 {
                    return Err(format!("scanError ({})", io::Error::last_os_error()));
                }
            } else if GetLastError() == ERROR_HOTKEY_ALREADY_REGISTERED {
                scan.busy.push(c);
            } else {
                scan.unknown += 1;
                scan.uncertain.push(c);
            }
        }
    }
    Ok(scan)
}

pub type Bucket = Arc<Vec<AtomicU64>>;
fn counters() -> Vec<AtomicU64> {
    (0..4096).map(|_| AtomicU64::new(0)).collect()
}

pub struct Controls {
    groups: RwLock<BTreeMap<String, Bucket>>,
    once: AtomicU64,
    pub checking: AtomicUsize,

    pub binding: RwLock<Option<Binding>>,
    pub count: AtomicU64,
    pub replay_failures: AtomicU64,
    hits: Vec<AtomicU64>,
    started: Instant,
    resume_at: AtomicU64,
}

impl Controls {
    pub fn group(&self, name: &str) -> Bucket {
        self.groups
            .write()
            .unwrap()
            .entry(name.to_string())
            .or_insert_with(|| Arc::new(counters()))
            .clone()
    }
    pub fn grouped(&self) -> Vec<(String, Vec<(Chord, u64)>)> {
        self.groups
            .read()
            .unwrap()
            .iter()
            .map(|(name, v)| (name.clone(), Self::snapshot(v)))
            .collect()
    }
    pub fn arm(&self, enabled: bool, rule: Option<Chord>) {
        cancel_gestures();
        let value = if enabled && self.remaining() == 0 {
            let id = rule.map_or(0, |c| 1 + 256 * c.mods as u64 + c.key as u64);
            ((self.millis() + 10000) << 16) | id
        } else {
            0
        };
        self.once.store(value, Ordering::Release);
    }
    pub fn once_remaining(&self) -> u64 {
        (self.once.load(Ordering::Acquire) >> 16)
            .saturating_sub(self.millis())
            .div_ceil(1000)
    }
    // A preview can check the same target and timeout without consuming a pass.
    pub fn pending_pass(&self, c: Chord) -> Option<u64> {
        let value = self.once.load(Ordering::Acquire);
        let id = value & 0xffff;
        ((value >> 16) > self.millis() && (id == 0 || id == 1 + 256 * c.mods as u64 + c.key as u64))
            .then_some(value)
    }
    fn consume(&self, c: Chord, kb: &Keyboard) -> bool {
        kb.can_pass(c)
            && self.pending_pass(c).is_some_and(|value| {
                self.once
                    .compare_exchange(value, 0, Ordering::AcqRel, Ordering::Relaxed)
                    .is_ok()
            })
    }
    fn millis(&self) -> u64 {
        self.started.elapsed().as_millis() as u64
    }
    pub fn pause(&self, seconds: u64) {
        self.arm(false, None);
        self.resume_at.store(
            if seconds == 0 {
                0
            } else {
                self.millis() + seconds * 1000
            },
            Ordering::Relaxed,
        );
    }
    pub fn remaining(&self) -> u64 {
        self.resume_at
            .load(Ordering::Relaxed)
            .saturating_sub(self.millis())
            .div_ceil(1000)
    }
    fn record(&self, c: Chord) {
        self.hits[c.mods as usize * 256 + c.key as usize].fetch_add(1, Ordering::Relaxed);
        self.count.fetch_add(1, Ordering::Relaxed);
    }
    pub fn breakdown(&self) -> Vec<(Chord, u64)> {
        Self::snapshot(&self.hits)
    }
    fn snapshot(hits: &[AtomicU64]) -> Vec<(Chord, u64)> {
        hits.iter()
            .enumerate()
            .filter_map(|(i, hit)| {
                let n = hit.load(Ordering::Relaxed);
                (n > 0).then_some((
                    Chord {
                        mods: (i / 256) as u8,
                        key: i as u8,
                    },
                    n,
                ))
            })
            .collect()
    }
}

pub fn pass_trigger() -> u8 {
    PASS_KEY.load(Ordering::Relaxed)
}
static PASS_KEY: std::sync::atomic::AtomicU8 = std::sync::atomic::AtomicU8::new(0);
#[tauri::command]
pub fn pass_key(key: u8) -> Result<(), String> {
    if !matches!(key, 0 | 120 | 121) {
        return Err("invalidRule".into());
    }
    PASS_KEY.store(key, Ordering::Relaxed);
    Ok(())
}

static GENERATION: AtomicU64 = AtomicU64::new(0);
pub fn cancel_gestures() {
    GENERATION.fetch_add(1, Ordering::Relaxed);
}

const REPLAY: usize = 0x4b47484c;
// Only replay the main key of a physical hold, with the original modifiers still held.
// Never manufacture modifier presses or expose a general-purpose input command.
unsafe fn release_hold(p: Press, extended: bool) -> bool {
    // WH_KEYBOARD_LL runs before Windows updates the state of the key being released.
    let held = |k: i32| k != i32::from(p.key) && GetAsyncKeyState(k) < 0;
    let mods = u8::from(held(18))
        | u8::from(held(17)) << 1
        | u8::from(held(16)) << 2
        | u8::from(held(91) || held(92)) << 3;
    if mods != p.mods
        || GENERATION.load(Ordering::Relaxed) != p.generation
        || GetForegroundWindow() as usize != p.window
    {
        return true; // Cancelled before submission, no input failure.
    }
    let input = |extra| INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 {
            ki: KEYBDINPUT {
                wVk: p.key.into(),
                dwFlags: extra | if extended { KEYEVENTF_EXTENDEDKEY } else { 0 },
                dwExtraInfo: REPLAY,
                ..Default::default()
            },
        },
    };
    let events = [input(0), input(KEYEVENTF_KEYUP)];
    let size = std::mem::size_of::<INPUT>() as i32;
    match SendInput(2, events.as_ptr(), size) {
        2 => true,
        1 => {
            SendInput(1, &events[1], size);
            false
        }
        _ => false,
    }
}

// Ordinary blocking and the emergency exit still see the same combined input
// stream as Windows. Only the Allow once switch requires physical Ctrl+Shift
// and a physical function key. Track left and right modifiers independently.
#[derive(Default)]
struct PassModifiers([bool; 4]);

impl PassModifiers {
    fn from_snapshot(down: &[bool; 256]) -> Self {
        Self(std::array::from_fn(|i| down[160 + i]))
    }

    fn take_trigger(
        &mut self,
        keyboard: &mut Keyboard,
        key: u8,
        up: bool,
        injected: bool,
        configured: u8,
    ) -> bool {
        if injected {
            return false;
        }
        if (160..=163).contains(&key) {
            self.0[(key - 160) as usize] = !up;
        }
        let [left_shift, right_shift, left_ctrl, right_ctrl] = self.0;
        !up && (left_ctrl || right_ctrl)
            && (left_shift || right_shift)
            && keyboard.trigger(key, configured)
    }
}

struct Session {
    pending: Pending,
    keyboard: Keyboard,
    pass_modifiers: PassModifiers,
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
            let injected = data.flags & LLKHF_INJECTED != 0;
            if injected && data.dwExtraInfo == REPLAY {
                return CallNextHookEx(null_mut(), code, wp, lp);
            }
            let mut replay = None;
            let block = SESSION.with(|state| {
                let Ok(mut guard) = state.try_borrow_mut() else {
                    return false;
                };
                let Some(s) = guard.as_mut() else {
                    return false;
                };
                let up = data.flags & LLKHF_UP != 0;
                let binding = s.controls.binding.try_read().ok();
                let owner = s.controls.checking.load(Ordering::Acquire);
                if owner != 0
                    && !up
                    && key == 119
                    && data.flags & LLKHF_INJECTED == 0
                    && GetForegroundWindow() as usize == owner
                {
                    let _ = s.controls.checking.compare_exchange(
                        owner,
                        0,
                        Ordering::AcqRel,
                        Ordering::Relaxed,
                    );
                }
                let active = binding
                    .as_deref()
                    .and_then(Option::as_ref)
                    .filter(|b| s.controls.remaining() == 0 && b.applies(Focus::current));
                let trigger = if active.is_some() { pass_trigger() } else { 0 };
                if s.pass_modifiers
                    .take_trigger(&mut s.keyboard, key, up, injected, trigger)
                {
                    s.controls.arm(s.controls.once_remaining() == 0, None);
                    return true;
                }
                let eligible = active.is_some() && !injected;
                if !eligible {
                    s.pending = Pending::None
                }
                let repeat = !up && s.keyboard.is_down(key);
                let mods = s.keyboard.modifiers();
                let press = |mods| Press {
                    key,
                    mods,
                    window: GetForegroundWindow() as usize,
                    generation: GENERATION.load(Ordering::Relaxed),
                };
                let rules = active.map_or(&keys::EMPTY, |b| &b.rules);
                match s.keyboard.event(rules, key, up) {
                    Action::Block => {
                        if let Some(hit) = s.keyboard.hit {
                            let once = eligible && s.controls.consume(hit, &s.keyboard);
                            let can_gesture = eligible && s.keyboard.can_pass(hit);
                            let double = if !once && can_gesture {
                                s.pending.start(rules, hit, press(mods), data.time)
                            } else {
                                s.pending = Pending::None;
                                false
                            };
                            if once || double {
                                s.keyboard.allow_press(key);
                                return false;
                            }
                            if let Some(group) = active.and_then(|b| b.bucket.as_ref()) {
                                group[hit.mods as usize * 256 + hit.key as usize]
                                    .fetch_add(1, Ordering::Relaxed);
                            }
                            s.controls.record(hit);
                        }
                        true
                    }
                    Action::Repeat => {
                        if up && !matches!(s.pending, Pending::None) {
                            let p = press(s.keyboard.modifiers());
                            if s.pending.release(p, data.time) {
                                replay = Some((p, Arc::clone(&s.controls)))
                            }
                        }
                        true
                    }
                    Action::Pass => {
                        if !repeat {
                            s.pending.interrupt(key);
                        }
                        false
                    }
                    Action::Stop => {
                        PostQuitMessage(0);
                        true
                    }
                }
            });
            if let Some((p, controls)) = replay {
                if !release_hold(p, data.flags & LLKHF_EXTENDED != 0) {
                    controls.replay_failures.fetch_add(1, Ordering::Relaxed);
                }
            }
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
            replay_failures: AtomicU64::new(0),
            hits: counters(),
            groups: Default::default(),
            once: AtomicU64::new(0),
            checking: AtomicUsize::new(0),
            started: Instant::now(),
            resume_at: AtomicU64::new(0),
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
                    pass_modifiers: PassModifiers::from_snapshot(&held),
                    keyboard: Keyboard::new(held),
                    pending: Pending::default(),
                    controls: shared,
                }));
                let handle =
                    SetWindowsHookExW(WH_KEYBOARD_LL, Some(hook), GetModuleHandleW(null_mut()), 0);
                if handle.is_null() {
                    let _ = tx.send(Err(format!("hookError ({})", io::Error::last_os_error())));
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
            return Err("stopError".into());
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
    fn only_physical_pass_hotkeys_can_toggle_allow_once() {
        // Exercise the hook's decision without installing a hook or sending input.
        for key in [120, 121] {
            let rules = keys::compile(&[Chord { mods: 6, key }]).unwrap();
            for injected in 0..8 {
                let mut modifiers = PassModifiers::default();
                let mut keyboard = Keyboard::new([false; 256]);
                for (bit, vk) in [(1, 163), (2, 160), (4, key)] {
                    let trigger =
                        modifiers.take_trigger(&mut keyboard, vk, false, injected & bit != 0, key);
                    assert_eq!(trigger, vk == key && injected == 0);
                    if !trigger {
                        let expected = if vk == key {
                            Action::Block
                        } else {
                            Action::Pass
                        };
                        assert_eq!(keyboard.event(&rules, vk, false), expected);
                    }
                }
                // Both a suppressed trigger and a normal blocked press must
                // still suppress repeats and the matching key release.
                for up in [false, true] {
                    assert!(!modifiers.take_trigger(&mut keyboard, key, up, false, key));
                    assert_eq!(keyboard.event(&rules, key, up), Action::Repeat);
                }
                assert!(!modifiers.take_trigger(&mut keyboard, 122, false, false, key));
                assert_eq!(keyboard.event(&rules, 122, false), Action::Stop);
            }
        }
    }

    #[test]
    fn pass_modifiers_support_both_sides_and_initial_key_state() {
        let mut held = [false; 256];
        held[160..=163].fill(true);
        let mut modifiers = PassModifiers::from_snapshot(&held);
        let mut keyboard = Keyboard::new(held);
        for key in [160, 163] {
            assert!(!modifiers.take_trigger(&mut keyboard, key, true, false, 0));
            keyboard.event(&keys::EMPTY, key, true);
        }
        assert!(!modifiers.take_trigger(&mut keyboard, 120, false, false, 0));
        assert!(!modifiers.take_trigger(&mut keyboard, 120, false, true, 120));
        assert!(modifiers.take_trigger(&mut keyboard, 120, false, false, 120));
    }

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
    fn statistics_only_count_matched_presses() {
        let worker = Worker::start(None).unwrap();
        let c = &worker.controls;
        let alt_tab = Chord { mods: 1, key: 9 };
        let win = Chord { mods: 0, key: 91 };
        let rules = keys::compile(&[win, alt_tab]).unwrap();
        let mut keyboard = Keyboard::new([false; 256]);
        for (key, up) in [
            (92, false),
            (164, false),
            (9, false),
            (9, false),
            (9, true),
            (65, false),
        ] {
            keyboard.event(&rules, key, up);
            if let Some(hit) = keyboard.hit {
                c.record(hit);
            }
        }
        assert_eq!(c.breakdown(), vec![(win, 1), (alt_tab, 1)]);
        assert_eq!(c.count.load(Ordering::Relaxed), 2);
        c.pause(30);
        assert!(c.remaining() > 0);
        c.pause(0);
        assert_eq!(c.remaining(), 0);
        c.pause(1);
        thread::sleep(std::time::Duration::from_millis(1010));
        assert_eq!(c.remaining(), 0);
        worker.stop().unwrap();
    }

    #[test]
    fn allow_once_is_targeted_and_clears_on_pause() {
        let w = Worker::start(None).unwrap();
        let c = &w.controls;
        let tab = Chord { mods: 1, key: 9 };
        let mut kb = Keyboard::new([false; 256]);
        let r = keys::compile(&[tab]).unwrap();
        c.arm(true, Some(tab));
        assert!(c.pending_pass(tab).is_some());
        assert!(c.pending_pass(Chord { mods: 1, key: 115 }).is_none());
        assert!(!c.consume(Chord { mods: 1, key: 115 }, &kb));
        kb.event(&r, 164, false);
        assert_eq!(kb.event(&r, 9, false), Action::Block);
        assert!(c.consume(tab, &kb));
        kb.allow_press(9);
        assert_eq!(kb.event(&r, 9, true), Action::Pass);
        assert!(!c.consume(tab, &kb));
        c.arm(true, None);
        c.pause(10);
        assert!(!c.consume(tab, &kb));
        c.group("A")[265].fetch_add(1, Ordering::Relaxed);
        c.group("B");
        assert_eq!(
            c.grouped(),
            vec![("A".into(), vec![(tab, 1)]), ("B".into(), vec![])]
        );
        w.stop().unwrap();
    }

    #[test]
    fn hidden_win_never_consumes_or_splits_a_pass() {
        let win = Chord {
            mods: 0,
            key: keys::LWIN,
        };
        let desktop = Chord {
            mods: keys::WIN,
            key: b'D',
        };
        let rules = keys::compile(&[win, desktop]).unwrap();
        let worker = Worker::start(None).unwrap();
        let controls = &worker.controls;
        for side in [keys::LWIN, keys::RWIN] {
            for target in [None, Some(desktop)] {
                let mut kb = Keyboard::new([false; 256]);
                assert_eq!(kb.event(&rules, side, false), Action::Block);
                controls.arm(true, target);
                assert_eq!(kb.event(&rules, b'D', false), Action::Block);
                assert!(!controls.consume(kb.hit.unwrap(), &kb));
                assert!(controls.once_remaining() > 0);
                assert_eq!(kb.event(&rules, b'D', true), Action::Repeat);
                assert_eq!(kb.event(&rules, side, true), Action::Repeat);
                assert!(controls.consume(desktop, &kb));
            }
        }
        worker.stop().unwrap();
    }

    #[test]
    fn start_and_remove_empty_hook() {
        let worker = Worker::start(None).unwrap();
        assert!(worker.active());
        worker.stop().unwrap();
    }
}
