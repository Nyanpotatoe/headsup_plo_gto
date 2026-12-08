import { useState } from 'react';
import { fullDeck, removeDead, sortByRankDesc } from '@/core';
import type { Card } from '@/core';
import { createRng } from '@/lib';
import { boardStep } from '@/solutions';
import type { NodeState, PathStep } from '@/solutions';
import { Button, CardPicker, Panel, PlayingCard } from '@/ui';
import { rememberBoard, usableBoards } from './recentBoards';

function randomCards(count: number, dead: readonly Card[], seed: number): Card[] {
  const rng = createRng(seed);
  const deck = removeDead(fullDeck(), dead);
  const picked: Card[] = [];
  while (picked.length < count) {
    picked.push(...deck.splice(rng.int(deck.length), 1));
  }
  return picked;
}

export function BoardSelector({
  node,
  onDeal,
  onBack,
}: {
  node: NodeState;
  onDeal: (step: PathStep) => void;
  onBack: () => void;
}) {
  const count = node.board.length === 0 ? 3 : 1;
  const [selected, setSelected] = useState<Card[]>([]);
  const [recent] = useState(() => usableBoards(count, node.board));
  const deal = (cards: readonly Card[]) => {
    // A flop is a set, so it is written one way; this also keeps links and caches stable.
    const ordered = sortByRankDesc(cards);
    rememberBoard(ordered);
    onDeal(boardStep(ordered));
  };

  return (
    <Panel
      title={`Deal the ${node.street}`}
      className="h-full"
      actions={
        <Button size="sm" variant="ghost" onClick={onBack}>
          Back
        </Button>
      }
    >
      <div className="flex h-full flex-col items-center justify-center gap-3">
        <p className="text-xs text-text-muted">
          Pick {count === 1 ? 'a card' : `${count} cards`} ({selected.length}/{count})
        </p>
        <CardPicker selected={selected} disabled={node.board} max={count} onChange={setSelected} />
        <div className="flex gap-2">
          <Button onClick={() => setSelected(randomCards(count, node.board, Date.now()))}>
            Random
          </Button>
          <Button
            variant="primary"
            disabled={selected.length !== count}
            onClick={() => deal(selected)}
          >
            Confirm
          </Button>
        </div>
        {recent.length > 0 && (
          <div role="group" aria-label="Recent boards" className="flex items-center gap-2">
            <span className="text-xs text-text-muted">Recent</span>
            {recent.map((cards) => (
              <button
                key={cards.join('')}
                type="button"
                aria-label={`Deal ${cards.join(' ')}`}
                onClick={() => deal(cards)}
                className="flex cursor-pointer gap-px rounded-md border border-border bg-surface-2 p-1 hover:border-text-muted"
              >
                {cards.map((card) => (
                  <PlayingCard key={card} card={card} size="xs" />
                ))}
              </button>
            ))}
          </div>
        )}
      </div>
    </Panel>
  );
}
