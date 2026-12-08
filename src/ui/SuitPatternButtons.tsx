import { useMemo } from 'react';
import type { MatrixSelection } from '@/core';
import { Button } from './Button';
import { applyPreset, selectionPossible } from './suitSelection';

const PRESETS = [
  { id: 'any', label: 'Any', title: 'Any suits' },
  { id: 'double-suited', label: 'DS', title: 'Double-suited' },
  { id: 'single-suited', label: 'SS', title: 'Single-suited' },
  { id: 'three-suited', label: '3-suit', title: '3-suited' },
  { id: 'rainbow', label: 'Rainbow', title: 'Rainbow' },
  { id: 'monotone', label: 'Mono', title: 'Monotone' },
] as const;

export interface SuitPatternButtonsProps {
  value: MatrixSelection;
  onChange: (selection: MatrixSelection) => void;
}

export function SuitPatternButtons({ value, onChange }: SuitPatternButtonsProps) {
  const { cell, low, merged } = value;
  // A pattern replaces per-position suits, so only cell, low and merge can rule one out.
  const available = useMemo(
    () =>
      new Set(
        PRESETS.filter(
          ({ id }) =>
            id === 'any' || selectionPossible(applyPreset({ cell, low, merged, suits: [] }, id)),
        ).map(({ id }) => id),
      ),
    [cell, low, merged],
  );
  const noSuits = value.suits.every((suit) => suit === null);
  const active = value.pattern ?? (noSuits ? 'any' : null);

  return (
    <div role="group" aria-label="Suit patterns" className="flex gap-1">
      {PRESETS.map((preset) => (
        <Button
          key={preset.id}
          size="sm"
          variant={active === preset.id ? 'primary' : 'secondary'}
          aria-pressed={active === preset.id}
          title={preset.title}
          aria-label={preset.title}
          disabled={!available.has(preset.id)}
          onClick={() => onChange(applyPreset(value, preset.id))}
        >
          {preset.label}
        </Button>
      ))}
    </div>
  );
}
