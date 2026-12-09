import type { MatrixSelection } from '@/core';
import { useSolveProgress } from '@/engine';
import type { ActionPath, NodeState } from '@/solutions';
import { buildFilterSpec } from './filterSpec';
import { MatrixArea } from './MatrixArea';
import { RightPanel } from './RightPanel';
import { useDebounced } from './useDebounced';
import { useStudyStore } from './useStudyStore';

const SEARCH_DELAY_MS = 150;

export function DecisionView({
  node,
  selection,
  onSelection,
  onPath,
}: {
  node: NodeState;
  selection: MatrixSelection;
  onSelection: (selection: MatrixSelection) => void;
  onPath: (path: ActionPath) => void;
}) {
  // Every distinct search is a pass over the range, so wait for a pause in the typing.
  const search = useDebounced(
    useStudyStore((s) => s.search),
    SEARCH_DELAY_MS,
  );
  const categories = useStudyStore((s) => s.categories);
  const inputs = { selection, search, street: node.street };
  const progress = useSolveProgress(node.spotId, node.path);

  return (
    <div className="flex min-h-0 flex-1 gap-2">
      <MatrixArea node={node} selection={selection} onSelection={onSelection} />
      <RightPanel
        node={node}
        selection={selection}
        spec={buildFilterSpec({ ...inputs, categories })}
        uncategorizedSpec={buildFilterSpec(inputs)}
        onSelection={onSelection}
        onPath={onPath}
        progress={progress}
      />
    </div>
  );
}
