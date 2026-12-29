use serde::{Deserialize, Serialize};

pub const ALT: u8 = 1;
pub const CTRL: u8 = 2;
pub const SHIFT: u8 = 4;
pub const WIN: u8 = 8;
pub const LWIN: u8 = 0x5b;
pub const RWIN: u8 = 0x5c;
const ESC: u8 = 27;
const DELETE: u8 = 46;
const F11: u8 = 122;
const F12: u8 = 123;

#[derive(Clone, Copy, Debug, Ord, PartialOrd, Serialize, Deserialize, PartialEq, Eq)]
pub struct Chord {
    pub mods: u8,
    pub key: u8,
}

impl Chord {
    pub fn allowed(self) -> bool {
        let Self { mods, key } = self;
        if mods > 15 || self.escape_route() || (mods == WIN && key == b'L') {
            return false;
        }
        if key == LWIN {
            return mods == 0;
        }
        if mods == 0 {
            return matches!(key, 20 | 44 | 93 | 112..=135 | 144 | 145);
        }
        matches!(key, 8 | 9 | 13 | 19 | 20 | 27 | 32..=40 | 44..=46 | 48..=57 |
            65..=90 | 93 | 96..=107 | 109..=111 | 112..=135 | 144 | 145 | 186..=192 | 219..=222)
    }

    pub fn escape_route(self) -> bool {
        let ctrl_shift = self.mods & (CTRL | SHIFT) == CTRL | SHIFT;
        (ctrl_shift && matches!(self.key, ESC | F11))
            || (self.mods & (ALT | CTRL) == ALT | CTRL && self.key == DELETE)
    }
}

pub fn candidates() -> impl Iterator<Item = Chord> {
    (0..16).flat_map(|mods| {
        (1..=222).map(move |key| Chord { mods, key }).filter(|c| {
            c.allowed()
                && !matches!(c.key, LWIN | F12)
                && (c.mods != 0 || matches!(c.key, 44 | 112..=135))
        })
    })
}

// Four 16-bit sets per key: exact matches, inclusive matches, double taps and holds.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Rules {
    pub masks: [u64; 256],
    exceptions: [u16; 256],
    pub double_ms: u32,
    pub hold_ms: u32,
}
pub const EMPTY: Rules = Rules {
    masks: [0; 256],
    exceptions: [0; 256],
    double_ms: 400,
    hold_ms: 800,
};

#[derive(Clone, Default, Serialize, Deserialize)]
pub struct RuleOptions {
    #[serde(default)]
    pub whitelist: Vec<Chord>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub double_ms: Option<u16>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hold_ms: Option<u16>,
}

impl RuleOptions {
    pub fn configure(&self, mut rules: Rules, no_replay: bool) -> Result<Rules, String> {
        rules.double_ms = self.double_ms.map(u32::from).unwrap_or(EMPTY.double_ms);
        rules.hold_ms = self.hold_ms.map(u32::from).unwrap_or(EMPTY.hold_ms);
        if !(200..=800).contains(&rules.double_ms) || !(400..=2000).contains(&rules.hold_ms) {
            return Err("invalidRule".into());
        }
        for &c in &self.whitelist {
            let i = c.key as usize;
            if !c.allowed()
                || c.key == LWIN
                || rules.exempts(c)
                || (c.mods & WIN != 0 && rules.masks[LWIN as usize] != 0)
                || !matches!(matching(rules.masks[i],c.mods,c.mods),Some(m) if m!=c.mods)
            {
                return Err("invalidRule".into());
            }
            rules.exceptions[i] |= 1 << c.mods;
        }
        // Preserve the saved hold choices but never arm a replay in this mode.
        if no_replay {
            for bits in &mut rules.masks {
                *bits &= (1u64 << 48) - 1;
            }
        }
        Ok(rules)
    }
}

impl Rules {
    pub fn exempts(&self, c: Chord) -> bool {
        self.exceptions[c.key as usize] & (1 << c.mods) != 0
    }
}

pub fn build(chords: &[Chord], flex: &[Chord]) -> Result<Rules, String> {
    let mut rules = compile(chords)?;
    for c in flex {
        if !c.allowed() || !chords.contains(c) || c.key == LWIN {
            return Err("invalidRule".into());
        }
        rules.masks[c.key as usize] |= 1 << (16 + c.mods);
    }
    Ok(rules)
}

