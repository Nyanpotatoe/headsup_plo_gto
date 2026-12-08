import type { ReactNode } from 'react';
import type { MatrixSelection, Street } from '@/core';
import { Button, TextInput } from '@/ui';
import { activeCategories } from './filterSpec';
import { DRAW_LABELS, MADE_LABELS, PREFLOP_LABELS } from './labels';
import { parseSearch } from './search';
import { clearedSelection, describeSelection, isNarrowed } from './selection';
import { useStudyStore } from './useStudyStore';

function Chip({ label, onRemove }: { label: string; onRemove: () => void }) {
  return (
    <button
      type="button"
      aria-label={`Remove filter ${label}`}
      onClick={onRemove}
      className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-sm border border-border bg-surface-2 px-2 text-xs hover:border-text-muted"
    >
      {label}
      <span aria-hidden="true" className="text-text-muted">
        ×
      </span>
    </button>
  );
}

export function HandFilterBar({
  street,
  selection,
  onSelection,
  leading,
}: {
  /** Shares the search row, which saves the table a line. */
  leading?: ReactNode;
  street: Street;
  selection: MatrixSelection;
  onSelection: (selection: MatrixSelection) => void;
}) {
  const search = useStudyStore((s) => s.search);
  const categories = useStudyStore((s) => s.categories);
  const setSearch = useStudyStore((s) => s.setSearch);
  const toggle = useStudyStore((s) => s.toggleCategory);
  const clearFilters = useStudyStore((s) => s.clearFilters);

  const { preflopTags, made, draws } = activeCategories(categories, street);
  const chips = [
    ...preflopTags.map((v) => ({ label: PREFLOP_LABELS[v], off: () => toggle('preflopTags', v) })),
    ...made.map((v) => ({ label: MADE_LABELS[v], off: () => toggle('made', v) })),
    ...draws.map((v) => ({ label: DRAW_LABELS[v], off: () => toggle('draws', v) })),
  ];
  const narrowed = isNarrowed(selection);
  if (narrowed) {
    chips.unshift({
      label: `Matrix: ${describeSelection(selection)}`,
      off: () => onSelection(clearedSelection(selection)),
    });
  }

  return (
    <div className="flex shrink-0 flex-col gap-1 px-2 py-1">
      <div className="flex items-center gap-2">
        {leading}
        <TextInput
          aria-label="Search hands"
          placeholder="Search: AAK or AsKs"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="min-w-0 flex-1"
          spellCheck={false}
        />
        <Button
          size="sm"
          variant="ghost"
          disabled={chips.length === 0 && search === ''}
          onClick={() => {
            clearFilters();
            if (narrowed) onSelection(clearedSelection(selection));
          }}
        >
          Clear
        </Button>
      </div>
      {!parseSearch(search).valid && (
        <p role="status" className="text-xs text-text-muted">
          Type up to four ranks (AAK) or cards (AsKs). Search not applied.
        </p>
      )}
      {chips.length > 0 && (
        <div role="group" aria-label="Active filters" className="flex flex-wrap gap-1">
          {chips.map((chip) => (
            <Chip key={chip.label} label={chip.label} onRemove={chip.off} />
          ))}
        </div>
      )}
    </div>
  );
}
