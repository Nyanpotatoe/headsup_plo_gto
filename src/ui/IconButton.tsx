import clsx from 'clsx';
import type { ComponentProps } from 'react';
import { BUTTON_VARIANTS, type ButtonSize, type ButtonVariant } from './Button';

export interface IconButtonProps extends ComponentProps<'button'> {
  'aria-label': string;
  variant?: ButtonVariant;
  size?: ButtonSize;
}

export function IconButton({
  variant = 'ghost',
  size = 'md',
  className,
  type = 'button',
  ...rest
}: IconButtonProps) {
  return (
    <button
      {...rest}
      type={type}
      className={clsx(
        'inline-flex shrink-0 cursor-pointer items-center justify-center rounded-md',
        'disabled:cursor-default disabled:opacity-50',
        size === 'sm' ? 'size-6 text-xs' : 'size-8 text-sm',
        BUTTON_VARIANTS[variant],
        className,
      )}
    />
  );
}
