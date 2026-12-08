import clsx from 'clsx';
import { fmtPct } from '@/lib';
import type { FrequencySegment } from './action-colors';
import { SegmentList } from './SegmentList';
import { Tooltip } from './Tooltip';

export interface FrequencyBarProps {
  segments: readonly FrequencySegment[];
  /** Pixels. */
  height?: number;
  /** Turn off where the bar sits inside something that already explains it. */
  tooltip?: boolean;
  className?: string;
}

export function FrequencyBar({
  segments,
  height = 12,
  tooltip = true,
  className,
}: FrequencyBarProps) {
  const label = segments.map((s) => `${s.label} ${fmtPct(s.value)}`).join(', ');
  const bar = (
    <span
      role="img"
      aria-label={label || 'No data'}
      className="flex w-full overflow-hidden rounded-sm bg-surface-2"
      style={{ height }}
    >
      {segments.map(
        (segment) =>
          segment.value > 0 && (
            <span
              key={segment.label}
              data-segment={segment.label}
              style={{ width: `${segment.value * 100}%`, backgroundColor: segment.color }}
            />
          ),
      )}
    </span>
  );

  return tooltip && segments.length > 0 ? (
    <Tooltip
      content={<SegmentList segments={segments} />}
      className={clsx('flex', className ?? 'w-full')}
    >
      {bar}
    </Tooltip>
  ) : (
    <span className={clsx('flex', className ?? 'w-full')}>{bar}</span>
  );
}
