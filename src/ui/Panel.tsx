import clsx from 'clsx';
import { useId, type ReactNode } from 'react';

export interface PanelProps {
  title: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}

export function Panel({ title, actions, children, className, bodyClassName }: PanelProps) {
  const titleId = useId();
  return (
    <section
      aria-labelledby={titleId}
      className={clsx(
        'flex min-h-0 flex-col overflow-hidden rounded-md border border-border bg-surface',
        className,
      )}
    >
      <header className="flex min-h-10 shrink-0 items-center justify-between gap-3 border-b border-border px-3 py-1">
        <h2 id={titleId} className="truncate text-base font-semibold">
          {title}
        </h2>
        {actions && <div className="flex items-center gap-2">{actions}</div>}
      </header>
      <div className={clsx('min-h-0 flex-1 overflow-auto p-3', bodyClassName)}>{children}</div>
    </section>
  );
}
