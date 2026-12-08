import type { ReactNode } from 'react';

export interface EmptyStateProps {
  title: string;
  description?: ReactNode;
  action?: ReactNode;
}

export function EmptyState({ title, description, action }: EmptyStateProps) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-2 p-3 text-center">
      <p className="text-sm text-text">{title}</p>
      {description && <p className="text-xs text-text-muted">{description}</p>}
      {action}
    </div>
  );
}
