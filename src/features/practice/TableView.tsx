import { useSolutionProvider } from '@/solutions';
import { Button, EmptyState, Spinner } from '@/ui';
import { ActionBar } from './ActionBar';
import { Felt } from './Felt';
import { usePracticeStore } from './usePracticeStore';

function Problem({ message }: { message: string }) {
  const provider = useSolutionProvider();
  const nextHand = usePracticeStore((s) => s.nextHand);
  const quit = usePracticeStore((s) => s.quit);
  return (
    <div role="alert" className="min-h-0 flex-1 rounded-md border border-negative bg-surface">
      <EmptyState
        title="This hand could not be played"
        description={message}
        action={
          <div className="flex gap-2">
            <Button variant="primary" onClick={() => void nextHand(provider)}>
              Deal another
            </Button>
            <Button onClick={quit}>Back to setup</Button>
          </div>
        }
      />
    </div>
  );
}

export function TableView() {
  const phase = usePracticeStore((s) => s.phase);
  const hand = usePracticeStore((s) => s.hand);
  const error = usePracticeStore((s) => s.error);
  const handNumber = usePracticeStore((s) => s.handNumber);
  const motion = usePracticeStore((s) => s.config.animation);
  return (
    <div role="region" aria-label="Table" className="flex min-h-0 flex-col gap-2">
      {error !== null ? (
        <Problem message={error} />
      ) : hand ? (
        <>
          {/* Keyed by hand, so that every deal is dealt anew. */}
          <Felt key={handNumber} hand={hand} over={phase === 'handOver'} motion={motion} />
          <ActionBar />
        </>
      ) : (
        <div className="flex flex-1 items-center justify-center gap-2 rounded-md border border-border bg-surface-2 text-text-muted">
          <Spinner />
          <span>Dealing…</span>
        </div>
      )}
    </div>
  );
}
