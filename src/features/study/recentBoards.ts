/* The last few boards dealt in Study, for quick reuse. Entries are card strings ('Ks7d2c', 'Ah'). */
import { isCard } from '@/core';
import type { Card } from '@/core';

const KEY = 'hupl:study:boards:v1';
const KEPT = 5;

const cardsOf = (entry: string): string[] => entry.match(/../g) ?? [];

export function loadRecentBoards(): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    if (!Array.isArray(stored)) return [];
    return stored.filter(
      (e): e is string => typeof e === 'string' && e.length % 2 === 0 && cardsOf(e).every(isCard),
    );
  } catch {
    // Unreadable or blocked storage only loses a convenience.
    return [];
  }
}

export function rememberBoard(cards: readonly Card[]): void {
  const entry = cards.join('');
  const next = [entry, ...loadRecentBoards().filter((e) => e !== entry)].slice(0, KEPT);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // As above.
  }
}

/** Recent entries that can be dealt now: the right number of cards, none already on the board. */
export function usableBoards(count: number, dead: readonly Card[]): Card[][] {
  return loadRecentBoards()
    .map((entry) => cardsOf(entry) as Card[])
    .filter((cards) => cards.length === count && cards.every((c) => !dead.includes(c)));
}
