import clsx from 'clsx';
import { useSolutionProvider } from '@/solutions';
import { Button, Panel } from '@/ui';
import { DRILLS } from './drills';
import { SetupOptions } from './SetupOptions';
import { usePracticeStore } from './usePracticeStore';

function DrillList() {
  const selected = usePracticeStore((s) => s.config.drill);
  const setConfig = usePracticeStore((s) => s.setConfig);
  return (
    <div role="group" aria-label="Drill" className="flex flex-col gap-1">
      {DRILLS.map((drill) => (
        <button
          key={drill.id}
          type="button"
          aria-pressed={drill.id === selected}
          onClick={() => setConfig({ drill: drill.id })}
          className={clsx(
            'flex cursor-pointer items-baseline gap-3 rounded-md border-l-2 px-3 py-2 text-left',
            drill.id === selected
              ? 'border-accent bg-surface-2'
              : 'border-transparent hover:bg-surface-2',
          )}
        >
          <span className="w-40 shrink-0 font-medium">{drill.name}</span>
          <span className="text-xs text-text-muted">{drill.description}</span>
        </button>
      ))}
    </div>
  );
}

export function SetupPanel() {
  const provider = useSolutionProvider();
  const startSession = usePracticeStore((s) => s.startSession);
  return (
    <Panel title="Choose a drill">
      <div className="flex max-w-3xl flex-col gap-3">
        <DrillList />
        <SetupOptions />
        <Button
          variant="primary"
          className="self-start"
          onClick={() => void startSession(provider)}
        >
          Start drill
        </Button>
      </div>
    </Panel>
  );
}
