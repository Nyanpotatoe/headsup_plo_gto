/*
 * Practice and Study must tell the same story: for random practice decisions, the "Open in Study"
 * link leads to the same frequencies and EVs. Runs the real provider (engine in process).
 */
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CONFIG, DRILLS, studyLink, usePracticeStore } from '@/features/practice';
import { useStudyStore } from '@/features/study';
import { createRng, fmtBb, fmtPct } from '@/lib';
import { SolutionProviderRoot, createDefaultProvider } from '@/solutions';
import { AppRoutes } from './App';

const provider = createDefaultProvider();
const practice = () => usePracticeStore.getState();
const initialStudy = useStudyStore.getState();

beforeAll(() => {
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockReturnValue(400);
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(400);
});
afterAll(() => vi.restoreAllMocks());
beforeEach(() => localStorage.clear());

/** Plays random actions across all drills until `count` decisions have been made. */
async function randomDecisions(count: number) {
  const rng = createRng('cross-check');
  const found = [];
  for (let i = 0; found.length < count; i++) {
    const drill = DRILLS[i % DRILLS.length]?.id ?? 'full';
    practice().quit();
    practice().setConfig({ ...DEFAULT_CONFIG, drill, seed: 100 + i });
    await practice().startSession(provider);
    for (let step = 0; step < 40 && practice().phase !== 'handOver'; step++) {
      expect(practice().error).toBeNull();
      const { phase, hand } = practice();
      if (phase !== 'heroTurn' || !hand) {
        await practice().advance(provider);
        continue;
      }
      // Folding would end most hands at once.
      const open = hand.node.actions.filter((a) => a.kind !== 'fold');
      await practice().act(provider, rng.pick(open).id);
      const decision = practice().hand?.decisions.at(-1);
      if (decision) found.push({ decision, hero: hand.hero });
      // At most two per hand, so that the sample spreads over drills and streets.
      if ((practice().hand?.decisions.length ?? 0) >= 2) break;
    }
  }
  return found.slice(0, count);
}

describe('Study and Practice', () => {
  it('show the same frequencies and EVs for 10 random decisions', async () => {
    const decisions = await randomDecisions(10);
    expect(new Set(decisions.map((d) => d.decision.node.street)).size).toBeGreaterThan(1);

    for (const { decision, hero } of decisions) {
      useStudyStore.setState(initialStudy, true);
      const view = render(
        <SolutionProviderRoot provider={provider}>
          <MemoryRouter initialEntries={[studyLink(decision.node, hero)]}>
            <AppRoutes />
          </MemoryRouter>
        </SolutionProviderRoot>,
      );
      const detail = await screen.findByRole('region', { name: 'Selected hand' });
      const table = await within(detail).findByRole('table', {}, { timeout: 20_000 });
      const rows = within(table).getAllByRole('row').slice(1);
      const shown = rows.map((row) =>
        within(row)
          .getAllByRole('cell')
          .slice(0, 3)
          .map((cell) => cell.textContent),
      );
      expect(shown).toEqual(
        decision.node.actions.map((action, i) => [
          action.label,
          fmtPct(decision.freqs[i] ?? 0),
          fmtBb(decision.evs[i] ?? 0),
        ]),
      );
      view.unmount();
    }
  }, 120_000);
});
