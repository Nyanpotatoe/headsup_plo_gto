export type Grade = 'perfect' | 'good' | 'inaccuracy' | 'mistake' | 'blunder';

const LABELS: Readonly<Record<Grade, string>> = {
  perfect: 'Perfect',
  good: 'Good',
  inaccuracy: 'Inaccuracy',
  mistake: 'Mistake',
  blunder: 'Blunder',
};

export const gradeColor = (grade: Grade): string => `var(--color-grade-${grade})`;

export function GradeBadge({ grade }: { grade: Grade }) {
  return (
    <span
      className="inline-flex h-6 items-center rounded-sm px-2 text-xs font-semibold text-bg"
      style={{ backgroundColor: gradeColor(grade) }}
    >
      {LABELS[grade]}
    </span>
  );
}
