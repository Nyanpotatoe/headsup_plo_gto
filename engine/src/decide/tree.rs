//! Port of the app's bet tree (src/solutions/tree.ts, actions.ts, spots.ts). SPEC_D section 1.
use super::*;

/// A size that would use at least this share of the stack behind is played as all-in.
const ALLIN_THRESHOLD: f64 = 0.9;

/// Chips are tracked to the hundredth of a big blind, as in the TS tree.
pub fn r2(x: f64) -> f64 {
    (x * 100.0).round() / 100.0
}

pub fn hu_100() -> SpotConfig {
    SpotConfig {
        id: "hu-100".into(),
        stack_bb: 100.0,
        sb: 0.5,
        bb: 1.0,
        sizing: Sizing {
            preflop_raise_fracs: vec![1.0],
            max_preflop_raises: 4,
            postflop_bet_fracs: vec![0.33, 0.66, 1.0],
            postflop_raise_fracs: vec![1.0],
            max_postflop_raises: 3,
        },
    }
}

pub fn spot(id: &str) -> Result<SpotConfig, String> {
    match id {
        "hu-100" => Ok(hu_100()),
        _ => Err(format!("unknown spot: \"{id}\"")),
    }
}

pub fn is_board_step(s: &str) -> bool {
    s.starts_with("board:")
}

/// Card text as in the TS core: rank in `23456789TJQKA`, suit in `cdhs`.
pub fn parse_card(s: &str) -> Result<u8, String> {
    let b = s.as_bytes();
    let rank = b.first().and_then(|r| b"23456789TJQKA".iter().position(|x| x == r));
    let suit = b.get(1).and_then(|r| b"cdhs".iter().position(|x| x == r));
    match (rank, suit, b.len()) {
        (Some(r), Some(s), 2) => Ok((r * 4 + s) as u8),
        _ => Err(format!("invalid card: \"{s}\"")),
    }
}

pub fn format_card(c: u8) -> String {
    format!("{}{}", b"23456789TJQKA"[(c >> 2) as usize] as char, b"cdhs"[(c & 3) as usize] as char)
}

pub fn board_step(cards: &[u8]) -> String {
    format!("board:{}", cards.iter().map(|&c| format_card(c)).collect::<String>())
}

fn parse_cards(s: &str) -> Result<Vec<u8>, String> {
    if s.len() % 2 != 0 {
        return Err(format!("invalid cards: \"{s}\""));
    }
    (0..s.len() / 2).map(|i| parse_card(&s[2 * i..2 * i + 2])).collect()
}

/// The action ids taken since the last card was dealt.
fn street_steps(path: &[String]) -> &[String] {
    let start = path.iter().rposition(|s| is_board_step(s)).map_or(0, |i| i + 1);
    &path[start..]
}

/// `b<digits>`, `r<digits>` or `allin`.
fn is_aggressive(id: &str) -> bool {
    id == "allin" || (id.len() > 1 && (id.starts_with('b') || id.starts_with('r')) && id[1..].bytes().all(|c| c.is_ascii_digit()))
}

fn raise_cap_reached(spot: &SpotConfig, node: &NodeState, facing_bet: bool) -> bool {
    let aggressive = street_steps(&node.path).iter().filter(|s| is_aggressive(s)).count() as i64;
    if node.street == Street::Preflop {
        return aggressive >= i64::from(spot.sizing.max_preflop_raises);
    }
    // Postflop the opening bet is not a raise.
    facing_bet && aggressive - 1 >= i64::from(spot.sizing.max_postflop_raises)
}

