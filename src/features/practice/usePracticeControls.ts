/* What drives the state machine from outside: the keyboard and the pacing timers. */
import { useEffect } from 'react';
import type { SolutionProvider } from '@/solutions';
import { actionForKey } from './hotkeys';
import { usePracticeStore } from './usePracticeStore';

export const VILLAIN_DELAY_MS = 600;

const CONTROLS = 'button, a[href], input, select, textarea';

function handleKey(event: KeyboardEvent, provider: SolutionProvider): void {
  if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
  const target = event.target instanceof Element ? event.target : null;
  if (target?.closest('input, select, textarea')) return;
  const { phase, hand, act, advance, nextHand } = usePracticeStore.getState();

  if (event.key === ' ' || event.key === 'Enter') {
    // A focused control handles these itself; acting here too would do two things at once.
    if (target?.closest(CONTROLS)) return;
    if (phase === 'handOver') void nextHand(provider);
    else if (phase === 'feedback') void advance(provider);
    else return;
    event.preventDefault();
    return;
  }
  if (phase !== 'heroTurn' || !hand) return;
  const action = actionForKey(event.key, hand.node.actions);
  if (!action) return;
  event.preventDefault();
  void act(provider, action.id);
}

export function useHotkeys(provider: SolutionProvider): void {
  useEffect(() => {
    const listener = (event: KeyboardEvent) => handleKey(event, provider);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, [provider]);
}

/** Moves play along after the villain's pause, and after the feedback unless that is manual. */
export function useAutoAdvance(provider: SolutionProvider): void {
  const phase = usePracticeStore((s) => s.phase);
  const busy = usePracticeStore((s) => s.busy);
  const error = usePracticeStore((s) => s.error);
  const hand = usePracticeStore((s) => s.hand);
  const feedbackMs = usePracticeStore((s) => s.config.autoAdvanceMs);

  useEffect(() => {
    if (busy || error !== null) return;
    const delay =
      phase === 'villainTurn' ? VILLAIN_DELAY_MS : phase === 'feedback' ? feedbackMs : 0;
    if (delay <= 0) return;
    const timer = setTimeout(() => {
      // A key press may have moved play on just before this fired; never advance a second time.
      const now = usePracticeStore.getState();
      if (now.phase === phase && now.hand === hand) void now.advance(provider);
    }, delay);
    return () => clearTimeout(timer);
  }, [phase, busy, error, hand, feedbackMs, provider]);
}
