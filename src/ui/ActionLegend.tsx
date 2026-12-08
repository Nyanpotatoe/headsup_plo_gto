import clsx from 'clsx';
import type { Action } from '@/solutions';
import { actionColor } from './action-colors';
import { ActionChip } from './ActionChip';

export interface ActionLegendProps {
  actions: readonly Action[];
  /** Summary frequencies aligned to `actions`. */
  freqs?: readonly number[];
  onSelect?: (action: Action) => void;
  size?: 'sm' | 'md';
  className?: string;
}

export function ActionLegend({
  actions,
  freqs,
  onSelect,
  size = 'sm',
  className,
}: ActionLegendProps) {
  return (
    <div role="group" aria-label="Actions" className={clsx('flex flex-wrap gap-1', className)}>
      {actions.map((action, i) => (
        <ActionChip
          key={action.id}
          label={action.label}
          color={actionColor(action, actions)}
          freq={freqs?.[i]}
          size={size}
          onClick={onSelect && (() => onSelect(action))}
        />
      ))}
    </div>
  );
}
