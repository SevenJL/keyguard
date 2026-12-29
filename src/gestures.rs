use crate::keys::{Chord, Rules, ALT, CTRL, LWIN, SHIFT, WIN};

#[derive(Clone, Copy, PartialEq, Eq)]
pub struct Press {
    pub window: usize,
    pub generation: u64,
    pub key: u8,
    pub mods: u8,
}
#[derive(Default)]
pub enum Pending {
    #[default]
    None,
    First(Press, u32, u32),
    Released(Press, u32),
    Hold(Press, u32, u32),
}

impl Pending {
    pub fn interrupt(&mut self, key: u8) {
        // Only the original modifiers may be released and re-pressed between taps.
        let modifier = match key {
            160 | 161 => SHIFT,
            162 | 163 => CTRL,
            164 | 165 => ALT,
            91 | 92 => WIN,
            _ => 0,
        };
        if !matches!(self,Self::Released(p,_) if p.mods & modifier != 0) {
            *self = Self::None;
        }
    }
    pub fn start(&mut self, rules: &Rules, hit: Chord, p: Press, time: u32) -> bool {
        let previous = std::mem::take(self);
        if p.window == 0 || (hit.key == LWIN && p.mods != 0) {
            return false;
        }
        let flags = rules.masks[hit.key as usize] >> hit.mods;
        if flags & (1 << 32) != 0 {
            if matches!(previous,Self::Released(q,t) if p==q && time.wrapping_sub(t)<=rules.double_ms)
            {
                return true;
            }
            *self = Self::First(p, time, rules.double_ms);
        } else if flags & (1 << 48) != 0 {
            *self = Self::Hold(p, time, rules.hold_ms);
        }
        false
    }
    pub fn release(&mut self, p: Press, time: u32) -> bool {
        match *self {
            Self::First(q, t, limit) if p == q && time.wrapping_sub(t) <= limit => {
                *self = Self::Released(p, time)
            }
            Self::Hold(q, t, limit) if p == q => {
                *self = Self::None;
                return time.wrapping_sub(t) >= limit;
            }
            _ => *self = Self::None,
        }
        false
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::keys::*;
    const TAB: Chord = Chord { mods: ALT, key: 9 };
    const P: Press = Press {
        window: 1,
        generation: 2,
        key: 9,
        mods: ALT,
    };
    #[test]
    fn configurable_thresholds_and_physical_only() {
        let tap = profile(&[TAB], &[], &[TAB], &[]).unwrap();
        let hold = profile(&[TAB], &[], &[], &[TAB]).unwrap();
        for (double, delay) in [(200, 400), (800, 2000)] {
            let options = RuleOptions {
                double_ms: Some(double),
                hold_ms: Some(delay),
                ..Default::default()
            };
            for physical in [false, true] {
                let mut g = Pending::None;
                let t = options.configure(tap, physical).unwrap();
                let d = u32::from(double);
                assert!(!g.start(&t, TAB, P, 0));
                assert!(!g.release(P, d));
                assert!(g.start(&t, TAB, P, 2 * d));
                assert!(!g.start(&t, TAB, P, 0));
                assert!(!g.release(P, 1));
                assert!(!g.start(&t, TAB, P, d + 2));
                let h = options.configure(hold, physical).unwrap();
                assert!(!g.start(&h, TAB, P, 0));
                assert!(!g.release(P, u32::from(delay) - 1));
                assert!(!g.start(&h, TAB, P, 0));
                assert_eq!(g.release(P, u32::from(delay)), !physical);
            }
        }
        for (double, hold) in [(199, 800), (801, 800), (400, 399), (400, 2001)] {
            assert!(RuleOptions {
                double_ms: Some(double),
                hold_ms: Some(hold),
                ..Default::default()
            }
            .configure(tap, false)
            .is_err());
        }
    }

    #[test]
    fn invalid_or_ambiguous_modes() {
        assert!(profile(&[TAB], &[], &[TAB], &[TAB]).is_err());
        assert!(profile(&[TAB], &[], &[], &[TAB, TAB]).is_err());
        assert!(profile(&[TAB], &[], &[Chord { key: 20, mods: 0 }], &[]).is_err());
    }
    #[test]
    fn two_short_physical_taps_only() {
        let r = profile(&[TAB], &[], &[TAB], &[]).unwrap();
        for (second, delay, ok) in [
            (P, 400, true),
            (P, 401, false),
            (Press { window: 2, ..P }, 10, false),
            (Press { generation: 3, ..P }, 10, false),
            (Press { mods: 5, ..P }, 10, false),
        ] {
            let mut g = Pending::None;
            assert!(!g.start(&r, TAB, P, u32::MAX - 5));
            assert!(!g.release(P, 7));
            g.interrupt(164);
            assert_eq!(g.start(&r, TAB, second, 7 + delay), ok);
        }
        let mut g = Pending::None;
        assert!(!g.start(&r, TAB, P, 10));
        assert!(!g.start(&r, TAB, P, 20));
        assert!(!g.release(P, 30));
        g.interrupt(65);
        assert!(!g.start(&r, TAB, P, 40));
    }
    #[test]
    fn unrelated_modifiers_break_taps() {
        let win = Chord { mods: 0, key: LWIN };
        let rules = profile(&[win, TAB], &[], &[win, TAB], &[]).unwrap();
        for (hit, p, key, allowed) in [
            (
                win,
                Press {
                    key: LWIN,
                    mods: 0,
                    ..P
                },
                160,
                false,
            ),
            (TAB, P, 162, false),
            (TAB, P, 164, true),
        ] {
            let mut g = Pending::None;
            assert!(!g.start(&rules, hit, p, 0));
            assert!(!g.release(p, 50));
            g.interrupt(key);
            g.interrupt(key);
            assert_eq!(g.start(&rules, hit, p, 200), allowed);
        }
    }

    #[test]
    fn physical_repeat_cannot_complete_a_double_tap() {
        let win = Chord { key: LWIN, mods: 0 };
        let rules = profile(&[win, TAB], &[], &[win], &[TAB]).unwrap();
        let mut kb = Keyboard::new([false; 256]);
        let mut g = Pending::None;
        let p = Press {
            key: RWIN,
            mods: 0,
            ..P
        };
        assert_eq!(kb.event(&rules, RWIN, false), Action::Block);
        assert!(!g.start(&rules, kb.hit.unwrap(), p, 0));
        assert_eq!(kb.event(&rules, RWIN, false), Action::Repeat);
        assert_eq!(kb.event(&rules, RWIN, true), Action::Repeat);
        assert!(!g.release(p, 80));
        assert_eq!(kb.event(&rules, RWIN, false), Action::Block);
        assert!(g.start(&rules, kb.hit.unwrap(), p, 140));
        kb.allow_press(RWIN);
        assert_eq!(kb.event(&rules, RWIN, true), Action::Pass);
        assert!(!kb.hidden_win());
        kb.event(&rules, 164, false);
        kb.event(&rules, 160, false);
        assert_eq!(kb.event(&rules, 9, false), Action::Pass);
    }

    #[test]
    fn hold_once_on_matching_release() {
        let r = profile(&[TAB], &[], &[], &[TAB]).unwrap();
        for (release, elapsed, ok) in [
            (P, 799, false),
            (P, 800, true),
            (Press { mods: 0, ..P }, 810, false),
            (Press { generation: 7, ..P }, 820, false),
        ] {
            let mut g = Pending::None;
            assert!(!g.start(&r, TAB, P, 0));
            assert_eq!(g.release(release, elapsed), ok);
            assert!(!g.release(P, 900));
        }
    }
}
