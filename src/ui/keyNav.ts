/** Next index for left/right/home/end in a one-dimensional roving group, or null for other keys. */
export function rovingIndex(key: string, index: number, count: number): number | null {
  if (key === 'ArrowRight' || key === 'ArrowDown') return (index + 1) % count;
  if (key === 'ArrowLeft' || key === 'ArrowUp') return (index - 1 + count) % count;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return null;
}

/** Arrow movement in a row-major grid. Stops at the edges; null for other keys. */
export function gridIndex(key: string, index: number, columns: number, count: number) {
  const column = index % columns;
  if (key === 'ArrowLeft') return column > 0 ? index - 1 : index;
  if (key === 'ArrowRight') return column < columns - 1 && index + 1 < count ? index + 1 : index;
  if (key === 'ArrowUp') return index >= columns ? index - columns : index;
  if (key === 'ArrowDown') return index + columns < count ? index + columns : index;
  if (key === 'Home') return index - column;
  if (key === 'End') return Math.min(index - column + columns - 1, count - 1);
  return null;
}
