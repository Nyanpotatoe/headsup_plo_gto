import { useEffect, useRef } from 'react';
import { ActionChip, Panel, PlayingCard } from '@/ui';
import { STREET_NAMES } from './describe';
import type { LogEntry } from './hand';
import { usePracticeStore } from './usePracticeStore';

const NOTHING: readonly LogEntry[] = [];

export function ActionLog() {
  const log = usePracticeStore((s) => s.hand?.log) ?? NOTHING;
  const heroSeat = usePracticeStore((s) => s.hand?.heroSeat);
  const end = useRef<HTMLLIElement>(null);
  // Braced: newer browsers return a promise here, which React would take for a cleanup.
  useEffect(() => {
    // Optional call: jsdom has no layout, hence no scrollIntoView.
    end.current?.scrollIntoView?.({ block: 'nearest' });
  }, [log]);

  return (
    <Panel title="Action log" className="min-h-0 flex-1">
      <ol aria-label="Action log" className="flex flex-col gap-1">
        {log.length > 0 && <li className="text-xs text-text-muted">{STREET_NAMES.preflop}</li>}
        {log.map((entry, i) =>
          entry.kind === 'board' ? (
            <li key={i} className="flex items-center gap-2 pt-1 text-xs text-text-muted">
              <span className="w-12">{STREET_NAMES[entry.street]}</span>
              <span className="flex gap-px">
                {entry.cards.map((card) => (
                  <PlayingCard key={card} card={card} size="sm" />
                ))}
              </span>
            </li>
          ) : (
            <li key={i} className="flex items-center gap-2 text-xs">
              <span className="w-24">
                {entry.player === heroSeat ? 'Hero' : 'Villain'}{' '}
                <span className="text-text-muted">{entry.player}</span>
              </span>
              <ActionChip label={entry.label} color={entry.color} />
            </li>
          ),
        )}
        <li ref={end} aria-hidden="true" />
      </ol>
    </Panel>
  );
}
