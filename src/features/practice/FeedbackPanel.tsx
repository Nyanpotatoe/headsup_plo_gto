import { fmtBb } from '@/lib';
import { SolveProgress } from '@/features/opponent';
import { EmptyState, Panel } from '@/ui';
import { DecisionDetail } from './DecisionDetail';
import { HandSummary } from './HandSummary';
import { usePracticeStore } from './usePracticeStore';

/** `progress` (0..1) is the grading solve of a long node, once the engine provider reports it. */
export function FeedbackPanel({ progress }: { progress?: number }) {
  const phase = usePracticeStore((s) => s.phase);
  const hand = usePracticeStore((s) => s.hand);
  const handNumber = usePracticeStore((s) => s.handNumber);
  const showStrategy = usePracticeStore((s) => s.config.showStrategy);
  const last = hand?.decisions.at(-1);
  const total = hand?.decisions.reduce((sum, d) => sum + d.evLoss, 0) ?? 0;

  if (phase === 'handOver' && hand) {
    return (
      <Panel
        title="Hand summary"
        className="min-h-0 flex-[4]"
        actions={<span className="text-xs tabular-nums">Total EV loss {fmtBb(total)}bb</span>}
      >
        <HandSummary key={handNumber} hand={hand} />
      </Panel>
    );
  }
  // Once play has moved on, the panel keeps the previous answer for reference.
  const title = last && phase !== 'feedback' ? 'Previous decision' : 'Feedback';
  return (
    <Panel title={title} className="min-h-0 flex-[2]">
      <SolveProgress progress={progress} label="Grading" />
      {hand && last ? (
        <DecisionDetail decision={last} hero={hand.hero} reveal={showStrategy} />
      ) : (
        <EmptyState title="No decision yet" description="Act to see how your choice grades." />
      )}
    </Panel>
  );
}
