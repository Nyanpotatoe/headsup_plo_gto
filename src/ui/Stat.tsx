import clsx from 'clsx';
import type { ReactNode } from 'react';

export interface StatProps {
  label: string;
  value: ReactNode;
  /** Colors the value by sign: positive, negative, or neutral at 0. */
  delta?: number;
}

export function Stat({ label, value, delta }: StatProps) {
  return (
    <dl className="flex flex-col">
      <dt className="text-xs text-text-muted">{label}</dt>
      <dd
        className={clsx(
          'text-sm font-medium tabular-nums',
          delta !== undefined && delta > 0 && 'text-positive',
          delta !== undefined && delta < 0 && 'text-negative',
        )}
      >
        {value}
      </dd>
    </dl>
  );
}
