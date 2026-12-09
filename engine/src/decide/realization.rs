//! Realisation factors R (SPEC_D 4.2) and a minimal JSON reader for the data files of this module.
use super::*;

pub mod mini_json {
    //! Just enough JSON for `realization.json` and the tree fixture: no escapes beyond `\"`/`\\`.
    #[derive(Debug, Clone, PartialEq)]
    pub enum Json {
        Null,
        Bool(bool),
        Num(f64),
        Str(String),
        Arr(Vec<Json>),
        Obj(Vec<(String, Json)>),
    }

    impl Json {
        pub fn try_get(&self, key: &str) -> Option<&Json> {
            match self {
                Json::Obj(kv) => kv.iter().find(|(k, _)| k == key).map(|(_, v)| v),
                _ => None,
            }
        }
        pub fn get(&self, key: &str) -> &Json {
            self.try_get(key).unwrap_or_else(|| panic!("missing key {key}"))
        }
        pub fn arr(&self) -> &[Json] {
            match self {
                Json::Arr(a) => a,
                _ => panic!("not an array"),
            }
        }
        pub fn num(&self) -> f64 {
            match self {
                Json::Num(n) => *n,
                _ => panic!("not a number"),
            }
        }
        pub fn str(&self) -> &str {
            match self {
                Json::Str(s) => s,
                _ => panic!("not a string"),
            }
        }
        pub fn bool(&self) -> bool {
            matches!(self, Json::Bool(true))
        }
    }

    struct P<'a> {
        s: &'a [u8],
        i: usize,
    }

    impl P<'_> {
        fn ws(&mut self) {
            while self.i < self.s.len() && self.s[self.i].is_ascii_whitespace() {
                self.i += 1;
            }
        }
        fn eat(&mut self, c: u8) -> Result<(), String> {
            self.ws();
            if self.s.get(self.i) == Some(&c) {
                self.i += 1;
                Ok(())
            } else {
                Err(format!("expected '{}' at {}", c as char, self.i))
            }
        }
        fn string(&mut self) -> Result<String, String> {
            self.eat(b'"')?;
            let mut out = Vec::new();
            while let Some(&c) = self.s.get(self.i) {
                self.i += 1;
                match c {
                    b'"' => return String::from_utf8(out).map_err(|e| e.to_string()),
                    b'\\' => {
                        out.push(*self.s.get(self.i).ok_or("bad escape")?);
                        self.i += 1;
                    }
                    c => out.push(c),
                }
            }
            Err("unterminated string".into())
        }
        fn value(&mut self) -> Result<Json, String> {
            self.ws();
            match self.s.get(self.i).copied() {
                Some(b'{') => {
                    self.i += 1;
                    let mut kv = Vec::new();
                    self.ws();
                    if self.s.get(self.i) == Some(&b'}') {
                        self.i += 1;
                        return Ok(Json::Obj(kv));
                    }
                    loop {
                        let k = self.string()?;
                        self.eat(b':')?;
                        kv.push((k, self.value()?));
                        self.ws();
                        match self.s.get(self.i) {
                            Some(b',') => self.i += 1,
                            Some(b'}') => {
                                self.i += 1;
                                return Ok(Json::Obj(kv));
                            }
                            _ => return Err(format!("bad object at {}", self.i)),
                        }
                    }
                }
                Some(b'[') => {
                    self.i += 1;
                    let mut v = Vec::new();
                    self.ws();
                    if self.s.get(self.i) == Some(&b']') {
                        self.i += 1;
                        return Ok(Json::Arr(v));
                    }
                    loop {
                        v.push(self.value()?);
                        self.ws();
                        match self.s.get(self.i) {
                            Some(b',') => self.i += 1,
                            Some(b']') => {
                                self.i += 1;
                                return Ok(Json::Arr(v));
                            }
                            _ => return Err(format!("bad array at {}", self.i)),
                        }
                    }
                }
                Some(b'"') => Ok(Json::Str(self.string()?)),
                Some(b't') if self.s[self.i..].starts_with(b"true") => {
                    self.i += 4;
                    Ok(Json::Bool(true))
                }
                Some(b'f') if self.s[self.i..].starts_with(b"false") => {
                    self.i += 5;
                    Ok(Json::Bool(false))
                }
                Some(b'n') if self.s[self.i..].starts_with(b"null") => {
                    self.i += 4;
                    Ok(Json::Null)
                }
                Some(_) => {
                    let start = self.i;
                    while self.i < self.s.len() && matches!(self.s[self.i], b'-' | b'+' | b'.' | b'e' | b'E' | b'0'..=b'9') {
                        self.i += 1;
                    }
                    std::str::from_utf8(&self.s[start..self.i])
                        .ok()
                        .and_then(|t| t.parse().ok())
                        .map(Json::Num)
                        .ok_or(format!("bad value at {start}"))
                }
                None => Err("unexpected end".into()),
            }
        }
    }

    pub fn parse(text: &str) -> Result<Json, String> {
        let mut p = P { s: text.as_bytes(), i: 0 };
        let v = p.value()?;
        p.ws();
        if p.i != p.s.len() {
            return Err(format!("trailing data at {}", p.i));
        }
        Ok(v)
    }
}

