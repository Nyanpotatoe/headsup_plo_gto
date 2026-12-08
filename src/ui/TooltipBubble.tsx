import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

const GAP = 6;

export interface TooltipBubbleProps {
  anchor: HTMLElement;
  id?: string;
  children: ReactNode;
}

/** Portal bubble above the anchor (below when there is no room), kept inside the viewport. */
export function TooltipBubble({ anchor, id, children }: TooltipBubbleProps) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const bubble = ref.current;
    if (!bubble) return;
    const target = anchor.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = bubble;
    const centered = target.left + target.width / 2 - width / 2;
    const maxLeft = document.documentElement.clientWidth - width - GAP;
    const above = target.top - height - GAP;
    bubble.style.left = `${Math.max(GAP, Math.min(centered, maxLeft))}px`;
    bubble.style.top = `${above >= GAP ? above : target.bottom + GAP}px`;
  });

  return createPortal(
    <div
      ref={ref}
      id={id}
      role="tooltip"
      className="pointer-events-none fixed top-0 left-0 z-50 max-w-xs rounded-md border border-border bg-surface-2 px-2 py-1 text-xs text-text"
    >
      {children}
    </div>,
    document.body,
  );
}
