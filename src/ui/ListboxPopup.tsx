import clsx from 'clsx';
import { useEffect, useRef, type KeyboardEvent } from 'react';
import type { ListboxOption } from './Listbox';

export interface ListboxPopupProps {
  id: string;
  label: string;
  value: string;
  options: readonly ListboxOption[];
  active: number;
  onActivate: (index: number) => void;
  onPick: (index: number) => void;
  onKeyDown: (e: KeyboardEvent) => void;
  className?: string;
}

export function ListboxPopup(props: ListboxPopupProps) {
  const { id, label, value, options, active, onActivate, onPick, onKeyDown, className } = props;
  const list = useRef<HTMLUListElement>(null);

  useEffect(() => list.current?.focus(), []);
  useEffect(() => {
    // Optional call: jsdom does not implement scrollIntoView.
    list.current?.children[active]?.scrollIntoView?.({ block: 'nearest' });
  }, [active]);

  return (
    <ul
      ref={list}
      role="listbox"
      aria-label={label}
      aria-activedescendant={`${id}-${active}`}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      // Keeps focus on the list while the pointer is used.
      onMouseDown={(e) => e.preventDefault()}
      className={clsx(
        'absolute top-full left-0 z-40 mt-1 max-h-72 w-max min-w-full overflow-x-hidden overflow-y-auto rounded-md border border-border bg-surface p-1',
        className,
      )}
    >
      {options.map((option, i) => (
        <li
          key={option.value}
          id={`${id}-${i}`}
          role="option"
          aria-selected={option.value === value}
          aria-disabled={option.disabled || undefined}
          onMouseEnter={() => onActivate(i)}
          onClick={() => onPick(i)}
          className={clsx(
            'flex h-7 cursor-pointer items-center gap-2 border-l-2 px-2 text-xs whitespace-nowrap',
            option.value === value ? 'border-accent bg-surface-2' : 'border-transparent',
            i === active && 'bg-surface-2',
            option.disabled && 'cursor-default opacity-30',
          )}
        >
          {option.content}
        </li>
      ))}
    </ul>
  );
}
