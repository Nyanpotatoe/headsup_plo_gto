import clsx from 'clsx';

export interface ToggleProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}

export function Toggle({ label, checked, onChange, disabled }: ToggleProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className="inline-flex cursor-pointer items-center gap-2 rounded-md text-xs text-text-muted hover:text-text disabled:cursor-default disabled:opacity-50"
    >
      <span
        aria-hidden="true"
        className={clsx(
          'flex h-4 w-7 shrink-0 items-center rounded-full border p-px',
          checked ? 'justify-end border-accent bg-accent' : 'border-border bg-surface-2',
        )}
      >
        <span className="size-3 rounded-full bg-text" />
      </span>
      {label}
    </button>
  );
}
