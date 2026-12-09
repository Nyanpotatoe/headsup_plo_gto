import { useSolveProgress } from '@/engine';
import { useSolutionProvider } from '@/solutions';
import { ActionLog } from './ActionLog';
import { FeedbackPanel } from './FeedbackPanel';
import { GradingGuide } from './GradingGuide';
import { InfoBar } from './InfoBar';
import { SetupPanel } from './SetupPanel';
import { TableView } from './TableView';
import { useAutoAdvance, useHotkeys } from './usePracticeControls';
import { usePracticeStore } from './usePracticeStore';

export function PracticePage() {
  const provider = useSolutionProvider();
  const inSetup = usePracticeStore((s) => s.phase === 'setup');
  const node = usePracticeStore((s) => s.hand?.node);
  // The hero's node being graded, when the engine is still solving it.
  const progress = useSolveProgress(node?.spotId ?? '', node?.path ?? []);
  useHotkeys(provider);
  useAutoAdvance(provider);

  return (
    <div className="flex h-full flex-col gap-2 p-3">
      <InfoBar />
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_400px] grid-rows-[minmax(0,1fr)] gap-2">
        {inSetup ? <SetupPanel /> : <TableView />}
        <div className="flex min-h-0 flex-col gap-2">
          {inSetup ? (
            <GradingGuide />
          ) : (
            <>
              <FeedbackPanel progress={progress} />
              <ActionLog />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
