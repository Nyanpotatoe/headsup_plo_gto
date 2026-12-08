import { describe, expect, it } from 'vitest';
import { gridIndex, rovingIndex } from './keyNav';

describe('rovingIndex', () => {
  it('wraps and jumps', () => {
    expect(rovingIndex('ArrowRight', 2, 3)).toBe(0);
    expect(rovingIndex('ArrowLeft', 0, 3)).toBe(2);
    expect(rovingIndex('End', 0, 3)).toBe(2);
    expect(rovingIndex('Home', 2, 3)).toBe(0);
    expect(rovingIndex('a', 0, 3)).toBeNull();
  });
});

describe('gridIndex', () => {
  it('stops at the edges', () => {
    expect(gridIndex('ArrowLeft', 13, 13, 169)).toBe(13);
    expect(gridIndex('ArrowRight', 12, 13, 169)).toBe(12);
    expect(gridIndex('ArrowUp', 5, 13, 169)).toBe(5);
    expect(gridIndex('ArrowDown', 160, 13, 169)).toBe(160);
  });

  it('moves by row and column', () => {
    expect(gridIndex('ArrowDown', 0, 13, 169)).toBe(13);
    expect(gridIndex('End', 14, 13, 169)).toBe(25);
    expect(gridIndex('Home', 14, 13, 169)).toBe(13);
    expect(gridIndex('x', 0, 13, 169)).toBeNull();
  });
});
