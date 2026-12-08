import clsx from 'clsx';

export interface SpinnerProps {
  size?: 'sm' | 'md';
  label?: string;
  className?: string;
}

export function Spinner({ size = 'md', label = 'Loading', className }: SpinnerProps) {
  return (
    <span
      role="status"
      aria-label={label}
      className={clsx(
        'inline-block shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent',
        size === 'sm' ? 'size-3' : 'size-5',
        className,
      )}
    />
  );
}
