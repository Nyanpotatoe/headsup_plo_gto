import { useState } from 'react';
import { useEngineClient } from '@/engine/context';
import { isCustomised, useOpponentStore } from '@/engine/profileStore';
import { ARCHETYPES, ARCHETYPE_LABELS } from '@/engine/types';
import type { Archetype, Seat } from '@/engine/types';
import { Button, SegmentedControl, Select } from '@/ui';
import { OpponentEditor } from './OpponentEditor';

const SEATS = [
  { id: 'SB', label: 'SB' },
  { id: 'BB', label: 'BB' },
] as const;

const NEEDS_DESKTOP = 'Opponent profiles need the desktop app.';

/** Archetype dropdown, a badge when sliders differ from the preset, and the editor. */
export function OpponentSelector() {
  const { available } = useEngineClient();
  const profile = useOpponentStore((s) => s.profile);
  const reset = useOpponentStore((s) => s.resetToPreset);
  const [editing, setEditing] = useState(false);
  return (
    <div className="flex items-center gap-2" title={available ? undefined : NEEDS_DESKTOP}>
      <Select
        aria-label="Opponent archetype"
        disabled={!available}
        value={profile.archetype}
        onChange={(e) => reset(e.target.value as Archetype)}
      >
        {ARCHETYPES.map((a) => (
          <option key={a} value={a}>
            {ARCHETYPE_LABELS[a]}
          </option>
        ))}
      </Select>
      {isCustomised(profile) && (
        <span className="rounded-sm border border-accent px-1.5 text-xs text-accent">
          Customised
        </span>
      )}
      <Button size="sm" disabled={!available} onClick={() => setEditing(true)}>
        Edit opponent
      </Button>
      {!available && <span className="text-xs text-text-muted">Desktop app only</span>}
      {editing && <OpponentEditor onClose={() => setEditing(false)} />}
    </div>
  );
}

/** Study only: which seat plays the best response. */
export function ExploitSeatToggle() {
  const { available } = useEngineClient();
  const seat = useOpponentStore((s) => s.heroSeat);
  const setSeat = useOpponentStore((s) => s.setHeroSeat);
  return (
    <div
      className="flex items-center gap-2 text-xs text-text-muted"
      title={available ? undefined : NEEDS_DESKTOP}
    >
      Exploiting seat
      <SegmentedControl
        aria-label="Exploiting seat"
        options={SEATS}
        value={seat}
        onChange={(s: Seat) => available && setSeat(s)}
      />
    </div>
  );
}
