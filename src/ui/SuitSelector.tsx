import clsx from 'clsx';
import { useMemo } from 'react';
import type { MatrixSelection, Suit } from '@/core';
import { SUIT_ORDER } from './cardDisplay';
import { Listbox } from './Listbox';
import { SuitBadge } from './SuitBadge';
import { SuitPatternButtons } from './SuitPatternButtons';
import { impossibleSuits, selectionPossible, withSuit } from './suitSelection';

export interface SuitSelectorProps {
  /** The whole matrix selection: cell, low pair and merge setting decide what is possible. */
  value: MatrixSelection;
  onChange: (selection: MatrixSelection) => void;
  /** Extra suits to disable per position. */
  disabledOptions?: readonly (readonly Suit[])[];
  className?: string;
}

const ANY = 'any';

export function SuitSelector({ value, onChange, disabledOptions, className }: SuitSelectorProps) {
  const impossible = useMemo(() => impossibleSuits(value), [value]);
  const empty = useMemo(() => !selectionPossible(value), [value]);
  const { cell, low } = value;
  const ranks = [cell?.[0], cell?.[1], low?.[0], low?.[1]];

  return (
    <div className={clsx('flex flex-wrap items-center gap-2', className)}>
      <div role="group" aria-label="Suits by card" className="flex gap-1">
        {ranks.map((rank, position) => {
          const suit = value.suits[position] ?? null;
          const blocked = new Set([
            ...(impossible[position] ?? []),
            ...(disabledOptions?.[position] ?? []),
          ]);
          return (
            <Listbox
              key={position}
              aria-label={`Card ${position + 1} suit`}
              value={suit ?? ANY}
              onChange={(next) =>
                onChange({
                  ...value,
                  suits: withSuit(value.suits, position, next === ANY ? null : (next as Suit)),
                })
              }
              options={[
                { value: ANY, content: 'Any' },
                ...SUIT_ORDER.map((s) => ({
                  value: s,
                  content: <SuitBadge suit={s} />,
                  disabled: blocked.has(s),
                })),
              ]}
              className="w-18"
            >
              <span className="text-xs font-medium text-text-muted">{rank ?? 'x'}</span>
              {suit ? <SuitBadge suit={suit} /> : <span className="text-xs">Any</span>}
            </Listbox>
          );
        })}
      </div>
      <SuitPatternButtons value={value} onChange={onChange} />
      {empty && (
        <span role="status" className="text-xs text-warning">
          No hand matches. Press Any to reset suits.
        </span>
      )}
    </div>
  );
}
