import { Link } from 'react-router';
import type { NodeState } from '@/solutions';
import { EmptyState } from '@/ui';
import { AnalysisPanel, equityLink, useOpponentWeights } from '@/features/equity';
import { useStudyStore } from './useStudyStore';

/** The engine's numbers for the selected hand against the opponent's range at this node. */
export function EnginePanel({ node }: { node: NodeState }) {
  const selected = useStudyStore((s) => s.selected);
  const opponent = useOpponentWeights({ kind: 'study', spotId: node.spotId, path: node.path });
  if (!selected) return <EmptyState title="Select a hand to see its engine numbers." />;

  const cards = selected.hand.join('');
  const isGroup = selected.rowId !== '' && !selected.rowId.endsWith(cards);
  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2 text-xs">
        <span className="text-text-muted">
          {isGroup ? 'First combo of the group: ' : 'Hand: '}
          <span className="text-text tabular-nums">{cards}</span>
        </span>
        <Link
          to={equityLink(selected.hand, node.board, node.spotId, node.path)}
          className="text-accent hover:underline"
        >
          Open in Equity
        </Link>
      </div>
      {opponent.error ? (
        <EmptyState
          title="Could not load the opponent range"
          description={opponent.error.message}
        />
      ) : (
        <AnalysisPanel hero={selected.hand} board={node.board} opponent={opponent.weights} />
      )}
    </div>
  );
}
