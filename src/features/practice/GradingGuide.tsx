import { GradeBadge, Kbd, Panel } from '@/ui';
import type { Grade } from '@/ui';

const RULES: readonly (readonly [Grade, string])[] = [
  ['perfect', 'No EV lost (under 0.005bb)'],
  ['good', 'Loses less than 1% of the pot'],
  ['inaccuracy', 'Loses less than 5% of the pot'],
  ['mistake', 'Loses less than 15% of the pot'],
  ['blunder', 'Loses 15% of the pot or more'],
];

const KEYS: readonly (readonly [string, string])[] = [
  ['1–9', 'Actions, left to right'],
  ['F', 'Fold'],
  ['C', 'Check or call'],
  ['R', 'Largest bet or raise'],
  ['Space', 'Continue, next hand (or Enter)'],
];

/** Fills the side column during setup. */
export function GradingGuide() {
  return (
    <Panel title="Grading and keys" className="min-h-0 flex-1">
      <ul aria-label="Grades" className="flex flex-col gap-2">
        {RULES.map(([grade, rule]) => (
          <li key={grade} className="flex items-center gap-3 text-xs text-text-muted">
            <span className="flex w-20">
              <GradeBadge grade={grade} />
            </span>
            {rule}
          </li>
        ))}
      </ul>
      <ul aria-label="Hotkeys" className="mt-3 flex flex-col gap-2 border-t border-border pt-3">
        {KEYS.map(([key, use]) => (
          <li key={key} className="flex items-center gap-3 text-xs text-text-muted">
            <span className="flex w-20">
              <Kbd>{key}</Kbd>
            </span>
            {use}
          </li>
        ))}
      </ul>
    </Panel>
  );
}