fn aggressive_actions(spot: &SpotConfig, node: &NodeState, me: Seat, passive: &[Action]) -> Vec<Action> {
    let opp = me.other();
    let mine = node.committed[me.index()];
    let stack = node.stacks[me.index()];
    let to_call = (node.committed[opp.index()] - mine).max(0.0);
    if stack <= to_call || node.stacks[opp.index()] <= 0.0 || raise_cap_reached(spot, node, to_call > 0.0) {
        return vec![];
    }
    let preflop = node.street == Street::Preflop;
    let is_raise = preflop || to_call > 0.0;
    let fracs = if preflop {
        &spot.sizing.preflop_raise_fracs
    } else if is_raise {
        &spot.sizing.postflop_raise_fracs
    } else {
        &spot.sizing.postflop_bet_fracs
    };
    let mut actions: Vec<Action> = vec![];
    for &frac in fracs {
        let mut amount = r2(mine + to_call + frac * (node.pot + to_call));
        if !is_raise {
            amount = amount.max(spot.bb);
        }
        let allin = amount - mine >= ALLIN_THRESHOLD * stack;
        if allin {
            amount = r2(mine + stack);
        }
        if passive.iter().chain(&actions).any(|a| a.amount == amount) {
            continue;
        }
        if allin {
            actions.push(Action { id: "allin".into(), kind: ActionKind::Allin, amount, size_frac: None });
            continue;
        }
        let pct = (frac * 100.0).round() as i64;
        actions.push(Action {
            id: format!("{}{pct}", if is_raise { 'r' } else { 'b' }),
            kind: if is_raise { ActionKind::Raise } else { ActionKind::Bet },
            amount,
            size_frac: Some(frac),
        });
    }
    actions
}

/// Pot-limit actions for `node.to_act`, passive first, then by size.
pub fn legal_actions(spot: &SpotConfig, node: &NodeState) -> Vec<Action> {
    let Some(me) = node.to_act else { return vec![] };
    let mine = node.committed[me.index()];
    let to_call = (node.committed[me.other().index()] - mine).max(0.0);
    let mut out = if to_call > 0.0 {
        let paid = to_call.min(node.stacks[me.index()]);
        vec![
            Action { id: "f".into(), kind: ActionKind::Fold, amount: mine, size_frac: None },
            Action { id: "c".into(), kind: ActionKind::Call, amount: r2(mine + paid), size_frac: None },
        ]
    } else {
        vec![Action { id: "x".into(), kind: ActionKind::Check, amount: mine, size_frac: None }]
    };
    let aggressive = aggressive_actions(spot, node, me, &out);
    out.extend(aggressive);
    out
}

fn with_actions(spot: &SpotConfig, mut node: NodeState) -> NodeState {
    node.actions = legal_actions(spot, &node);
    node
}

/// Preflop, blinds posted, SB (the button) to act.
pub fn root_node(spot: &SpotConfig) -> NodeState {
    with_actions(
        spot,
        NodeState {
            spot_id: spot.id.clone(),
            path: vec![],
            street: Street::Preflop,
            board: vec![],
            pot: r2(spot.sb + spot.bb),
            stacks: [r2(spot.stack_bb - spot.sb), r2(spot.stack_bb - spot.bb)],
            committed: [spot.sb, spot.bb],
            to_act: Some(Seat::Sb),
            awaiting_board: false,
            terminal: None,
            actions: vec![],
        },
    )
}

/// Closes the betting on the current street: deal the next one, or show down after the river.
fn close_street(mut node: NodeState) -> NodeState {
    node.committed = [0.0; 2];
    node.to_act = None;
    node.actions = vec![];
    node.street = match node.street {
        Street::River => {
            node.terminal = Some(Terminal::Showdown);
            return node;
        }
        Street::Preflop => Street::Flop,
        Street::Flop => Street::Turn,
        Street::Turn => Street::River,
    };
    node.awaiting_board = true;
    node
}

