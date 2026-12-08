//! The whole-range sweep must agree with the single-hand query on random spots.

use plo4_engine::{
    canon::{hand_index, HANDS},
    eval::Evaluator,
    pairtable,
    range::{self, LiveRange},
    rng::Rng,
    sweep, Tally,
};

/// About 4% of hands, weights 1..4: sparse and uneven, so removal and weighting both matter.
fn random_weights(rng: &mut Rng) -> Vec<f32> {
    (0..HANDS).map(|_| if rng.below(25) == 0 { 1.0 + rng.below(4) as f32 } else { 0.0 }).collect()
}

fn hero_only(hero: [u8; 4]) -> Vec<f32> {
    let mut weights = vec![0.0; HANDS];
    weights[hand_index(hero)] = 1.0;
    weights
}

fn close(a: f64, b: f64) -> bool {
    (a - b).abs() <= 1e-9 * a.abs().max(b.abs()).max(1.0)
}

#[test]
fn river_sweep_equals_hero_query() {
    let eval = Evaluator::new();
    let mut rng = Rng(11);
    let mut out = vec![Tally::default(); HANDS];
    for _ in 0..30 {
        let c: [u8; 9] = rng.cards();
        let (hero, board) = ([c[0], c[1], c[2], c[3]], [c[4], c[5], c[6], c[7], c[8]]);
        let opponents = random_weights(&mut rng);
        sweep::sweep_river(&eval, board, &hero_only(hero), &opponents, &mut out);
        let dead = [hero.as_slice(), board.as_slice()].concat();
        let table = pairtable::build(&eval, &board);
        let want = range::tally(&table, hero, 0, &LiveRange::new(&opponents, &dead));
        let got = out[hand_index(hero)];
        assert!(
            close(got.below, want.below) && close(got.tied, want.tied) && close(got.total, want.total),
            "{got:?} vs {want:?}"
        );
    }
}

#[test]
fn flop_sweep_equals_hero_equity() {
    let eval = Evaluator::new();
    let mut rng = Rng(12);
    for _ in 0..6 {
        let c: [u8; 7] = rng.cards();
        let (hero, flop) = ([c[0], c[1], c[2], c[3]], [c[4], c[5], c[6]]);
        let opponents = random_weights(&mut rng);
        let runouts = range::runouts(hero, flop);
        let swept = sweep::sweep_runouts(&eval, &flop, &runouts, &hero_only(hero), &opponents, 3);
        let (won, weight) = swept[hand_index(hero)];
        let dead = [hero.as_slice(), flop.as_slice()].concat();
        let live = LiveRange::new(&opponents, &dead);
        let want = range::equity(&eval, hero, &flop, &runouts, &live, 3).pooled;
        assert!(close(won / weight, want), "{} vs {want}", won / weight);
    }
}

#[test]
fn turn_sweep_equals_hero_equity() {
    let eval = Evaluator::new();
    let mut rng = Rng(13);
    for _ in 0..6 {
        let c: [u8; 8] = rng.cards();
        let (hero, turn) = ([c[0], c[1], c[2], c[3]], [c[4], c[5], c[6], c[7]]);
        let opponents = random_weights(&mut rng);
        let rivers: Vec<[u8; 2]> =
            (0..52u8).filter(|r| !hero.contains(r) && !turn.contains(r)).map(|r| [r, 0]).collect();
        let swept = sweep::sweep_runouts(&eval, &turn, &rivers, &hero_only(hero), &opponents, 2);
        let (won, weight) = swept[hand_index(hero)];
        let dead = [hero.as_slice(), turn.as_slice()].concat();
        // `equity` wants runouts that complete the board: just the river card here.
        let single: Vec<[u8; 1]> = rivers.iter().map(|r| [r[0]]).collect();
        let want = range::equity(&eval, hero, &turn, &single, &LiveRange::new(&opponents, &dead), 2).pooled;
        assert!(close(won / weight, want), "{} vs {want}", won / weight);
    }
}
