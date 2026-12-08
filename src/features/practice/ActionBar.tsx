import { useSolutionProvider } from '@/solutions';
import { ActionChip, Button, Kbd, Spinner, actionColor } from '@/ui';
import { describeResult } from './describe';
import { hintsFor } from './hotkeys';
import { usePracticeStore } from './usePracticeStore';

function HeroButtons() {
  const provider = useSolutionProvider();
  const actions = usePracticeStore((s) => s.hand?.node.actions) ?? [];
  const act = usePracticeStore((s) => s.act);
  return (
    <div role="group" aria-label="Your actions" className="flex gap-3">
      {actions.map((action) => (
        <div key={action.id} className="flex flex-col items-center gap-1">
          <ActionChip
            size="md"
            label={action.label}
            color={actionColor(action, actions)}
            onClick={() => void act(provider, action.id)}
            className="min-w-32 justify-center"
          />
          <span aria-hidden="true" className="flex gap-1">
            {hintsFor(action, actions).map((hint) => (
              <Kbd key={hint}>{hint}</Kbd>
            ))}
          </span>
        </div>
      ))}
    </div>
  );
}

function Continue({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <div className="flex items-center gap-2">
      <Button variant="primary" onClick={onClick}>
        {label}
      </Button>
      <Kbd>Space</Kbd>
      <Kbd>Enter</Kbd>
    </div>
  );
}

function Waiting({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-2 text-text-muted">
      <Spinner size="sm" />
      <span>{label}</span>
    </div>
  );
}

function Controls() {
  const provider = useSolutionProvider();
  const phase = usePracticeStore((s) => s.phase);
  const hand = usePracticeStore((s) => s.hand);
  const pending = usePracticeStore((s) => s.villainAction);
  const advance = usePracticeStore((s) => s.advance);
  const nextHand = usePracticeStore((s) => s.nextHand);

  if (phase === 'heroTurn') return <HeroButtons />;
  if (phase === 'feedback') {
    return <Continue label="Continue" onClick={() => void advance(provider)} />;
  }
  if (phase === 'villainTurn' && pending) return <Waiting label="Villain is thinking…" />;
  if (phase === 'handOver' && hand) {
    return (
      <div className="flex items-center gap-4">
        <span className="text-text-muted">{describeResult(hand)}</span>
        <Continue label="Next hand" onClick={() => void nextHand(provider)} />
      </div>
    );
  }
  return null;
}

/** A fixed-height strip, so the table does not jump between phases. */
export function ActionBar() {
  return (
    <div className="flex h-20 shrink-0 items-center justify-center rounded-md border border-border bg-surface">
      <Controls />
    </div>
  );
}