fn deal(spot: &SpotConfig, node: &NodeState, step: &str) -> Result<NodeState, String> {
    if !node.awaiting_board {
        return Err(format!("cannot deal \"{step}\": the node is not awaiting a board"));
    }
    let cards = parse_cards(&step["board:".len()..])?;
    if step != board_step(&cards) {
        return Err(format!("malformed board step: \"{step}\""));
    }
    let needed = if node.board.is_empty() { 3 } else { 1 };
    if cards.len() != needed {
        return Err(format!("\"{step}\": the {:?} needs {needed} card(s)", node.street));
    }
    let mut board = node.board.clone();
    board.extend(&cards);
    let mut sorted = board.clone();
    sorted.sort_unstable();
    sorted.dedup();
    if sorted.len() != board.len() {
        return Err(format!("\"{step}\": card already on the board"));
    }
    let mut dealt = node.clone();
    dealt.path.push(step.to_string());
    dealt.board = board;
    dealt.awaiting_board = false;
    // Nobody can bet once a player is all-in, so the rest of the board simply runs out.
    if dealt.stacks[0] <= 0.0 || dealt.stacks[1] <= 0.0 {
        return Ok(close_street(dealt));
    }
    dealt.to_act = Some(Seat::Bb);
    Ok(with_actions(spot, dealt))
}

fn act(spot: &SpotConfig, node: &NodeState, step: &str) -> Result<NodeState, String> {
    let me = node.to_act.ok_or_else(|| format!("cannot act \"{step}\": nobody is to act"))?;
    let action = node
        .actions
        .iter()
        .find(|a| a.id == step)
        .ok_or_else(|| format!("illegal action \"{step}\"; legal: {}", node.actions.iter().map(|a| a.id.as_str()).collect::<Vec<_>>().join(", ")))?;
    let mut next = node.clone();
    next.path.push(step.to_string());
    if action.kind == ActionKind::Fold {
        next.to_act = None;
        next.actions = vec![];
        next.terminal = Some(Terminal::Fold { winner: me.other() });
        return Ok(next);
    }
    let added = action.amount - node.committed[me.index()];
    next.pot = r2(node.pot + added);
    next.stacks[me.index()] = r2(node.stacks[me.index()] - added);
    next.committed[me.index()] = action.amount;
    // A check or call ends the street unless it is the first action (a limp, or the opening check).
    let passive = matches!(action.kind, ActionKind::Check | ActionKind::Call);
    if passive && street_steps(&next.path).len() >= 2 {
        return Ok(close_street(next));
    }
    next.to_act = Some(me.other());
    Ok(with_actions(spot, next))
}

/// Applies an action id or a `board:` step.
pub fn apply_step(spot: &SpotConfig, node: &NodeState, step: &str) -> Result<NodeState, String> {
    if node.spot_id != spot.id {
        return Err(format!("node belongs to \"{}\", not \"{}\"", node.spot_id, spot.id));
    }
    if node.terminal.is_some() {
        return Err(format!("cannot apply \"{step}\": the hand is over"));
    }
    if is_board_step(step) {
        deal(spot, node, step)
    } else {
        act(spot, node, step)
    }
}

