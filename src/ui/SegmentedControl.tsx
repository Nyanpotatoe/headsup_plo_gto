import clsx from 'clsx';
import type { KeyboardEvent } from 'react';
import { rovingIndex } from './keyNav';

export interface SegmentOption<T extends string = string> {
  id: T;
  label: string;
}

export interface SegmentedControlProps<T extends string> {
  options: readonly SegmentOption<T>[];
  value: T;
  onChange: (id: T) => void;
  'aria-label': string;
  className?: string;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  className,
  ...rest
}: SegmentedControlProps<T>) {
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const next = rovingIndex(
      e.key,
      options.findIndex((o) => o.id === value),
      options.length,
    );
    const option = next === null ? undefined : options[next];
    if (!option) return;
    e.preventDefault();
    onChange(option.id);
    e.currentTarget.querySelectorAll('button')[next as number]?.focus();
  };

  return (
    <div
      role="radiogroup"
      aria-label={rest['aria-label']}
      onKeyDown={onKeyDown}
      className={clsx('inline-flex gap-px rounded-md border border-border p-px', className)}
    >
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          role="radio"
          aria-checked={option.id === value}
          tabIndex={option.id === value ? 0 : -1}
          onClick={() => onChange(option.id)}
          className={clsx(
            'cursor-pointer rounded-sm px-2 py-0.5 text-xs',
            option.id === value
              ? 'bg-surface-2 text-text'
              : 'text-text-muted hover:bg-surface-2 hover:text-text',
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
