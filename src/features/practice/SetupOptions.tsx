import type { ReactNode } from 'react';
import { OpponentSelector } from '@/features/opponent';
import { SegmentedControl, TextInput, Toggle } from '@/ui';
import { effectivePlayTo, getDrill, seatChoice } from './drills';
import type { DrillConfig } from './drills';
import { usePracticeStore } from './usePracticeStore';

const SEATS = [
  { id: 'random', label: 'Random' },
  { id: 'SB', label: 'SB' },
  { id: 'BB', label: 'BB' },
] as const;

const PLAY_TO = [
  { id: 'hand', label: 'End of hand' },
  { id: 'street', label: 'End of street' },
] as const;

const DELAYS = [
  { id: '0', label: 'Manual' },
  { id: '500', label: '0.5s' },
  { id: '1000', label: '1s' },
  { id: '2000', label: '2s' },
] as const;

const SPEEDS = [
  { id: 'normal', label: 'Normal' },
  { id: 'fast', label: 'Fast' },
  { id: 'off', label: 'Off' },
] as const;

const Hint = ({ children }: { children: ReactNode }) => (
  <span className="text-xs text-text-muted">{children}</span>
);

function Option({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-8 items-center gap-3">
      <span className="w-28 shrink-0 text-xs text-text-muted">{label}</span>
      {children}
    </div>
  );
}

/** What the seat choice does to a drill that is named for one seat. */
function seatHint(config: DrillConfig): string {
  const drill = getDrill(config.drill);
  const choice = seatChoice(config);
  if (!drill.mirror) return choice === 'random' ? 'a new draw every hand' : '';
  const mirror = getDrill(drill.mirror).name;
  if (choice === 'random') return `mixes in "${mirror}", drawn every hand`;
  return choice === drill.seat ? '' : `plays "${mirror}"`;
}

function TableOptions() {
  const config = usePracticeStore((s) => s.config);
  const setConfig = usePracticeStore((s) => s.setConfig);
  return (
    <>
      <Option label="Hero seat">
        <SegmentedControl
          aria-label="Hero seat"
          options={SEATS}
          value={seatChoice(config)}
          onChange={(seat) => setConfig({ seats: { ...config.seats, [config.drill]: seat } })}
        />
        <Hint>{seatHint(config)}</Hint>
      </Option>
      <Option label="Play to">
        {config.drill === 'full' ? (
          <span className="text-xs">End of hand (full hand)</span>
        ) : (
          <SegmentedControl
            aria-label="Play to"
            options={PLAY_TO}
            value={effectivePlayTo(config)}
            onChange={(playTo) => setConfig({ playTo })}
          />
        )}
      </Option>
      <Option label="Auto-advance">
        <SegmentedControl
          aria-label="Auto-advance"
          options={DELAYS}
          value={String(config.autoAdvanceMs)}
          onChange={(ms) => setConfig({ autoAdvanceMs: Number(ms) })}
        />
        <Hint>pause on feedback before play resumes</Hint>
      </Option>
      <Option label="Animation">
        <SegmentedControl
          aria-label="Animation"
          options={SPEEDS}
          value={config.animation}
          onChange={(animation) => setConfig({ animation })}
        />
        <Hint>always off if your system asks for reduced motion</Hint>
      </Option>
    </>
  );
}

export function SetupOptions() {
  const config = usePracticeStore((s) => s.config);
  const setConfig = usePracticeStore((s) => s.setConfig);
  return (
    <div className="flex flex-col gap-1 border-t border-border pt-3">
      <TableOptions />
      <Option label="Opponent">
        <OpponentSelector />
      </Option>
      <Option label="Feedback">
        <Toggle
          label="Show strategy after each decision"
          checked={config.showStrategy}
          onChange={(showStrategy) => setConfig({ showStrategy })}
        />
      </Option>
      <Option label="Session seed">
        <TextInput
          aria-label="Session seed"
          inputMode="numeric"
          placeholder="Random"
          className="w-28"
          value={config.seed ?? ''}
          onChange={(e) => {
            const digits = e.target.value.replace(/\D/g, '').slice(0, 9);
            setConfig({ seed: digits ? Number(digits) : null });
          }}
        />
        <Hint>same seed, same deals</Hint>
      </Option>
    </div>
  );
}
