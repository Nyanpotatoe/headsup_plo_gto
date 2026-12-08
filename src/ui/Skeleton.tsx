import clsx from 'clsx';

/** Placeholder block; size it with `className` (e.g. `h-8 w-full`). */
export function Skeleton({ className }: { className?: string }) {
  return (
    <div aria-hidden="true" className={clsx('animate-pulse rounded-sm bg-surface-2', className)} />
  );
}
