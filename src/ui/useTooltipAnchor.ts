import { useCallback, useEffect, useRef, useState } from 'react';

export const TOOLTIP_DELAY_MS = 300;

export interface TooltipAnchor<K> {
  element: HTMLElement;
  key: K;
}

/** Delayed show / immediate hide for one tooltip shared by any number of anchor elements. */
export function useTooltipAnchor<K = null>() {
  const [anchor, setAnchor] = useState<TooltipAnchor<K> | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const target = useRef<HTMLElement | null>(null);

  const hide = useCallback(() => {
    window.clearTimeout(timer.current);
    target.current = null;
    setAnchor(null);
  }, []);

  const show = useCallback((element: HTMLElement, key: K) => {
    if (target.current === element) return;
    window.clearTimeout(timer.current);
    target.current = element;
    setAnchor(null);
    timer.current = window.setTimeout(() => setAnchor({ element, key }), TOOLTIP_DELAY_MS);
  }, []);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  return { anchor, show, hide };
}
