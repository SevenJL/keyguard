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

#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq, Eq)]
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

pub type Rules = [u16; 256];

pub fn compile(chords: &[Chord]) -> Result<Rules, String> {
    if chords.is_empty() {
        return Err("请先选择要拦截的快捷键".into());
    }
    let mut rules = [0; 256];
    for chord in chords {
        if !chord.allowed() {
            return Err("此组合不支持拦截，或已保留用于紧急操作".into());
        }
        rules[chord.key as usize] |= 1 << chord.mods;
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
        if self.suppressed[i] {
            return Action::Repeat;
        }
        let mods = self.modifiers();
        if mods & (CTRL | SHIFT) == CTRL | SHIFT && key == F11 {
            return Action::Stop;
        }
        // A key already passed to a game must also be released there.
        if was_down || (Chord { mods, key }).escape_route() {
            return Action::Pass;
        }
        let win = matches!(key, LWIN | RWIN);
        self.hit = if win {
            (rules[LWIN as usize] != 0).then_some(Chord { mods: 0, key: LWIN })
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
            [mods, visible]
                .into_iter()
                .find(|m| rules[i] & (1 << m) != 0)
                .map(|mods| Chord { mods, key })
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
            assert_eq!(kb.event(&[0; 256], k, true), Action::Repeat);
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
            kb.event(&[0; 256], k, false);
        }
        kb.event(&[0; 256], 162, true);
        assert_eq!(kb.event(&[0xffff; 256], ESC, false), Action::Pass);
        assert_eq!(kb.event(&[0xffff; 256], F11, false), Action::Stop);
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
    fn scan_omits_reserved_keys() {
        let all: Vec<_> = candidates().collect();
        assert!(all.len() > 1000);
        assert!(all.iter().all(|c| c.allowed() && c.key != F12));
        assert!(all.contains(&Chord { mods: 6, key: b'S' }));
    }
}
