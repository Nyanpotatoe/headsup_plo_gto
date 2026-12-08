import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import type { Card, Hand } from '@/core';
import { sortByRankDesc } from '@/core';
import { useEngineClient } from '@/engine/context';
import { Button, CardPicker, HandCards, SegmentedControl } from '@/ui';
import { AnalysisPanel } from './AnalysisPanel';
import {
  DEFAULT_TOP,
  TOP_MAX,
  TOP_MIN,
  formatEquityQuery,
  parseEquityQuery,
  type EquityQuery,
} from './urlState';
import { useOpponentWeights, type OpponentSpec } from './useOpponent';

type OppKind = OpponentSpec['kind'];

const BOARD_STEP_HINT = 'Pick 3, 4 or 5 cards for the flop, turn or river.';

export function EquityPage() {
  const { search } = useLocation();
  const navigate = useNavigate();
  const client = useEngineClient();
  const query = useMemo(() => parseEquityQuery(search), [search]);

  // Cards are picked one at a time, so the pickers hold partial picks the URL cannot.
  const [heroCards, setHeroCards] = useState<Card[]>(() => [...(query.hand ?? [])]);
  const [boardCards, setBoardCards] = useState<Card[]>(() => [...query.board]);
  const hero = heroCards.length === 4 ? (sortByRankDesc(heroCards) as unknown as Hand) : null;
  const boardReady = [0, 3, 4, 5].includes(boardCards.length);
  const board = boardReady ? boardCards : [];

  const heroKey = hero?.join('') ?? '';
  const boardKey = boardReady ? boardCards.join('') : null;
  const opponent = query.opponent;
  useEffect(() => {
    if (boardKey === null) return;
    const next: EquityQuery = {
      hand: hero,
      board: (boardKey.match(/../g) as Card[] | null) ?? [],
      opponent,
    };
    void navigate({ search: formatEquityQuery(next) }, { replace: true });
    // `hero` is derived from `heroKey`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [heroKey, boardKey, opponent, navigate]);

  const setOpponent = (next: OpponentSpec) =>
    void navigate(
      { search: formatEquityQuery({ hand: hero, board, opponent: next }) },
      { replace: true },
    );
  const fromStudy = opponent.kind === 'study' ? opponent : null;
  const setKind = (kind: OppKind) => {
    if (kind === 'top') setOpponent({ kind, pct: DEFAULT_TOP });
    else if (kind === 'study' && fromStudy) setOpponent(fromStudy);
    else setOpponent({ kind: 'random' });
  };

  const range = useOpponentWeights(opponent);
  const kinds: { id: OppKind; label: string }[] = [
    { id: 'random', label: 'Random' },
    { id: 'top', label: 'Top X%' },
    ...(fromStudy ? [{ id: 'study' as const, label: 'From Study' }] : []),
  ];

  return (
    <div className="flex h-full min-w-[1264px] gap-2 p-2">
      <h1 className="sr-only">Equity</h1>
      <section
        aria-label="Inputs"
        className="flex w-[440px] shrink-0 flex-col gap-3 overflow-y-auto rounded-md border border-border bg-surface p-3"
      >
        <div className="flex flex-col gap-2">
          <h2 className="text-base font-semibold">Hero hand</h2>
          {hero ? <HandCards hand={hero} size="sm" /> : <HandCards faceDown size="sm" />}
          <CardPicker selected={heroCards} disabled={boardCards} max={4} onChange={setHeroCards} />
        </div>
        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold">Board</h2>
            <Button size="sm" variant="ghost" onClick={() => setBoardCards([])}>
              Clear board
            </Button>
          </div>
          {!boardReady && <p className="text-xs text-text-muted">{BOARD_STEP_HINT}</p>}
          <CardPicker selected={boardCards} disabled={heroCards} max={5} onChange={setBoardCards} />
        </div>
        <div className="flex flex-col gap-2">
          <h2 className="text-base font-semibold">Opponent range</h2>
          <SegmentedControl
            aria-label="Opponent range"
            options={kinds}
            value={opponent.kind}
            onChange={setKind}
          />
          {opponent.kind === 'top' && (
            <label className="flex items-center gap-2 text-xs text-text-muted">
              Top hands
              <input
                type="range"
                min={TOP_MIN}
                max={TOP_MAX}
                step={5}
                value={opponent.pct}
                onChange={(e) => setOpponent({ kind: 'top', pct: Number(e.target.value) })}
                className="flex-1 accent-accent"
              />
              <span className="w-10 text-right text-text tabular-nums">{opponent.pct}%</span>
            </label>
          )}
          {range.error && client.available && (
            <p role="alert" className="text-xs text-negative">
              {range.error.message}{' '}
              <button type="button" className="underline" onClick={range.retry}>
                Retry
              </button>
            </p>
          )}
        </div>
      </section>
      <section
        aria-label="Analysis"
        className="min-h-0 flex-1 overflow-y-auto rounded-md border border-border bg-surface"
      >
        <AnalysisPanel hero={hero} board={board} opponent={range.weights} />
      </section>
    </div>
  );
}
