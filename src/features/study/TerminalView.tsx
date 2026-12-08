import { fmtBb } from '@/lib';
import type { NodeState } from '@/solutions';
import { BoardCards, Button, Panel } from '@/ui';

export function TerminalView({ node, onBack }: { node: NodeState; onBack: () => void }) {
  const { terminal } = node;
  if (!terminal) return null;
  const result =
    terminal.kind === 'fold'
      ? `${terminal.winner} wins: ${terminal.winner === 'SB' ? 'BB' : 'SB'} folded`
      : 'Showdown';
  return (
    <Panel title="Hand over" className="h-full">
      <div className="flex h-full flex-col items-center justify-center gap-3">
        <p className="text-xl font-semibold">{result}</p>
        <p className="text-text-muted">
          Pot <span className="text-text tabular-nums">{fmtBb(node.pot)} bb</span>
        </p>
        {node.board.length > 0 && <BoardCards board={node.board} />}
        <Button variant="primary" onClick={onBack}>
          Back
        </Button>
      </div>
    </Panel>
  );
}
