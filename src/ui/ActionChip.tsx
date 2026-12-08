import clsx from 'clsx';
import { fmtPct } from '@/lib';

export interface ActionChipProps {
  label: string;
  /** From `actionColor`. */
  color: string;
  freq?: number;
  size?: 'sm' | 'md';
  /** Makes the chip a button. */
  onClick?: () => void;
  selected?: boolean;
  className?: string;
}

export function ActionChip({
  label,
  color,
  freq,
  size = 'sm',
  onClick,
  selected,
  className,
}: ActionChipProps) {
  const classes = clsx(
    'inline-flex shrink-0 items-center justify-between gap-2 rounded-sm font-medium whitespace-nowrap text-white',
    '[text-shadow:0_1px_1px_var(--color-bg)]',
    size === 'sm' ? 'h-6 px-2 text-xs' : 'h-9 px-3 text-sm',
    selected && 'ring-2 ring-text ring-inset',
    onClick && 'cursor-pointer hover:brightness-110',
    className,
  );
  const content = (
    <>
      <span>{label}</span>
      {freq !== undefined && <span className="tabular-nums">{fmtPct(freq)}</span>}
    </>
  );

  return onClick ? (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={selected}
      className={classes}
      style={{ backgroundColor: color }}
    >
      {content}
    </button>
  ) : (
    <span className={classes} style={{ backgroundColor: color }}>
      {content}
    </span>
  );
}
