import { createContext } from 'react';
import { fmtBb } from '@/lib';

/** True while the surrounding result is approximate: single-hand EVs are then hidden. */
export const ApproxContext = createContext(false);

/** Absent `quality` means exact (mock provider). */
export const isApproximate = (r: { quality?: number } | null | undefined): boolean =>
  (r?.quality ?? 0) > 0;

const KIND: Readonly<Record<number, string>> = {
  1: 'Sampled lookahead: EVs are estimates.',
  2: 'Depth-limited: later streets are approximated.',
};

export function ApproxBadge({ quality, seRoot }: { quality?: number; seRoot?: number }) {
  if (!quality) return null;
  return (
    <span
      title={`${KIND[quality] ?? 'EVs are estimates.'} Single-hand EVs are hidden; group EVs are shown.`}
      className="inline-flex shrink-0 items-center gap-1 rounded-sm border border-warning px-1.5 text-xs text-warning"
    >
      Approximate
      {seRoot !== undefined && seRoot > 0 && (
        <span className="tabular-nums">±{fmtBb(seRoot)} bb</span>
      )}
    </span>
  );
}

/** `progress` is 0..1; nothing shows without it or once it is done. */
export function SolveProgress({ progress, label }: { progress?: number; label?: string }) {
  if (progress === undefined || progress >= 1) return null;
  const pct = Math.round(Math.max(0, progress) * 100);
  return (
    <div className="flex items-center gap-2 text-xs text-text-muted">
      <span>{label ?? 'Solving'}</span>
      <div
        role="progressbar"
        aria-label={label ?? 'Solving'}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        className="h-1.5 flex-1 overflow-hidden rounded-sm bg-surface-2"
      >
        <div className="h-full bg-accent" style={{ width: `${pct}%` }} />
      </div>
      <span className="w-8 text-right tabular-nums">{pct}%</span>
    </div>
  );
}
