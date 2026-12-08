import { useEffect, useRef } from 'react';
import { parseCards } from '@/core';
import type { Card } from '@/core';
import { fmtBb } from '@/lib';
import { isBoardStep } from '@/solutions';
import type { ActionPath, NodeState, PathStep } from '@/solutions';
import { ActionChip, BoardCards, PlayingCard, Stat, actionColor } from '@/ui';
import type { NodeChain } from './useNodeChain';

const STREET_OF_BOARD: Readonly<Record<number, string>> = { 3: 'Flop', 4: 'Turn', 5: 'River' };

export const boardCardsOf = (step: PathStep): Card[] => parseCards(step.slice('board:'.length));

function Step({
  step,
  before,
  after,
  onClick,
}: {
  step: PathStep;
  before: NodeState;
  after: NodeState;
  onClick: () => void;
}) {
  if (isBoardStep(step)) {
    const street = STREET_OF_BOARD[after.board.length] ?? 'Board';
    return (
      <button
        type="button"
        aria-label={`Back to the ${street.toLowerCase()} deal`}
        onClick={onClick}
        className="flex shrink-0 cursor-pointer items-center gap-1 rounded-md border border-border bg-surface-2 px-2 py-0.5 text-xs hover:border-text-muted"
      >
        <span className="text-text-muted">{street}</span>
        {boardCardsOf(step).map((card) => (
          <PlayingCard key={card} card={card} size="xs" />
        ))}
      </button>
    );
  }
  const action = before.actions.find((a) => a.id === step);
  if (!action) return null;
  return (
    <ActionChip
      label={`${before.toAct} ${action.label}`}
      color={actionColor(action, before.actions)}
      onClick={onClick}
    />
  );
}

function Current({ node }: { node: NodeState }) {
  const text = node.terminal
    ? 'Hand over'
    : node.awaitingBoard
      ? `Deal the ${node.street}`
      : `${node.toAct} to act`;
  return (
    <span
      aria-current="step"
      className="relative inline-flex h-6 shrink-0 items-center rounded-sm bg-surface-2 px-2 text-xs font-medium"
    >
      <span
        aria-hidden="true"
        className="absolute inset-0 animate-pulse rounded-sm border-2 border-accent"
      />
      {text}
    </span>
  );
}

const Arrow = () => (
  <span aria-hidden="true" className="shrink-0 text-xs text-text-muted">
    →
  </span>
);

export function ActionStrip({
  spotName,
  chain,
  onPath,
}: {
  spotName: string;
  chain: NodeChain;
  onPath: (path: ActionPath) => void;
}) {
  const { path, nodes, node } = chain;
  const trail = useRef<HTMLDivElement>(null);
  // Long lines scroll sideways; keep the current decision in view.
  useEffect(() => {
    if (trail.current) trail.current.scrollLeft = trail.current.scrollWidth;
  }, [path]);

  return (
    <nav
      aria-label="Action history"
      className="flex shrink-0 items-center gap-3 rounded-md border border-border bg-surface px-3 py-1"
    >
      <div
        ref={trail}
        className="flex min-w-0 flex-1 items-center gap-2 overflow-x-auto py-1 [scrollbar-width:thin]"
      >
        <button
          type="button"
          aria-label={`${spotName}: back to the start`}
          onClick={() => onPath([])}
          className="shrink-0 cursor-pointer rounded-md border border-border bg-surface-2 px-2 py-0.5 text-xs font-medium whitespace-nowrap hover:border-text-muted"
        >
          {spotName}
        </button>
        {path.map((step, i) => (
          <span key={i} className="flex shrink-0 items-center gap-2">
            <Arrow />
            <Step
              step={step}
              before={nodes[i] as NodeState}
              after={nodes[i + 1] as NodeState}
              onClick={() => onPath(path.slice(0, i))}
            />
          </span>
        ))}
        <Arrow />
        <Current node={node} />
      </div>
      <div className="flex shrink-0 items-center gap-4">
        {node.board.length > 0 && <BoardCards board={node.board} size="sm" />}
        <Stat label="Pot" value={fmtBb(node.pot)} />
        <Stat label="SB stack" value={fmtBb(node.stacks.SB)} />
        <Stat label="BB stack" value={fmtBb(node.stacks.BB)} />
      </div>
    </nav>
  );
}
