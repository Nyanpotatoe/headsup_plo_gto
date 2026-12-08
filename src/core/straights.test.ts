import { describe, expect, it } from 'vitest';
import { parseCards } from './cards';
import { toCodes } from './codes';
import {
  STRAIGHT_WINDOWS,
  bitCount,
  hasBackdoorStraight,
  omahaStraightHigh,
  straightHigh,
} from './straights';

const ranks = (cards: string) =>
  Array.from(toCodes(parseCards(cards))).reduce((mask, code) => mask | (1 << (code >> 2)), 0);

describe('straights', () => {
  it('lists ten windows of five ranks, highest first', () => {
    expect(STRAIGHT_WINDOWS.map((w) => w.high)).toEqual([14, 13, 12, 11, 10, 9, 8, 7, 6, 5]);
    expect(STRAIGHT_WINDOWS.every((w) => bitCount(w.mask) === 5)).toBe(true);
  });

  it('finds the best straight in a mask', () => {
    expect(straightHigh(ranks('AsKsQsJsTs'))).toBe(14);
    expect(straightHigh(ranks('As2s3s4s5s6s'))).toBe(6);
    expect(straightHigh(ranks('As2s3s4s5s'))).toBe(5);
    expect(straightHigh(ranks('QsKsAs2s3s'))).toBe(0);
  });

  it('uses exactly two hole ranks and three board ranks', () => {
    expect(omahaStraightHigh(ranks('JsTs'), ranks('9s8s7s'))).toBe(11);
    expect(omahaStraightHigh(ranks('Ts'), ranks('9s8s7s6s'))).toBe(0);
    expect(omahaStraightHigh(ranks('AsKs'), ranks('9s8s7s6s5s'))).toBe(0);
    expect(omahaStraightHigh(ranks('JsTsKsAs'), ranks('Qs2s3s'))).toBe(0);
  });

  it('spots runner-runner straights', () => {
    expect(hasBackdoorStraight(ranks('JsTs'), ranks('9s4s3s'))).toBe(true);
    expect(hasBackdoorStraight(ranks('Js2s'), ranks('9s4s4h'))).toBe(false);
    expect(hasBackdoorStraight(ranks('JsTs'), ranks('Js2s3s'))).toBe(false);
  });
});
