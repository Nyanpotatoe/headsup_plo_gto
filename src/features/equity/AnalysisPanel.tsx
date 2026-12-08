import clsx from 'clsx';
import { useMemo } from 'react';
import type { Board, Hand } from '@/core';
import { useEngineClient } from '@/engine/context';
import type { AnalyzeRequest } from '@/engine/types';
import { Button, EmptyState, Skeleton } from '@/ui';
import { PostflopView } from './PostflopView';
import { PreflopView } from './PreflopView';
import { useEngineCall } from './useEngineCall';

export const UNAVAILABLE_TEXT = 'Engine numbers are available in the desktop app.';

/** Runs the engine for one hero hand, board and opponent range and shows the result. */
export function AnalysisPanel({
  hero,
  board,
  opponent,
}: {
  hero: Hand | null;
  board: Board;
  /** null while the opponent range is still being prepared. */
  opponent: Float32Array | null;
}) {
  const client = useEngineClient();
  const request = useMemo<AnalyzeRequest | null>(
    () => (hero && opponent ? { hero, board, opponent } : null),
    [hero, board, opponent],
  );
  const analysisCall = useMemo(
    () => (client.available && request ? () => client.analyze(request) : null),
    [client, request],
  );
  // Table stats only exist for the hand alone, so they are asked for on the preflop only.
  const statsCall = useMemo(
    () => (client.available && hero && board.length === 0 ? () => client.preflop(hero) : null),
    [client, hero, board.length],
  );
  const analysis = useEngineCall(analysisCall);
  const stats = useEngineCall(statsCall);

  if (!client.available) {
    return <EmptyState title={UNAVAILABLE_TEXT} />;
  }
  if (!hero) return <EmptyState title="Choose a hand to see its numbers." />;
  if (analysis.error) {
    return (
      <EmptyState
        title="The engine could not analyze this hand"
        description={analysis.error.message}
        action={
          <Button size="sm" onClick={analysis.retry}>
            Retry
          </Button>
        }
      />
    );
  }
  if (!analysis.data || !request) {
    return (
      <div className="flex flex-col gap-2 p-3" role="status" aria-label="Loading analysis">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-7 w-full" />
        ))}
      </div>
    );
  }
  const result = analysis.data;
  return (
    <div className={clsx('flex flex-col gap-2 p-3', analysis.loading && 'opacity-60')}>
      {result.kind === 'preflop' ? (
        <PreflopView eqNow={result.eqNow} stats={stats.data} />
      ) : (
        <PostflopView features={result.features} />
      )}
      {analysis.ms !== null && (
        <p className="text-xs text-text-muted tabular-nums">
          {analysis.loading ? 'Updating...' : `Analysis took ${Math.round(analysis.ms)} ms.`}
        </p>
      )}
    </div>
  );
}
