import { useVirtualizer } from '@tanstack/react-virtual';
import clsx from 'clsx';
import { useEffect, useRef, type ComponentProps, type ReactNode } from 'react';

export interface VirtualListProps<T> extends Omit<ComponentProps<'div'>, 'children'> {
  items: readonly T[];
  /** Fixed height of every row, in pixels. */
  rowHeight: number;
  renderRow: (item: T, index: number) => ReactNode;
  getKey?: (item: T, index: number) => string | number;
  /** Stays pinned to the top while rows scroll beneath it. */
  header?: ReactNode;
  /** Keeps this row visible, e.g. the keyboard selection. */
  scrollToIndex?: number;
  overscan?: number;
}

/** Fills its parent's height and scrolls internally. */
export function VirtualList<T>({
  items,
  rowHeight,
  renderRow,
  getKey,
  header,
  scrollToIndex,
  overscan = 8,
  className,
  ...rest
}: VirtualListProps<T>) {
  const scroller = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  // The React Compiler is not in use, so the virtualizer's mutable instance is safe here.
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => rowHeight,
    overscan,
  });

  useEffect(() => {
    const element = scroller.current;
    if (!element || scrollToIndex === undefined || scrollToIndex < 0) return;
    // Computed by hand: the virtualizer's own scrollToIndex does not know about the header.
    const headerHeight = headerRef.current?.offsetHeight ?? 0;
    const top = scrollToIndex * rowHeight;
    const bottom = top + rowHeight + headerHeight - element.clientHeight;
    if (element.scrollTop > top) element.scrollTop = top;
    else if (element.scrollTop < bottom) element.scrollTop = bottom;
  }, [scrollToIndex, rowHeight]);

  return (
    <div {...rest} ref={scroller} className={clsx('h-full min-h-0 overflow-auto', className)}>
      {header && (
        <div ref={headerRef} className="sticky top-0 z-10 bg-surface">
          {header}
        </div>
      )}
      <div className="relative w-full" style={{ height: virtualizer.getTotalSize() }}>
        {virtualizer.getVirtualItems().map((row) => {
          const item = items[row.index] as T;
          return (
            <div
              key={getKey ? getKey(item, row.index) : row.index}
              className="absolute top-0 left-0 w-full"
              style={{ height: rowHeight, transform: `translateY(${row.start}px)` }}
            >
              {renderRow(item, row.index)}
            </div>
          );
        })}
      </div>
    </div>
  );
}
