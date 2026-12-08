import clsx from 'clsx';
import { fmtBb, fmtCombos, fmtPct } from '@/lib';
import type { Action, ActionPath, HandFilterSpec } from '@/solutions';
import { FrequencyBar, Spinner, actionSegments } from '@/ui';
import { computeBreakdown } from './categories';
import type { Breakdown, CategorySection } from './categories';
import type { HandTableData } from './handGroups';
import { useHandTable } from './useHandTable';
import { useSliced } from './useSliced';
import { useStudyStore } from './useStudyStore';

const cache = new WeakMap<HandTableData, Breakdown>();

function Section({
  section,
  totalCombos,
  actions,
}: {
  section: CategorySection;
  totalCombos: number;
  actions: readonly Action[];
}) {
  const selected: readonly string[] = useStudyStore((s) => s.categories[section.field]);
  const toggle = useStudyStore((s) => s.toggleCategory);
  // All preflop types stay listed; postflop lists only what the range can make on this board.
  const rows = section.rows.filter(
    (row) => section.field === 'preflopTags' || row.combos > 0 || selected.includes(row.key),
  );

  return (
    <section aria-label={section.title}>
      <h3 className="px-2 py-1 text-xs font-semibold text-text-muted">{section.title}</h3>
      {rows.map((row) => {
        const on = selected.includes(row.key);
        return (
          <button
            key={row.key}
            type="button"
            aria-pressed={on}
            title={`${fmtCombos(row.combos)} combos, EV ${fmtBb(row.ev)} bb`}
            onClick={() => toggle(section.field, row.key as never)}
            className={clsx(
              'grid h-7 w-full cursor-pointer grid-cols-[7.5rem_3rem_1fr] items-center gap-2',
              'border-l-2 px-2 text-left text-xs hover:bg-surface-2',
              on ? 'border-accent bg-surface-2' : 'border-transparent',
              row.combos <= 0 && 'text-text-muted',
            )}
          >
            <span className="truncate">{row.label}</span>
            <span className="text-right tabular-nums">
              {fmtPct(totalCombos > 0 ? row.combos / totalCombos : 0)}
            </span>
            <FrequencyBar
              segments={row.combos > 0 ? actionSegments(actions, row.freqs) : []}
              height={10}
              tooltip={row.combos > 0}
            />
          </button>
        );
      })}
    </section>
  );
}

export function CategoryBreakdown({
  data,
  loading,
}: {
  data: HandTableData | undefined;
  loading: boolean;
}) {
  const { result, busy } = useSliced(data, computeBreakdown, cache);
  // Actions come from the data the result was computed on, which may trail the current node.
  const actions = data?.strategy.node.actions ?? [];
  if (!result) {
    return (
      <div className="flex h-full items-center justify-center">
        <Spinner label="Categorizing hands" />
      </div>
    );
  }
  const stale = busy || loading;
  return (
    <div className={clsx('relative h-full overflow-auto py-1', stale && 'opacity-60')}>
      {stale && (
        <Spinner size="sm" label="Updating categories" className="absolute top-1 right-2" />
      )}
      {result.sections.map((section) => (
        <Section
          key={section.field}
          section={section}
          totalCombos={result.totalCombos}
          actions={actions}
        />
      ))}
    </div>
  );
}

/**
 * With category filters on, the table holds only the matching hands, but the breakdown has to keep
 * listing the alternatives: it loads the range filtered by matrix and search alone.
 */
export function UnfilteredCategoryBreakdown({
  spotId,
  path,
  spec,
}: {
  spotId: string;
  path: ActionPath;
  spec: HandFilterSpec | undefined;
}) {
  const { data, loading } = useHandTable(spotId, path, spec);
  return <CategoryBreakdown data={data} loading={loading} />;
}
