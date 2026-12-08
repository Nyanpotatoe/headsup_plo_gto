import { fmtPct } from '@/lib';
import type { FrequencySegment } from './action-colors';

/** Swatch, label and frequency per segment; the body of frequency tooltips. */
export function SegmentList({ segments }: { segments: readonly FrequencySegment[] }) {
  return (
    <ul className="flex flex-col gap-0.5">
      {segments.map((segment) => (
        <li key={segment.label} className="flex items-center gap-2 whitespace-nowrap">
          <span className="size-2 rounded-sm" style={{ backgroundColor: segment.color }} />
          <span className="flex-1">{segment.label}</span>
          <span className="tabular-nums">{fmtPct(segment.value)}</span>
        </li>
      ))}
    </ul>
  );
}
