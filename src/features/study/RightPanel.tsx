import clsx from 'clsx';
import type { MatrixSelection } from '@/core';
import type { ActionPath, HandFilterSpec, NodeState } from '@/solutions';
import { ApproxBadge, ApproxContext, SolveProgress, isApproximate } from '@/features/opponent';
import { EmptyState, Skeleton, Spinner, Tabs } from '@/ui';
import { CategoryBreakdown, UnfilteredCategoryBreakdown } from './CategoryBreakdown';
import { activeCategories } from './filterSpec';
import { EnginePanel } from './EnginePanel';
import { HandDetail } from './HandDetail';
import { HandFilterBar } from './HandFilterBar';
import { HandTable } from './HandTable';
import { StrategySummary } from './StrategySummary';
import { useHandTable } from './useHandTable';
import type { HandTableState } from './useHandTable';
import { useSelectedHand } from './useSelectedHand';
import { useStudyStore } from './useStudyStore';
import type { Panel } from './useStudyStore';

const PANELS: readonly { id: Panel; label: string }[] = [
  { id: 'hands', label: 'Hands' },
  { id: 'categories', label: 'Categories' },
  { id: 'engine', label: 'Engine' },
];

function Hands({ table }: { table: HandTableState }) {
  if (!table.data) {
    return (
      <div className="flex flex-col gap-1 p-2" role="status" aria-label="Loading hands">
        {Array.from({ length: 8 }, (_, i) => (
          <Skeleton key={i} className="h-7 w-full" />
        ))}
      </div>
    );
  }
  return (
    <div className={clsx('relative h-full', table.loading && 'opacity-60')}>
      <HandTable data={table.data} />
      {table.loading && (
        <Spinner size="sm" label="Updating hands" className="absolute right-3 bottom-2" />
      )}
    </div>
  );
}

export function RightPanel({
  node,
  selection,
  spec,
  uncategorizedSpec,
  onSelection,
  onPath,
  progress,
}: {
  node: NodeState;
  selection: MatrixSelection;
  spec: HandFilterSpec | undefined;
  /** `spec` without the category filters. */
  uncategorizedSpec: HandFilterSpec | undefined;
  onSelection: (selection: MatrixSelection) => void;
  onPath: (path: ActionPath) => void;
  /** 0..1 while a long solve runs; the engine provider hands it in. */
  progress?: number;
}) {
  const panel = useStudyStore((s) => s.panel);
  const setPanel = useStudyStore((s) => s.setPanel);
  const categories = useStudyStore((s) => s.categories);
  const table = useHandTable(node.spotId, node.path, spec);
  const selected = useSelectedHand(node);

  // While a new node loads, the table still holds the previous one.
  const current = table.data?.strategy.node.path.join('.') === node.path.join('.');
  const active = activeCategories(categories, node.street);
  const strategy = current ? table.data?.strategy : undefined;
  const categorized = active.preflopTags.length + active.made.length + active.draws.length > 0;

  return (
    <ApproxContext.Provider value={isApproximate(strategy)}>
      <aside className="flex w-[420px] shrink-0 flex-col overflow-hidden rounded-md border border-border bg-surface">
        {(isApproximate(strategy) || progress !== undefined) && (
          <div className="flex flex-col gap-1 border-b border-border px-2 py-1">
            <ApproxBadge quality={strategy?.quality} seRoot={strategy?.seRoot} />
            <SolveProgress progress={progress} label="Solving this node" />
          </div>
        )}
        <StrategySummary
          node={node}
          shown={current ? table.data?.summary : undefined}
          full={current ? table.data?.strategy.summary : undefined}
          filtered={spec !== undefined}
          loading={table.loading}
          onAct={(action) => onPath([...node.path, action.id])}
        />
        <HandFilterBar
          street={node.street}
          selection={selection}
          onSelection={onSelection}
          leading={
            <Tabs
              aria-label="Hand views"
              tabs={PANELS}
              value={panel}
              onChange={setPanel}
              className="shrink-0 border-b-0"
            />
          }
        />
        <div className="min-h-0 flex-1">
          {table.error ? (
            <EmptyState title="Could not load the strategy" description={table.error.message} />
          ) : panel === 'engine' ? (
            <EnginePanel node={node} />
          ) : panel === 'hands' ? (
            <Hands table={table} />
          ) : categorized ? (
            <UnfilteredCategoryBreakdown
              spotId={node.spotId}
              path={node.path}
              spec={uncategorizedSpec}
            />
          ) : (
            <CategoryBreakdown data={table.data} loading={table.loading} />
          )}
        </div>
        <HandDetail
          node={node}
          hand={selected.hand}
          strategy={selected.strategy}
          loading={selected.loading}
        />
      </aside>
    </ApproxContext.Provider>
  );
}
