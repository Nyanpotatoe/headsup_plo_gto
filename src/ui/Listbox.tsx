import clsx from 'clsx';
import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { rovingIndex } from './keyNav';
import { ListboxPopup } from './ListboxPopup';

export interface ListboxOption {
  value: string;
  content: ReactNode;
  disabled?: boolean;
}

export interface ListboxProps {
  'aria-label': string;
  value: string;
  options: readonly ListboxOption[];
  onChange: (value: string) => void;
  /** What the closed control shows. */
  children: ReactNode;
  disabled?: boolean;
  className?: string;
  popupClassName?: string;
}

/** A select whose options can hold rich content, which a native `<select>` cannot. */
export function Listbox(props: ListboxProps) {
  const { value, options, onChange, children, disabled, className, popupClassName } = props;
  const label = props['aria-label'];
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const [active, setActive] = useState<number | null>(null);
  const open = active !== null && !disabled;

  const openList = () =>
    setActive(
      Math.max(
        options.findIndex((o) => o.value === value),
        0,
      ),
    );
  const close = () => {
    setActive(null);
    trigger.current?.focus();
  };
  const pick = (index: number) => {
    const option = options[index];
    if (!option || option.disabled) return;
    onChange(option.value);
    close();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (active === null) return;
    if (e.key === 'Tab') return setActive(null);
    if (e.key === 'Escape') close();
    else if (e.key === 'Enter' || e.key === ' ') pick(active);
    else {
      let next = rovingIndex(e.key, active, options.length);
      // Skip disabled rows, giving up after a full lap.
      for (let i = 0; next !== null && options[next]?.disabled && i < options.length; i++) {
        next = rovingIndex(
          e.key === 'End' ? 'ArrowUp' : e.key === 'Home' ? 'ArrowDown' : e.key,
          next,
          options.length,
        );
      }
      if (next === null) return;
      setActive(next);
    }
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div
      className={clsx('relative inline-block', className)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setActive(null);
      }}
    >
      <button
        ref={trigger}
        type="button"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => (open ? setActive(null) : openList())}
        onKeyDown={(e) => {
          if (open || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
          e.preventDefault();
          openList();
        }}
        className="flex h-8 w-full cursor-pointer items-center gap-2 rounded-md border border-border bg-surface-2 px-2 text-sm hover:border-text-muted disabled:cursor-default disabled:opacity-50"
      >
        {children}
        <span aria-hidden="true" className="ml-auto text-xs text-text-muted">
          {'▾'}
        </span>
      </button>
      {open && (
        <ListboxPopup
          id={id}
          label={label}
          value={value}
          options={options}
          active={active}
          onActivate={setActive}
          onPick={pick}
          onKeyDown={onKeyDown}
          className={popupClassName}
        />
      )}
    </div>
  );
}
