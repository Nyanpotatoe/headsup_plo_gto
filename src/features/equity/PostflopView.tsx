import { fmtPct } from '@/lib';
import { HAND_CATEGORIES, type RunoutFeatures } from '@/engine/types';
import { Figure, Section, fmtPts } from './Figure';

const CATEGORY_LABELS: Readonly<Record<(typeof HAND_CATEGORIES)[number], string>> = {
  'high-card': 'High card',
  pair: 'Pair',
  'two-pair': 'Two pair',
  trips: 'Three of a kind',
  straight: 'Straight',
  flush: 'Flush',
  'full-house': 'Full house',
  quads: 'Four of a kind',
  'straight-flush': 'Straight flush',
};

/** p10 to p90 as a bar on a 0..100% axis, with the median marked. */
function DistributionStrip({ deciles }: { deciles: readonly number[] }) {
  const low = deciles[0] ?? 0;
  const high = deciles[deciles.length - 1] ?? 0;
  const median = deciles[4] ?? 0;
  const at = (v: number) => `${(Math.min(1, Math.max(0, v)) * 100).toFixed(2)}%`;
  return (
    <div
      role="img"
      aria-label={`Equity by the river: 10th percentile ${fmtPct(low)}, median ${fmtPct(median)}, 90th percentile ${fmtPct(high)}`}
      className="relative h-3 rounded-sm bg-surface-2"
    >
      <div
        className="absolute inset-y-0 rounded-sm bg-accent/60"
        style={{ left: at(low), width: `calc(${at(high)} - ${at(low)})` }}
      />
      <div className="absolute inset-y-0 w-0.5 bg-text" style={{ left: at(median) }} />
    </div>
  );
}

export function PostflopView({ features: f }: { features: RunoutFeatures }) {
  const rows = HAND_CATEGORIES.flatMap((id, i) => {
    const chance = f.pCat[i] ?? 0;
    return chance > 0
      ? [{ id, chance, eq: f.eqGivenCat[i] ?? null, nuts: f.pNutsByCat[i] ?? 0 }]
      : [];
  });
  return (
    <div className="flex flex-col gap-3">
      <Section title="Equity">
        <div className="grid grid-cols-2 gap-3">
          <Figure
            label="Equity now"
            value={fmtPct(f.eqNow)}
            caption="Your share of the pot against the range, as the cards stand."
          />
          <Figure
            label="Nut chance"
            value={fmtPct(f.pNuts)}
            caption="How often you hold the best possible hand by the river."
          />
          <Figure
            label="Blocker effect"
            value={fmtPts(f.blockerDeltaEq)}
            tone={f.blockerDeltaEq > 0 ? 'positive' : f.blockerDeltaEq < 0 ? 'negative' : undefined}
            caption="How much your own cards change your equity by removing hands the opponent could hold."
          />
          {f.curStrengthPct !== null && (
            <Figure
              label="Strength now"
              value={fmtPct(f.curStrengthPct)}
              caption="Share of all possible hands that you beat right now."
            />
          )}
          {f.nOutsNut !== null && (
            <Figure
              label="Nut outs"
              value={f.nOutsNut}
              caption="River cards that give you the best possible hand."
            />
          )}
          {f.nOutsStrong !== null && (
            <Figure
              label="Strong outs"
              value={f.nOutsStrong}
              caption="River cards that make a hand strong enough to usually be ahead."
            />
          )}
        </div>
      </Section>
      <Section title="Equity by the river">
        <DistributionStrip deciles={f.eqDeciles} />
        <p className="text-xs text-text-muted tabular-nums">
          {`10th ${fmtPct(f.eqDeciles[0] ?? 0)} / median ${fmtPct(f.eqDeciles[4] ?? 0)} / 90th ${fmtPct(f.eqDeciles[8] ?? 0)}. Variance ${f.eqVariance.toFixed(3)}: the higher it is, the more the river swings your equity. Over ${f.runouts.toLocaleString('en-US')} runouts.`}
        </p>
      </Section>
      <Section title="Made hands by the river">
        <table className="w-full text-xs tabular-nums">
          <thead className="text-left text-text-muted">
            <tr>
              <th className="py-1 font-normal">Hand</th>
              <th className="py-1 text-right font-normal">Chance</th>
              <th className="py-1 text-right font-normal">Equity then</th>
              <th className="py-1 text-right font-normal">Nuts</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-border">
                <td className="py-1">{CATEGORY_LABELS[r.id]}</td>
                <td className="py-1 text-right">{fmtPct(r.chance)}</td>
                <td className="py-1 text-right">{r.eq === null ? '-' : fmtPct(r.eq)}</td>
                <td className="py-1 text-right">{fmtPct(r.nuts)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-xs text-text-muted">
          Chance is how often you end with that hand; Equity then is your equity when you do; Nuts
          is how often it is the best possible hand.
        </p>
      </Section>
    </div>
  );
}
