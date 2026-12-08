import { useMemo, useState } from 'react';
import { fmtBb, fmtPct } from '@/lib';
import { Button, FrequencyBar, Stat, gradeColor } from '@/ui';
import { GRADES } from './grading';
import { summarize } from './persistence';
import { usePracticeStore } from './usePracticeStore';

/** Two clicks, because the history cannot be brought back. */
function ResetButton({ disabled }: { disabled: boolean }) {
  const resetStats = usePracticeStore((s) => s.resetStats);
  const [armed, setArmed] = useState(false);
  return (
    <Button
      variant="ghost"
      size="sm"
      className="w-24"
      disabled={disabled}
      onBlur={() => setArmed(false)}
      onClick={() => {
        if (armed) resetStats();
        setArmed(!armed);
      }}
    >
      {armed ? 'Confirm reset' : 'Reset stats'}
    </Button>
  );
}

export function SessionStats() {
  const history = usePracticeStore((s) => s.history);
  const stats = useMemo(() => summarize(history), [history]);
  const any = stats.decisions > 0;
  const segments = GRADES.map((grade) => ({
    value: any ? stats.grades[grade] / stats.decisions : 0,
    color: gradeColor(grade),
    label: `${grade[0]?.toUpperCase()}${grade.slice(1)}`,
  }));
  return (
    <section aria-label="Session stats" className="flex items-center gap-4">
      <Stat label="Hands" value={stats.hands} />
      <Stat label="Decisions" value={stats.decisions} />
      <Stat
        label="Avg EV loss"
        value={any ? `${fmtBb(stats.avgEvLoss)}bb · ${fmtPct(stats.avgEvLossPct)} pot` : '–'}
      />
      <Stat label="Accuracy" value={any ? fmtPct(stats.accuracy) : '–'} />
      <div className="flex w-32 flex-col gap-1">
        <span className="text-xs text-text-muted">Grades</span>
        <FrequencyBar segments={any ? segments : []} />
      </div>
      <ResetButton disabled={!any && stats.hands === 0} />
    </section>
  );
}
