import clsx from 'clsx';
import { useId, type ReactNode } from 'react';
import { TooltipBubble } from './TooltipBubble';
import { useTooltipAnchor } from './useTooltipAnchor';

export interface TooltipProps {
  content: ReactNode;
  children: ReactNode;
  /** Classes for the wrapping span, e.g. `flex w-full`. */
  className?: string;
}

export function Tooltip({ content, children, className }: TooltipProps) {
  const id = useId();
  const { anchor, show, hide } = useTooltipAnchor();

  return (
    <span
      className={clsx(className ?? 'inline-flex')}
      aria-describedby={anchor ? id : undefined}
      onMouseEnter={(e) => show(e.currentTarget, null)}
      onMouseLeave={hide}
      onFocus={(e) => show(e.currentTarget, null)}
      onBlur={hide}
      onKeyDown={(e) => {
        if (e.key === 'Escape') hide();
      }}
    >
      {children}
      {anchor && (
        <TooltipBubble anchor={anchor.element} id={id}>
          {content}
        </TooltipBubble>
      )}
    </span>
  );
}
