import type { ReactNode } from 'react';

/** A labelled number with a one-line plain explanation under it. */
export function Figure({
  label,
  value,
  caption,
  tone,
}: {
  label: string;
  value: ReactNode;
  caption: string;
  tone?: 'positive' | 'negative';
}) {
  return (
    <div className="flex flex-col">
      <span className="text-xs text-text-muted">{label}</span>
      <span
        className={
          tone === 'positive'
            ? 'text-sm font-medium text-positive tabular-nums'
            : tone === 'negative'
              ? 'text-sm font-medium text-negative tabular-nums'
              : 'text-sm font-medium tabular-nums'
        }
      >
        {value}
      </span>
      <span className="text-xs text-text-muted">{caption}</span>
    </div>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2 border-t border-border pt-3 first:border-t-0 first:pt-0">
      <h3 className="text-sm font-semibold">{title}</h3>
      {children}
    </section>
  );
}

/** Signed percentage points, e.g. `+1.2 pts`. */
export const fmtPts = (delta: number): string =>
  Math.abs(delta) < 0.0005
    ? '0 pts'
    : `${delta > 0 ? '+' : '-'}${(Math.abs(delta) * 100).toFixed(1)} pts`;