pub fn profile(
    chords: &[Chord],
    flex: &[Chord],
    double: &[Chord],
    hold: &[Chord],
) -> Result<Rules, String> {
    let mut rules = build(chords, flex)?;
    for (list, shift) in [(double, 32), (hold, 48)] {
        for c in list {
            let bits = &mut rules.masks[c.key as usize];
            if !chords.contains(c) || *bits & ((1u64 << 32 | 1u64 << 48) << c.mods) != 0 {
                return Err("invalidRule".into());
            }
            *bits |= 1u64 << (shift + c.mods);
        }
    }
    Ok(rules)
}

fn matching(mask: u64, mods: u8, visible: u8) -> Option<u8> {
    if mask == 0 {
        return None;
    }
    if let Some(exact) = [mods, visible].into_iter().find(|m| mask & (1 << m) != 0) {
        return Some(exact);
    }
    let extra = (mask >> 16) & 0xffff;
    if extra == 0 {
        return None;
    }
    (0u8..16)
        .filter(|&m| m & mods == m && extra & (1 << m) != 0)
        .max_by_key(|m| (m.count_ones(), *m))
}

pub fn compile(chords: &[Chord]) -> Result<Rules, String> {
    if chords.is_empty() {
        return Err("emptyRules".into());
    }
    let mut rules = EMPTY;
    let mut seen = std::collections::BTreeSet::new();
    for chord in chords {
        if !chord.allowed() || !seen.insert(*chord) {
            return Err("invalidRule".into());
        }
        rules.masks[chord.key as usize] |= 1 << chord.mods;
    }
    Ok(rules)
}

#[derive(Debug, PartialEq)]
pub enum Action {
    Pass,
    Block,
    Repeat,
    Stop,
}

pub struct Keyboard {
    // Keep only the held state. No input history or text is collected.
    down: [bool; 256],
    suppressed: [bool; 256],
    pub hit: Option<Chord>,
}

impl Keyboard {
    pub fn new(down: [bool; 256]) -> Self {
        Self {
            down,
            suppressed: [false; 256],
            hit: None,
        }
    }

    pub fn modifiers(&self) -> u8 {
        let d = &self.down;
        (u8::from(d[164] || d[165]) * ALT)
            | (u8::from(d[162] || d[163]) * CTRL)
            | (u8::from(d[160] || d[161]) * SHIFT)
            | (u8::from(d[91] || d[92]) * WIN)
    }

    pub fn is_down(&self, key: u8) -> bool {
        self.down[key as usize]
    }

    // A blocked modifier must never turn a shortcut exception into a bare key.
    pub fn can_pass(&self, hit: Chord) -> bool {
        hit.key == LWIN || !self.hidden_win()
    }

    pub fn hidden_win(&self) -> bool {
        [LWIN, RWIN].iter().any(|k| self.suppressed[*k as usize])
    }

    pub fn trigger(&mut self, key: u8, configured: u8) -> bool {
        key != 0 && key == configured && self.take_trigger(key)
    }

    pub fn take_trigger(&mut self, key: u8) -> bool {
        let i = key as usize;
        if !self.down[i] && self.modifiers() == CTRL | SHIFT {
            self.down[i] = true;
            self.suppressed[i] = true;
            self.hit = None;
            return true;
        }
        false
    }

    pub fn allow_press(&mut self, key: u8) {
        self.suppressed[key as usize] = false;
        self.hit = None;
    }

