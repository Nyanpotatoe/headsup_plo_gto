import clsx from 'clsx';
import type { ComponentProps } from 'react';

export function TextInput({ className, type = 'text', ...rest }: ComponentProps<'input'>) {
  return (
    <input
      {...rest}
      type={type}
      className={clsx(
        'h-8 min-w-0 rounded-md border border-border bg-surface-2 px-2 text-sm text-text',
        'placeholder:text-text-muted hover:border-text-muted disabled:opacity-50',
        className,
      )}
    />
  );
}
