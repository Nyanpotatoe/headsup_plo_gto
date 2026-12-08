import { describe, expect, it } from 'vitest';
import { PERFECT_EV_LOSS, gradeDecision, gradeFor } from './grading';

/** Two actions; the hero takes the second, which trails by `loss` bb. */
const grade = (loss: number, pot: number) => gradeDecision([2, 2 - loss], 1, pot);

describe('gradeDecision', () => {
  it.each([
    [0, 'perfect'],
    [0.0049, 'perfect'],
    [PERFECT_EV_LOSS, 'good'],
    [0.0399, 'good'],
    [0.04, 'inaccuracy'],
    [0.1999, 'inaccuracy'],
    [0.2, 'mistake'],
    [0.5999, 'mistake'],
    [0.6, 'blunder'],
    [3, 'blunder'],
  ])('grades a loss of %s bb in a 4 bb pot as %s', (loss, expected) => {
    expect(grade(loss, 4).grade).toBe(expected);
  });

  it('reports the loss in bb and as a share of the pot', () => {
    expect(grade(0.5, 4)).toEqual({ evLoss: 0.5, evLossPct: 0.125, grade: 'mistake' });
  });

  it('marks down a losing action however often the solution takes it', () => {
    // The first action has the lower EV; there is no frequency input to rescue it.
    expect(gradeDecision([1, 2], 0, 4)).toEqual({ evLoss: 1, evLossPct: 0.25, grade: 'blunder' });
    expect(gradeFor(1, 0.25)).toBe('blunder');
  });

  it('calls a best-EV action perfect', () => {
    expect(gradeDecision([1, 1.5], 1, 4)).toMatchObject({ evLoss: 0, grade: 'perfect' });
  });

  it('refuses nonsense', () => {
    expect(() => gradeDecision([0], 3, 4)).toThrow('no strategy');
    expect(() => gradeDecision([0], 0, 0)).toThrow('pot');
  });
});