    pub fn event(&mut self, rules: &Rules, key: u8, up: bool) -> Action {
        self.hit = None;
        let i = key as usize;
        let was_down = std::mem::replace(&mut self.down[i], !up);
        if up {
            return if std::mem::take(&mut self.suppressed[i]) {
                Action::Repeat
            } else {
                Action::Pass
            };
        }
        let mods = self.modifiers();
        if mods & (CTRL | SHIFT) == CTRL | SHIFT && key == F11 {
            return Action::Stop;
        }
        if self.suppressed[i] {
            return Action::Repeat;
        }
        // A key already passed to a game must also be released there.
        if was_down || (Chord { mods, key }).escape_route() {
            return Action::Pass;
        }
        let win = matches!(key, LWIN | RWIN);
        self.hit = if win {
            (rules.masks[LWIN as usize] != 0).then_some(Chord { mods: 0, key: LWIN })
        } else {
            // Match explicit Win chords first, then what the foreground app sees.
            // A Win key already held when protection started may have passed through.
            let visible = if [LWIN, RWIN]
                .iter()
                .any(|&vk| self.down[vk as usize] && !self.suppressed[vk as usize])
            {
                mods
            } else {
                mods & !WIN
            };
            if !self.hidden_win() && rules.exempts(Chord { mods, key }) {
                return Action::Pass;
            }
            matching(rules.masks[i], mods, visible).map(|mods| Chord { mods, key })
        };
        if self.hit.is_some() {
            self.suppressed[i] = true;
            Action::Block
        } else {
            Action::Pass
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn keyboard() -> Keyboard {
        Keyboard::new([false; 256])
    }

    #[test]
    fn exact_modifiers_and_repeat() {
        let r = compile(&[Chord { mods: ALT, key: 9 }]).unwrap();
        let mut kb = keyboard();
        assert_eq!(kb.event(&r, 9, false), Action::Pass);
        kb.event(&r, 9, true);
        kb.event(&r, 165, false);
        kb.event(&r, 160, false);
        assert_eq!(kb.event(&r, 9, false), Action::Pass);
        kb.event(&r, 9, true);
        kb.event(&r, 160, true);
        assert_eq!(kb.event(&r, 9, false), Action::Block);
        kb.event(&r, 165, true);
        assert_eq!(kb.event(&r, 9, false), Action::Repeat);
        assert_eq!(kb.event(&r, 9, true), Action::Repeat);
        assert_eq!(kb.event(&r, 9, false), Action::Pass);
    }

    #[test]
    fn both_win_keys_and_live_changes() {
        let r = compile(&[Chord { mods: 0, key: LWIN }]).unwrap();
        let mut kb = keyboard();
        for k in [LWIN, RWIN] {
            assert_eq!(kb.event(&r, k, false), Action::Block);
            assert_eq!(kb.event(&EMPTY, k, true), Action::Repeat);
        }
    }

    #[test]
    fn hidden_win_does_not_disable_other_rules() {
        for win in [LWIN, RWIN] {
            for (modifier, mods, main) in [(164, ALT, 9), (165, ALT, 115), (162, CTRL, ESC)] {
                let mut kb = keyboard();
                let r =
                    compile(&[Chord { mods: 0, key: LWIN }, Chord { mods, key: main }]).unwrap();
                assert_eq!(kb.event(&r, win, false), Action::Block);
                assert_eq!(kb.event(&r, modifier, false), Action::Pass);
                assert_eq!(kb.event(&r, main, false), Action::Block);
                assert_eq!(kb.event(&r, win, true), Action::Repeat);
                assert_eq!(kb.event(&r, main, true), Action::Repeat);
            }
        }
    }

    #[test]
    fn explicit_win_chords_and_visible_modifiers_are_preserved() {
        let r = compile(&[
            Chord { mods: 0, key: LWIN },
            Chord {
                mods: WIN,
                key: b'G',
            },
            Chord { mods: ALT, key: 9 },
        ])
        .unwrap();
        let mut kb = keyboard();
        kb.event(&r, LWIN, false);
        assert_eq!(kb.event(&r, b'G', false), Action::Block);
        assert_eq!(kb.event(&r, b'D', false), Action::Pass);
        kb.event(&r, 160, false);
        kb.event(&r, 164, false);
        assert_eq!(kb.event(&r, 9, false), Action::Pass);
        let mut held = [false; 256];
        held[LWIN as usize] = true;
        let mut kb = Keyboard::new(held);
        kb.event(&r, RWIN, false);
        kb.event(&r, 164, false);
        assert_eq!(kb.event(&r, 9, false), Action::Pass);
    }

    #[test]
    fn recovery_remains_available() {
        let mut kb = keyboard();
        for k in [162, 163, 161] {
            kb.event(&EMPTY, k, false);
        }
        kb.event(&EMPTY, 162, true);
        assert_eq!(
            kb.event(
                &Rules {
                    masks: [0xffff; 256],
                    ..EMPTY
                },
                ESC,
                false
            ),
            Action::Pass
        );
        assert_eq!(
            kb.event(
                &Rules {
                    masks: [0xffff; 256],
                    ..EMPTY
                },
                F11,
                false
            ),
            Action::Stop
        );
        for (mods, key) in [
            (6, ESC),
            (6, F11),
            (3, DELETE),
            (8, b'L'),
            (0, b'A'),
            (16, 45),
        ] {
            assert!(compile(&[Chord { mods, key }]).is_err());
        }
    }

    #[test]
    fn flexible_preserves_recovery_and_prefers_exact() {
        let base = Chord {
            mods: ALT,
            key: 115,
        };
        let other = Chord {
            mods: ALT | SHIFT,
            key: 115,
        };
        let mut kb = keyboard();
        let r = build(&[base, other], &[base]).unwrap();
        kb.event(&r, 160, false);
        kb.event(&r, 164, false);
        assert_eq!(kb.event(&r, 115, false), Action::Block);
        assert_eq!(kb.hit, Some(other));
        kb.event(&r, 115, true);
        kb.event(&r, 162, false);
        assert_eq!(kb.event(&r, 115, false), Action::Block);
        assert_eq!(kb.hit, Some(base));
        let e = Chord {
            mods: CTRL,
            key: ESC,
        };
        assert_eq!(
            kb.event(&build(&[e], &[e]).unwrap(), ESC, false),
            Action::Pass
        );
        let f = compile(&[Chord { mods: 0, key: F11 }]).unwrap();
        let mut k = keyboard();
        k.event(&f, F11, false);
        k.event(&f, 162, false);
        k.event(&f, 160, false);
        assert_eq!(k.event(&f, F11, false), Action::Stop);
    }
    #[test]
    fn trigger_press_repeats_and_release_stay_paired() {
        let mut kb = keyboard();
        let r = EMPTY;
        assert!(!kb.take_trigger(120));
        kb.event(&r, 162, false);
        kb.event(&r, 160, false);
        assert!(kb.take_trigger(120));
        assert!(!kb.take_trigger(120));
        assert_eq!(kb.event(&r, 120, false), Action::Repeat);
        assert_eq!(kb.event(&r, 120, true), Action::Repeat);
        assert_eq!(kb.event(&r, 122, false), Action::Stop);
    }
    #[test]
    fn exceptions_only_pass_the_exact_extra_modifiers() {
        let base = Chord { mods: ALT, key: 9 };
        let allowed = Chord {
            mods: ALT | SHIFT,
            key: 9,
        };
        let options = RuleOptions {
            whitelist: vec![allowed],
            ..Default::default()
        };
        let rules = options
            .configure(build(&[base], &[base]).unwrap(), false)
            .unwrap();
        let mut kb = keyboard();
        kb.event(&rules, 164, false);
        kb.event(&rules, 160, false);
        assert_eq!(kb.event(&rules, 9, false), Action::Pass);
        assert_eq!(kb.hit, None);
        kb.event(&rules, 162, false);
        assert_eq!(kb.event(&rules, 9, false), Action::Pass);
        assert_eq!(kb.event(&rules, 9, true), Action::Pass);
        assert_eq!(kb.event(&rules, 9, false), Action::Block);
        assert_eq!(kb.hit, Some(base));
        kb.event(&rules, 162, true);
        assert_eq!(kb.event(&rules, 9, true), Action::Repeat);
        kb.event(&rules, 160, true);
        assert_eq!(kb.event(&rules, 9, false), Action::Block);
    }

    #[test]
    fn invalid_exceptions_fail_closed() {
        let base = Chord { mods: ALT, key: 9 };
        let extra = Chord {
            mods: ALT | SHIFT,
            key: 9,
        };
        let win = Chord { mods: 0, key: LWIN };
        let rules = build(&[base, win], &[base]).unwrap();
        for whitelist in [
            vec![base],
            vec![extra, extra],
            vec![Chord {
                mods: ALT | WIN,
                key: 9,
            }],
            vec![Chord {
                mods: CTRL | SHIFT,
                key: F11,
            }],
            vec![Chord { mods: CTRL, key: 9 }],
        ] {
            assert!(RuleOptions {
                whitelist,
                ..Default::default()
            }
            .configure(rules, false)
            .is_err());
        }
        let options = RuleOptions {
            whitelist: vec![extra],
            ..Default::default()
        };
        assert!(options
            .configure(build(&[base], &[]).unwrap(), false)
            .is_err());
        assert!(options
            .configure(build(&[base, extra], &[base]).unwrap(), false)
            .is_err());
    }

    #[test]
    fn scan_omits_reserved_keys() {
        let all: Vec<_> = candidates().collect();
        assert!(all.len() > 1000);
        assert!(all.iter().all(|c| c.allowed() && c.key != F12));
        assert!(all.contains(&Chord { mods: 6, key: b'S' }));
    }
}