pub fn node_at(spot: &SpotConfig, path: &[String]) -> Result<NodeState, String> {
    let mut node = root_node(spot);
    for (i, step) in path.iter().enumerate() {
        node = apply_step(spot, &node, step).map_err(|e| format!("invalid path \"{}\" at step {}: {e}", path.join("."), i + 1))?;
    }
    Ok(node)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::decide::realization::mini_json::{parse, Json};

    fn seat(s: &Json) -> Option<Seat> {
        match s {
            Json::Null => None,
            v => Some(if v.str() == "SB" { Seat::Sb } else { Seat::Bb }),
        }
    }

    fn spot_from(j: &Json) -> SpotConfig {
        let s = j.get("sizing");
        let fr = |k: &str| s.get(k).arr().iter().map(Json::num).collect::<Vec<f64>>();
        SpotConfig {
            id: j.get("id").str().to_string(),
            stack_bb: j.get("stackBb").num(),
            sb: j.get("sb").num(),
            bb: j.get("bb").num(),
            sizing: Sizing {
                preflop_raise_fracs: fr("preflopRaiseFracs"),
                max_preflop_raises: s.get("maxPreflopRaises").num() as u32,
                postflop_bet_fracs: fr("postflopBetFracs"),
                postflop_raise_fracs: fr("postflopRaiseFracs"),
                max_postflop_raises: s.get("maxPostflopRaises").num() as u32,
            },
        }
    }

    #[test]
    fn matches_the_ts_tree_on_every_vector() {
        let fixture = parse(include_str!("../../data/tree_vectors.json")).expect("fixture parses");
        let spots: Vec<SpotConfig> = fixture.get("spots").arr().iter().map(spot_from).collect();
        let hu = spots.iter().find(|s| s.id == "hu-100").expect("hu-100 in fixture");
        assert_eq!(*hu, hu_100(), "stale fixture or constant");
        assert_eq!(spots.len(), 4);
        let vectors = fixture.get("vectors").arr();
        assert!(vectors.len() >= 300);
        let mut showdowns = 0;
        for v in vectors {
            let spot = spots.iter().find(|s| s.id == v.get("spot").str()).expect("known spot");
            let path: Vec<String> = v.get("path").arr().iter().map(|s| s.str().to_string()).collect();
            let n = node_at(spot, &path).unwrap_or_else(|e| panic!("{e}"));
            let want = v.get("node");
            let ctx = format!("{}: {}", spot.id, path.join("."));
            let street = match want.get("street").str() {
                "preflop" => Street::Preflop,
                "flop" => Street::Flop,
                "turn" => Street::Turn,
                _ => Street::River,
            };
            assert_eq!(n.street, street, "{ctx}");
            let board: Vec<u8> = want.get("board").arr().iter().map(|c| parse_card(c.str()).unwrap()).collect();
            assert_eq!(n.board, board, "{ctx}");
            assert_eq!(n.pot, want.get("pot").num(), "{ctx}");
            let pair = |k: &str| -> [f64; 2] {
                let a = want.get(k).arr();
                [a[0].num(), a[1].num()]
            };
            assert_eq!(n.stacks, pair("stacks"), "{ctx}");
            assert_eq!(n.committed, pair("committed"), "{ctx}");
            assert_eq!(n.to_act, seat(want.get("toAct")), "{ctx}");
            assert_eq!(n.awaiting_board, want.get("awaitingBoard").bool(), "{ctx}");
            let t = want.get("terminal");
            let terminal = match t {
                Json::Null => None,
                _ if t.get("kind").str() == "fold" => Some(Terminal::Fold { winner: seat(t.get("winner")).unwrap() }),
                _ => Some(Terminal::Showdown),
            };
            assert_eq!(n.terminal, terminal, "{ctx}");
            if terminal == Some(Terminal::Showdown) {
                showdowns += 1;
            }
            let actions: Vec<Action> = want
                .get("actions")
                .arr()
                .iter()
                .map(|a| Action {
                    id: a.get("id").str().to_string(),
                    kind: match a.get("kind").str() {
                        "fold" => ActionKind::Fold,
                        "check" => ActionKind::Check,
                        "call" => ActionKind::Call,
                        "bet" => ActionKind::Bet,
                        "raise" => ActionKind::Raise,
                        _ => ActionKind::Allin,
                    },
                    amount: a.get("amount").num(),
                    size_frac: a.try_get("sizeFrac").map(Json::num),
                })
                .collect();
            assert_eq!(n.actions, actions, "{ctx}");
            assert_eq!(n.path, path, "{ctx}");
        }
        assert!(showdowns > 20, "fixture covers showdowns");
    }

    #[test]
    fn rejects_illegal_steps() {
        let s = hu_100();
        assert!(node_at(&s, &["x".to_string()]).is_err());
        assert!(node_at(&s, &["c".into(), "board:AsKsQs".into()]).is_err_and(|e| e.contains("awaiting")));
        assert!(spot("nope").is_err());
    }
}
