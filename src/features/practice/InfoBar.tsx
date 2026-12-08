import { Button } from '@/ui';
import { drillFor, effectivePlayTo, getDrill, seatChoice } from './drills';
import { SessionStats } from './SessionStats';
import { usePracticeStore } from './usePracticeStore';

function DrillInfo() {
  const config = usePracticeStore((s) => s.config);
  const spot = usePracticeStore((s) => s.spot);
  const seed = usePracticeStore((s) => s.seed);
  const handNumber = usePracticeStore((s) => s.handNumber);
  const quit = usePracticeStore((s) => s.quit);
  const heroSeat = usePracticeStore((s) => s.hand?.heroSeat);
  // A mirrored seat plays a different drill, so the hand on the table names itself.
  const drill = heroSeat ? drillFor(config.drill, heroSeat) : getDrill(config.drill);
  const details = [
    spot?.name,
    `Hand #${handNumber}`,
    `Seed ${seed}`,
    seatChoice(config) === 'random' ? 'random seat' : null,
    effectivePlayTo(config) === 'street' ? 'to end of street' : 'to end of hand',
  ].filter(Boolean);
  return (
    <div className="flex min-w-0 items-center gap-3">
      <Button size="sm" onClick={quit}>
        Change drill
      </Button>
      <div className="flex min-w-0 flex-col">
        <span className="truncate font-medium">{drill.name}</span>
        <span className="truncate text-xs text-text-muted tabular-nums">{details.join(' · ')}</span>
      </div>
    </div>
  );
}

export function InfoBar() {
  const inSetup = usePracticeStore((s) => s.phase === 'setup');
  return (
    <div className="flex shrink-0 items-center justify-between gap-4 rounded-md border border-border bg-surface px-3 py-2">
      <div className="flex min-w-0 items-center gap-4">
        <h1 className="text-base font-semibold">Practice</h1>
        {!inSetup && <DrillInfo />}
      </div>
      <SessionStats />
    </div>
  );
}
