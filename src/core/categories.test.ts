import { describe, expect, it } from 'vitest';
import { fullDeck, parseCards, parseHand } from './cards';
import { categorizePostflop, categorizePreflop } from './categories';
import type { DrawTag, MadeHandClass, PreflopTag } from './types';

const post = (hand: string, board: string) =>
  categorizePostflop(parseHand(hand), parseCards(board));

describe('categorizePreflop', () => {
  const CASES: readonly [string, PreflopTag[]][] = [
    ['AsAhKsKh', ['AAxx', 'KKxx', 'two-pair', 'double-suited', 'broadway', 'ace-suited']],
    ['AsKsQhJh', ['double-suited', 'rundown', 'broadway', 'ace-suited']],
    ['JhTc9h8c', ['double-suited', 'rundown']],
    ['JsTs9h7c', ['single-suited', 'rundown']],
    ['JsTh9d6c', ['rainbow']],
    ['As2h3d4c', ['rainbow', 'rundown']],
    ['AsKsQsJs', ['monotone', 'rundown', 'broadway', 'ace-suited']],
    ['QsQh7d2c', ['QQxx', 'pair', 'rainbow']],
    ['KsKhQd5c', ['KKxx', 'pair', 'rainbow', 'dangler']],
    ['9s8s7s2h', ['three-suited', 'dangler']],
    ['9s8s7h2s', ['three-suited']],
    ['Ah8s7d6c', ['rainbow', 'dangler']],
    ['AsKhQd5c', ['rainbow', 'dangler']],
    ['AsAhAdKc', ['AAxx', 'rainbow', 'broadway', 'trips']],
    ['AsAhAdAc', ['AAxx', 'rainbow', 'broadway', 'trips']],
    ['7s7h7d2s', ['single-suited', 'trips']],
    ['Qh7h6h3c', ['three-suited']],
    ['Qh7h6h5h', ['monotone']],
  ];

  it.each(CASES)('%s', (hand, tags) => {
    expect(categorizePreflop(parseHand(hand))).toEqual(tags);
  });
});

describe('categorizePostflop made hands', () => {
  const CASES: readonly [string, string, MadeHandClass, boolean][] = [
    ['9s8s2h2d', '7s6s5s', 'straight-flush', true],
    ['7s7h2d3c', '7d7cKs', 'quads', true],
    ['KsKh2d3c', 'Kd7c7h', 'full-house', false],
    ['2s2h9d8c', '7d7c7h', 'full-house', false],
    ['AsQs2d3c', 'Ks8s4s', 'flush', true],
    ['QsJs2d3c', 'Ks9s4s', 'flush', false],
    ['JsTh2d2c', '9c8d7h', 'straight', true],
    ['6s5h2d2c', '9c8d7h', 'straight', false],
    ['KsKh2d3c', 'Kd9c4s', 'set', true],
    ['9s9h2d3c', 'Kd9h4s'.replace('9h', '9c'), 'set', false],
    ['As9h2d3c', '9d9c4s', 'trips', false],
    ['Ks9h2d3c', 'Kd9c4s', 'two-pair', false],
    ['KsKh2d3c', '7d7c4s', 'two-pair', false],
    ['AsAh7d2c', 'Kd9c4s', 'overpair', false],
    ['AsKh7d2c', 'Kd9c4s', 'top-pair', false],
    ['As9h7d2c', 'Kd9c4s', 'middle-pair', false],
    ['As4h7d2c', 'Kd9c4s', 'bottom-pair', false],
    ['QsQh7d2c', 'Kd9c4s', 'underpair', false],
    ['QsQh4h2c', 'Kd9c4s', 'underpair', false],
    ['As4h7d6c', 'Kd9c4s2h', 'middle-pair', false],
    ['As2d7d6c', 'Kd9c4s2h', 'bottom-pair', false],
    ['AsQh7d2c', 'Kd9c4s', 'ace-high', false],
    ['QsJh7d2c', 'Kd9c4s', 'no-made-hand', false],
    ['AsQh3d2c', '9d9c5s', 'ace-high', false],
    ['QsJh3d2c', '9d9c5s', 'no-made-hand', false],
    ['AsKh2d3c', '7d7c7h', 'ace-high', false],
    ['QsJh2d3c', '7d7c7h', 'no-made-hand', false],
  ];

  it.each(CASES)('%s on %s is %s', (hand, board, made, isNuts) => {
    expect(post(hand, board)).toMatchObject({ made, isNuts });
  });

  it('counts card removal: the bare nut ace of a flush cannot be beaten', () => {
    expect(post('As2s7d7c', 'Ks9s4s').isNuts).toBe(true);
    expect(post('Qs2s7d7c', 'Ks9s4s').isNuts).toBe(false);
  });

  it('gives the same answer after the board has left the cache', () => {
    const first = post('JsTh2d2c', '9c8d7h');
    const deck = fullDeck().filter((card) => !['As', 'Ah', 'Ad', 'Ac'].includes(card));
    for (let i = 0; i + 2 < deck.length && i < 40; i++) {
      for (const turn of ['', deck[i + 3]!]) {
        post('AsAhAdAc', `${deck.slice(i, i + 3).join('')}${turn}`);
      }
    }
    expect(post('JsTh2d2c', '9c8d7h')).toEqual(first);
  });

  it('rejects bad boards and duplicate cards', () => {
    expect(() => post('AsKsQsJs', '2c3c')).toThrow(/3 to 5/);
    expect(() => post('AsKsQsJs', 'As3c4c')).toThrow(/duplicate card/);
  });
});

describe('categorizePostflop draws', () => {
  const CASES: readonly [string, string, string, DrawTag[]][] = [
    ['nut flush draw', 'As5s9h9d', 'Ks8s2d', ['nut-flush-draw', 'backdoor-straight-draw']],
    ['second-best flush draw', 'Qs5sJhJd', 'Ks8s2d', ['flush-draw', 'backdoor-straight-draw']],
    ['king is the nut card under a board ace', 'Ks9s4h4d', 'As7s2d', ['nut-flush-draw']],
    [
      'backdoor flush draw',
      'Ah9h4s4c',
      'Kh8s2d',
      ['backdoor-flush-draw', 'backdoor-straight-draw'],
    ],
    ['two flush draws on the turn', 'AsKsQhJh', '9s5s7h2h', ['nut-flush-draw', 'flush-draw']],
    ['20-out wrap', 'JsTh7d6c', '9c8d2h', ['wrap']],
    ['open-ender', 'JhTc2s2d', '9c8d3h', ['open-ender']],
    ['open-ender on the turn', 'JhTc2s2d', '9c8d3hKs', ['open-ender']],
    ['gutshot', 'JhTc2s2d', '9c7d3h', ['gutshot']],
    ['a lone hole card draws to nothing', 'Jh4c4s4d', 'Tc9d8h', []],
    ['made straight with a higher redraw', 'JsTh2d2c', '9c8d7h', ['gutshot']],
    ['top straight has no straight draw', 'AsKh2d2c', 'QcJdTh', []],
    ['a flush ignores straight draws', 'AhKhJsTc', 'Qh7h2h', []],
    ['backdoor straight draw', 'JhTc2s2d', '9c4d3h', ['backdoor-straight-draw']],
    ['no backdoors on the turn', 'Ah9h4s4c', 'Kh8s2dQc', []],
    ['no draws on the river', 'As5sJhTc', 'Ks8s9d2c3h', []],
  ];

  it.each(CASES)('%s', (_name, hand, board, draws) => {
    expect(post(hand, board).draws).toEqual(draws);
  });
});