use mini_json::{parse, Json};

const LEAVES: usize = 2;
const ARCHETYPES: usize = 5;
const SEATS: usize = 2;
const SPR_BUCKETS: usize = 4;
const CLASSES: usize = 25;
const LEN: usize = LEAVES * ARCHETYPES * SEATS * SPR_BUCKETS * CLASSES;

/// R by (leaf street, archetype, seat, SPR bucket, hand class). The hand class is the suit pattern
/// (5) times the quintile of `eq_random_hu` among all hands (5); `set_hand_equities` supplies the
/// quintile of each hand and, until it is called, every hand counts as quintile 0.
pub struct Realization {
    r: Vec<f32>,
    all_ones: bool,
    spr_edges: [f64; 3],
    quintile_edges: [f64; 4],
    hand_quintile: Vec<u8>,
    hand_pattern: Vec<u8>,
}

/// Suit pattern of a hand: 0 rainbow, 1 single-suited, 2 double-suited, 3 three-suited, 4 monotone.
fn suit_pattern(cards: [u8; 4]) -> u8 {
    let mut n = [0u8; 4];
    cards.iter().for_each(|c| n[(c & 3) as usize] += 1);
    n.sort_unstable_by(|a, b| b.cmp(a));
    match n {
        [1, 1, 1, 1] => 0,
        [2, 1, 1, 0] => 1,
        [2, 2, 0, 0] => 2,
        [3, 1, 0, 0] => 3,
        _ => 4,
    }
}

fn hand_patterns() -> Vec<u8> {
    let mut out = vec![0u8; HANDS];
    for d in 3..52u8 {
        for c in 2..d {
            for b in 1..c {
                for a in 0..b {
                    out[crate::canon::hand_index([a, b, c, d])] = suit_pattern([a, b, c, d]);
                }
            }
        }
    }
    out
}

impl Realization {
    /// R = 1 everywhere.
    pub fn identity() -> Realization {
        Realization { r: vec![1.0; LEN], all_ones: true, spr_edges: [3.0, 6.0, 12.0], quintile_edges: [0.0; 4], hand_quintile: vec![], hand_pattern: vec![] }
    }

