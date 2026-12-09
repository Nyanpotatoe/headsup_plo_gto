import { useEffect, useRef } from 'react';
import { fmtPct } from '@/lib';
import { useOpponentStore } from '@/engine/profileStore';
import { ARCHETYPE_LABELS, PROFILE_PARAMS } from '@/engine/types';
import type { ParamGroup, ProfileParamDef } from '@/engine/types';
import { Button } from '@/ui';

const GROUPS: readonly { id: ParamGroup; title: string }[] = [
  { id: 'preflop', title: 'Preflop' },
  { id: 'flop', title: 'Flop' },
  { id: 'turn', title: 'Turn' },
  { id: 'river', title: 'River' },
  { id: 'general', title: 'General' },
];

export const formatParam = (def: ProfileParamDef, v: number): string =>
  def.unit === 'share' ? fmtPct(v) : def.unit === 'pots' ? `${v.toFixed(2)} pots` : v.toFixed(2);

function Slider({ def }: { def: ProfileParamDef }) {
  const value = useOpponentStore((s) => s.profile.params[def.id]);
  const setParam = useOpponentStore((s) => s.setParam);
  return (
    <label
      className="grid grid-cols-[11rem_1fr_4.5rem] items-center gap-3 text-xs"
      title={def.help}
    >
      <span>{def.label}</span>
      <input
        type="range"
        aria-describedby={`help-${def.id}`}
        min={def.min}
        max={def.max}
        step={def.step}
        value={value}
        onChange={(e) => setParam(def.id, Number(e.target.value))}
        className="accent-accent"
      />
      <output className="text-right tabular-nums">{formatParam(def, value)}</output>
      <span id={`help-${def.id}`} className="col-span-3 -mt-1 text-text-muted">
        {def.help}
      </span>
    </label>
  );
}

/** Modal editor; the native dialog traps focus and closes on Esc. */
export function OpponentEditor({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const archetype = useOpponentStore((s) => s.profile.archetype);
  const reset = useOpponentStore((s) => s.resetToPreset);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) {
      if (typeof d.showModal === 'function') d.showModal();
      else d.setAttribute('open', '');
    }
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby="opponent-editor-title"
      onClose={onClose}
      className="m-auto flex max-h-[85vh] w-[640px] flex-col rounded-md border border-border bg-surface p-0 text-text backdrop:bg-black/60"
    >
      <header className="flex items-center justify-between gap-3 border-b border-border px-3 py-2">
        <h2 id="opponent-editor-title" className="text-base font-semibold">
          Opponent: {ARCHETYPE_LABELS[archetype]}
        </h2>
        <div className="flex gap-2">
          <Button size="sm" onClick={() => reset()}>
            Reset to preset
          </Button>
          <Button size="sm" variant="primary" onClick={onClose}>
            Close
          </Button>
        </div>
      </header>
      <p className="border-b border-border px-3 py-2 text-xs text-warning">
        These defaults are assumptions about how this kind of player behaves, not measured data.
      </p>
      <div className="flex flex-col gap-4 overflow-y-auto p-3">
        {GROUPS.map((g) => (
          <fieldset key={g.id} className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-semibold">{g.title}</legend>
            {PROFILE_PARAMS.filter((d) => d.group === g.id).map((d) => (
              <Slider key={d.id} def={d} />
            ))}
          </fieldset>
        ))}
      </div>
    </dialog>
  );
}
