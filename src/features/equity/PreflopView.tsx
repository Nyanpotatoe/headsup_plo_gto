import { fmtPct } from '@/lib';
import { NUT_CATEGORIES, TIER_FRACTIONS, type PreflopStats } from '@/engine/types';
import { Figure, Section } from './Figure';

const NUT_LABELS: Readonly<Record<(typeof NUT_CATEGORIES)[number], string>> = {
  straight: 'Nut straight',
  flush: 'Nut flush',
  'full-house-or-better': 'Full house or better',
  'trips-or-lower': 'Trips or lower',
};

export function PreflopView({ eqNow, stats }: { eqNow: number; stats: PreflopStats | undefined }) {
  return (
    <div className="flex flex-col gap-3">
      <Section title="Equity">
        <Figure
          label="Equity vs range"
          value={fmtPct(eqNow)}
          caption="Your share of the pot against this range, averaged over all boards."
        />
      </Section>
      {stats && (
        <>
          <Section title="Against fixed ranges">
            <Figure
              label="Vs random hand"
              value={fmtPct(stats.eqRandom)}
              caption="Equity against a uniformly random four-card hand."
            />
            <ul className="grid grid-cols-3 gap-2 text-xs tabular-nums">
              {TIER_FRACTIONS.map((fraction, i) => (
                <li key={fraction}>
                  <span className="block text-text-muted">{`Top ${fraction * 100}%`}</span>
                  <span className="text-sm font-medium">{fmtPct(stats.tiers[i] ?? 0)}</span>
                </li>
              ))}
            </ul>
            <p className="text-xs text-text-muted">
              Equity against the strongest 5, 10, 20, 35, 50 and 75% of hands.
            </p>
          </Section>
          <Section title="Nut chance">
            <Figure
              label="Nuts by the river"
              value={fmtPct(stats.pNuts)}
              caption="How often this hand ends as the best possible hand, split by the kind of nuts below."
            />
            <ul className="grid grid-cols-2 gap-2 text-xs tabular-nums">
              {NUT_CATEGORIES.map((id, i) => (
                <li key={id} className="flex justify-between gap-2">
                  <span className="text-text-muted">{NUT_LABELS[id]}</span>
                  <span>{fmtPct(stats.pNutsByCat[i] ?? 0)}</span>
                </li>
              ))}
            </ul>
          </Section>
        </>
      )}
    </div>
  );
}
