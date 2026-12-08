import { assert } from '@/lib';
import { cardCode } from './codes';
import { CATEGORY_SHIFT, valueFromMasks } from './handValue';
import { bestOmahaValue, createOmahaBoard, loadBoard } from './omahaBoard';
import type { Board, Card, Hand } from './types';

export type HandValueClass =
  | 'straight-flush'
  | 'quads'
  | 'full-house'
  | 'flush'
  | 'straight'
  | 'trips'
  | 'two-pair'
  | 'pair'
  | 'high-card';

/** Indexed by category number, weakest first. */
const CLASSES: readonly HandValueClass[] = [
  'high-card',
  'pair',
  'two-pair',
  'trips',
  'straight',
  'flush',
  'full-house',
  'quads',
  'straight-flush',
];

/** Higher is better. */
export function evaluate5(cards: readonly Card[]): number {
  assert(cards.length === 5, `evaluate5 needs 5 cards, got ${cards.length}`);
  let m1 = 0;
  let m2 = 0;
  let m3 = 0;
  let m4 = 0;
  let suited = true;
  const suit = cardCode(cards[0] as Card) & 3;
  for (const card of cards) {
    const code = cardCode(card);
    const bit = 1 << (code >> 2);
    m4 |= m3 & bit;
    m3 |= m2 & bit;
    m2 |= m1 & bit;
    m1 |= bit;
    suited &&= (code & 3) === suit;
  }
  return valueFromMasks(m1, m2, m3, m4, suited);
}

/* Reused between calls so the hot path never allocates. */
const scratchBoard = createOmahaBoard();
const scratchHandCodes = new Uint8Array(4);
const scratchBoardCodes = new Uint8Array(5);

/**
 * evaluateOmaha on numeric cards (see toCodes). For hot loops: it assumes 4 distinct hole cards and
 * 5 board cards and does not validate them.
 */
export function evaluateOmahaCodes(
  handCodes: Uint8Array | readonly number[],
  boardCodes: Uint8Array | readonly number[],
): number {
  loadBoard(scratchBoard, boardCodes);
  return bestOmahaValue(scratchBoard, handCodes);
}

/** Best 2-from-hand + 3-from-board; board length 5. */
export function evaluateOmaha(hand: Hand, board: Board): number {
  assert(board.length === 5, `evaluateOmaha needs a 5-card board, got ${board.length}`);
  for (let i = 0; i < 4; i++) scratchHandCodes[i] = cardCode(hand[i] as Card);
  for (let i = 0; i < 5; i++) scratchBoardCodes[i] = cardCode(board[i] as Card);
  return evaluateOmahaCodes(scratchHandCodes, scratchBoardCodes);
}

export function handValueClass(value: number): HandValueClass {
  const name = CLASSES[value >> CATEGORY_SHIFT];
  assert(name !== undefined, `not a hand value: ${value}`);
  return name;
}
