import clsx from 'clsx';
import type { ComponentProps } from 'react';

/** Native select; pass `<option>` children and the usual props. */
export function Select({ className, ...rest }: ComponentProps<'select'>) {
  return (
    <select
      {...rest}
      className={clsx(
        'h-8 cursor-pointer rounded-md border border-border bg-surface-2 px-2 text-sm text-text',
        'hover:border-text-muted disabled:cursor-default disabled:opacity-50',
        className,
      )}
    />
  );
}
