import { EngineContext } from '@/engine/context';
import { engineUnavailable } from '@/engine/types';
import { Panel } from '@/ui';
import { ApproxBadge, SolveProgress } from './approx';
import { ExploitSeatToggle, OpponentSelector } from './OpponentSelector';

/** Dev-only page at `/__ui/opponent`. */
export function OpponentGallery() {
  return (
    <div className="flex h-full flex-col gap-3 overflow-auto p-3">
      <h1 className="text-xl font-semibold">Opponent controls</h1>
      <Panel title="Browser (unavailable)" bodyClassName="flex flex-col gap-3">
        <OpponentSelector />
        <ExploitSeatToggle />
      </Panel>
      <EngineContext.Provider value={{ ...engineUnavailable, available: true }}>
        <Panel title="Desktop (available)" bodyClassName="flex flex-col gap-3">
          <OpponentSelector />
          <ExploitSeatToggle />
          <div className="flex items-center gap-2">
            <ApproxBadge quality={2} seRoot={0.12} />
            <ApproxBadge quality={1} seRoot={0.04} />
          </div>
          <SolveProgress progress={0.4} label="Solving turn" />
        </Panel>
      </EngineContext.Provider>
    </div>
  );
}
