import clsx from 'clsx';
import { useMemo } from 'react';
import { fmtCombos } from '@/lib';
import type { Action, GroupStat } from '@/solutions';
import { actionSegments } from './action-colors';
import { FrequencyBar } from './FrequencyBar';
import { combineStats } from './groupStats';
import { Listbox } from './Listbox';

export interface LowPairSelectProps {
  /** `MatrixStats.lowPairs`; empty (no cell selected) disables the control. */
  options: readonly GroupStat[];
  actions: readonly Action[];
  /** Ranks of cards 3 and 4, or null for any. */
  value: string | null;
  onChange: (low: string | null) => void;
  disabled?: boolean;
  className?: string;
}

const ANY = 'any';

function Row({
  label,
  stat,
  actions,
}: {
  label: string;
  stat: GroupStat;
  actions: readonly Action[];
}) {
  return (
    <span className={clsx('flex flex-1 items-center gap-2', stat.combos <= 0 && 'text-text-muted')}>
      <span className="w-8 text-left font-medium">{label}</span>
      <FrequencyBar
        segments={stat.combos > 0 ? actionSegments(actions, stat.freqs) : []}
        height={8}
        tooltip={false}
        className="w-28"
      />
      <span className="w-14 text-right tabular-nums">{fmtCombos(stat.combos)}</span>
    </span>
  );
}

export function LowPairSelect({
  options,
  actions,
  value,
  onChange,
  disabled,
  className,
}: LowPairSelectProps) {
  const any = useMemo(() => combineStats(ANY, options), [options]);
  const rows = [
    { value: ANY, content: <Row label="Any" stat={any} actions={actions} /> },
    ...options.map((stat) => ({
      value: stat.key,
      content: <Row label={stat.key} stat={stat} actions={actions} />,
    })),
  ];

  return (
    <Listbox
      aria-label="Cards 3 and 4"
      value={value ?? ANY}
      options={rows}
      onChange={(next) => onChange(next === ANY ? null : next)}
      disabled={disabled || options.length === 0}
      className={className}
    >
      <span className="text-xs text-text-muted">3rd/4th</span>
      <span className="min-w-8 text-left font-medium">{value ?? 'Any'}</span>
    </Listbox>
  );
}