    pub fn load(json: &str) -> Result<Realization, String> {
        let j = parse(json)?;
        let nums = |v: &Json| -> Result<Vec<f64>, String> {
            match v {
                Json::Arr(a) => a.iter().map(|x| if let Json::Num(n) = x { Ok(*n) } else { Err("number expected".to_string()) }).collect(),
                _ => Err("array expected".into()),
            }
        };
        let field = |k: &str| j.try_get(k).ok_or(format!("missing \"{k}\""));
        let edges = nums(field("spr_edges")?)?;
        let qedges = nums(field("classes")?.try_get("eq_quintile_edges").ok_or("missing eq_quintile_edges")?)?;
        if edges.len() != 3 || qedges.len() != 4 {
            return Err("spr_edges needs 3 and eq_quintile_edges 4 values".into());
        }
        fn flatten(v: &Json, out: &mut Vec<f32>) -> Result<(), String> {
            match v {
                Json::Num(n) if n.is_finite() && *n >= 0.0 => out.push(*n as f32),
                Json::Arr(a) => a.iter().try_for_each(|x| flatten(x, out))?,
                _ => return Err("r must be nested arrays of non-negative numbers".into()),
            }
            Ok(())
        }
        let mut r = Vec::with_capacity(LEN);
        flatten(field("r")?, &mut r)?;
        if r.len() != LEN {
            return Err(format!("r has {} values, expected {LEN}", r.len()));
        }
        Ok(Realization {
            all_ones: r.iter().all(|&x| x == 1.0),
            r,
            spr_edges: [edges[0], edges[1], edges[2]],
            quintile_edges: [qedges[0], qedges[1], qedges[2], qedges[3]],
            hand_quintile: vec![],
            hand_pattern: vec![],
        })
    }

    /// Supplies each hand's quintile of `eq_random_hu` (`eq_by_class` indexed by class id).
    pub fn set_hand_equities(&mut self, eq_by_class: &[f64], classes: &crate::canon::Classes) {
        self.hand_pattern = hand_patterns();
        self.hand_quintile = classes
            .of_hand
            .iter()
            .map(|&c| self.quintile_edges.iter().filter(|&&e| eq_by_class[c as usize] >= e).count() as u8)
            .collect();
    }

    /// leaf_street: Flop or Turn (the street the hand is about to see).
    pub fn factor(&self, leaf_street: Street, hand: usize, seat: Seat, spr: f64, a: Archetype) -> f32 {
        // shortcut: R = 1 until plan 22 calibrates it
        if self.all_ones {
            return 1.0;
        }
        let leaf = usize::from(leaf_street == Street::Turn);
        let spr_i = self.spr_edges.iter().filter(|&&e| spr >= e).count();
        let q = self.hand_quintile.get(hand).copied().unwrap_or(0) as usize;
        let p = self.hand_pattern.get(hand).copied().unwrap_or(0) as usize;
        let arch = a as usize;
        self.r[((((leaf * ARCHETYPES + arch) * SEATS + seat.index()) * SPR_BUCKETS + spr_i) * 5 + p) * 5 + q]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn identity_is_one_and_load_reads_the_placeholder() {
        let id = Realization::identity();
        assert_eq!(id.factor(Street::Flop, 5, Seat::Sb, 7.0, Archetype::Nit), 1.0);
        let r = Realization::load(include_str!("../../data/realization.json")).expect("placeholder loads");
        assert_eq!(r.factor(Street::Turn, 100, Seat::Bb, 20.0, Archetype::Maniac), 1.0);
        assert!(Realization::load("{}").is_err());
    }

    #[test]
    fn load_indexes_in_the_documented_order() {
        // r[leaf][archetype][seat][spr][class]: make every entry its own flat index.
        let json = format!(
            "{{\"spr_edges\":[3,6,12],\"classes\":{{\"eq_quintile_edges\":[0.2,0.4,0.6,0.8]}},\"r\":[{}]}}",
            (0..LEN).map(|i| i.to_string()).collect::<Vec<_>>().join(",")
        );
        let r = Realization::load(&json).expect("loads (flat nesting is accepted)");
        // Hand 0 is quintile 0 and pattern 0 until `set_hand_equities`; turn, tag, bb, spr 6..12.
        let want = ((((1 * 5 + 1) * 2 + 1) * 4 + 2) * 5) * 5;
        assert_eq!(r.factor(Street::Turn, 0, Seat::Bb, 8.0, Archetype::Tag), want as f32);
    }
}
