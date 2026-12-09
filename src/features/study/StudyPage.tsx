import { useSpots } from '@/solutions';
import { ExploitSeatToggle, OpponentSelector } from '@/features/opponent';
import { Button, EmptyState, Spinner } from '@/ui';
import { ActionStrip } from './ActionStrip';
import { BoardSelector } from './BoardSelector';
import { DecisionView } from './DecisionView';
import { TerminalView } from './TerminalView';
import { useLinkedHand } from './useLinkedHand';
import { useNodeChain } from './useNodeChain';
import { useStudyUrl } from './useStudyUrl';

export function StudyPage() {
  const { query, setPath, setSelection } = useStudyUrl();
  useLinkedHand(query.hand, query.path);
  const spots = useSpots();
  // An unknown or absent spot falls back to the first one.
  const spot = spots.data?.find((s) => s.id === query.spotId) ?? spots.data?.[0];
  const { chain, error } = useNodeChain(spot?.id, query.path);
  const failure = error ?? spots.error;
  const back = () => setPath(chain?.path.slice(0, -1) ?? []);

  return (
    <div className="flex h-full min-w-[1264px] flex-col gap-2 p-2">
      <h1 className="sr-only">Study</h1>
      {failure ? (
        <EmptyState
          title="This spot can't be shown"
          description={failure.message}
          action={<Button onClick={() => setPath([])}>Back to root</Button>}
        />
      ) : !chain || !spot ? (
        <div className="flex h-full items-center justify-center">
          <Spinner label="Loading spot" />
        </div>
      ) : (
        <>
          <ActionStrip spotName={spot.name} chain={chain} onPath={setPath} />
          <div className="flex shrink-0 items-center gap-4 px-1">
            <OpponentSelector />
            <ExploitSeatToggle />
          </div>
          {chain.node.terminal ? (
            <div className="min-h-0 flex-1">
              <TerminalView node={chain.node} onBack={back} />
            </div>
          ) : chain.node.awaitingBoard ? (
            <div className="min-h-0 flex-1">
              <BoardSelector
                key={chain.path.join('.')}
                node={chain.node}
                onDeal={(step) => setPath([...chain.path, step])}
                onBack={back}
              />
            </div>
          ) : (
            <DecisionView
              node={chain.node}
              selection={query.selection}
              onSelection={setSelection}
              onPath={setPath}
            />
          )}
        </>
      )}
    </div>
  );
}
