import { useCallback, useMemo, type KeyboardEvent } from 'react';
import { EmptyState, VirtualList } from '@/ui';
import { comboId, isCombo, selectedIndex, tableRows } from './handGroups';
import type { HandTableData, TableRow } from './handGroups';
import { HandRow, ROW_HEIGHT } from './HandRow';
import { HandTableHeader } from './HandTableHeader';
import { sortGroups } from './sortGroups';
import { useStudyStore } from './useStudyStore';

/** Moves the cursor for Up/Down, opens and closes groups with Left/Right. */
function useTableKeys(rows: readonly TableRow[], index: number, pick: (row: TableRow) => void) {
  const expanded = useStudyStore((s) => s.expanded);
  const setExpanded = useStudyStore((s) => s.setExpanded);

  return (e: KeyboardEvent) => {
    const row = rows[index];
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const step = e.key === 'ArrowDown' ? 1 : -1;
      const next = rows[index < 0 ? 0 : Math.min(Math.max(index + step, 0), rows.length - 1)];
      if (next) pick(next);
    } else if (e.key === 'ArrowRight' && row && !isCombo(row)) {
      setExpanded(row.id, true);
    } else if (e.key === 'ArrowLeft' && row) {
      if (isCombo(row)) {
        pick(row.parent);
        setExpanded(row.parent.id, false);
      } else if (expanded.has(row.id)) setExpanded(row.id, false);
    } else return;
    e.preventDefault();
  };
}

export function HandTable({ data }: { data: HandTableData }) {
  const view = useStudyStore((s) => s.view);
  const sort = useStudyStore((s) => s.sort);
  const expanded = useStudyStore((s) => s.expanded);
  const selected = useStudyStore((s) => s.selected);
  const select = useStudyStore((s) => s.select);
  const setExpanded = useStudyStore((s) => s.setExpanded);

  const sorted = useMemo(() => sortGroups(data.groups, sort), [data.groups, sort]);
  const rows = useMemo(() => tableRows(sorted, expanded), [sorted, expanded]);
  const index = useMemo(() => selectedIndex(rows, selected), [rows, selected]);
  const pick = useCallback(
    (row: TableRow) => {
      const combo = isCombo(row) ? row.combo : row.hands[0];
      if (combo) select({ hand: combo.hand, rowId: isCombo(row) ? comboId(combo) : row.id });
    },
    [select],
  );
  const onKeyDown = useTableKeys(rows, index, pick);
  const { actions } = data.strategy.node;

  if (rows.length === 0) {
    return (
      <EmptyState
        title="No hands match"
        description="Loosen the matrix selection or the filters."
      />
    );
  }

  return (
    <VirtualList
      role="grid"
      aria-label="Hands"
      aria-rowcount={rows.length}
      tabIndex={0}
      onKeyDown={onKeyDown}
      items={rows}
      rowHeight={ROW_HEIGHT}
      scrollToIndex={index}
      getKey={(row) => row.id}
      header={<HandTableHeader view={view} actions={actions} />}
      renderRow={(row, i) => (
        <HandRow
          row={row}
          view={view}
          actions={actions}
          selected={i === index}
          expanded={expanded.has(row.id)}
          onSelect={pick}
          onToggle={setExpanded}
        />
      )}
    />
  );
}
