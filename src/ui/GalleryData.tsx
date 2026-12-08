import { useState } from 'react';
import { parseCards, type Card } from '@/core';
import { fmtBb, fmtPct } from '@/lib';
import { actionColor, actionSegments } from './action-colors';
import { ActionChip } from './ActionChip';
import { ActionLegend } from './ActionLegend';
import { BoardCards } from './BoardCards';
import { CardPicker } from './CardPicker';
import { FrequencyBar } from './FrequencyBar';
import { SAMPLE_ACTIONS, SAMPLE_HANDS } from './gallerySample';
import { GradeBadge, type Grade } from './GradeBadge';
import { HandCards } from './HandCards';
import { Panel } from './Panel';
import { PlayingCard, type CardSize } from './PlayingCard';
import { Stat } from './Stat';
import { VirtualList } from './VirtualList';

const FREQS = [0.22, 0.31, 0.12, 0.17, 0.14, 0.04];
const SIZES: readonly CardSize[] = ['xs', 'sm', 'md', 'lg'];
const GRADES: readonly Grade[] = ['perfect', 'good', 'inaccuracy', 'mistake', 'blunder'];
const ROWS = Array.from({ length: 2000 }, (_, i) => i);
const BOARD = parseCards('Ks7d2c');

export function GalleryData() {
  const [picked, setPicked] = useState<Card[]>([...BOARD]);

  return (
    <div className="flex flex-col gap-3">
      <Panel title="Cards" bodyClassName="flex flex-col gap-3">
        <div className="flex items-end gap-3">
          {SIZES.map((size, i) => (
            <PlayingCard
              key={size}
              size={size}
              card={(['As', 'Kh', 'Qd', 'Jc'] as const)[i] ?? 'As'}
            />
          ))}
          <PlayingCard faceDown size="lg" />
          <HandCards hand={SAMPLE_HANDS[1] as (typeof SAMPLE_HANDS)[number]} />
          <HandCards faceDown size="sm" />
        </div>
        <BoardCards board={picked.slice(0, 5)} />
        <CardPicker selected={picked} disabled={['As', 'Ah']} max={5} onChange={setPicked} />
      </Panel>
      <Panel title="Actions and stats" bodyClassName="flex flex-col gap-3">
        <ActionLegend actions={SAMPLE_ACTIONS} freqs={FREQS} />
        <div className="flex gap-1">
          {SAMPLE_ACTIONS.slice(0, 3).map((action) => (
            <ActionChip
              key={action.id}
              size="md"
              label={action.label}
              color={actionColor(action, SAMPLE_ACTIONS)}
              onClick={() => {}}
            />
          ))}
        </div>
        <FrequencyBar segments={actionSegments(SAMPLE_ACTIONS, FREQS)} height={24} />
        <div className="flex gap-6">
          <Stat label="Pot" value={`${fmtBb(6)} bb`} />
          <Stat label="EV" value={fmtBb(1.23)} delta={1.23} />
          <Stat label="EV loss" value={fmtBb(-0.45)} delta={-0.45} />
          <Stat label="Range" value={fmtPct(0.412)} />
        </div>
        <div className="flex gap-2">
          {GRADES.map((grade) => (
            <GradeBadge key={grade} grade={grade} />
          ))}
        </div>
      </Panel>
      <Panel title="Virtual list (2,000 rows)" className="h-64" bodyClassName="!p-0">
        <VirtualList
          aria-label="Sample hands"
          items={ROWS}
          rowHeight={32}
          header={<div className="px-3 py-1 text-xs text-text-muted">Hand and strategy</div>}
          renderRow={(i) => (
            <div className="flex h-8 items-center gap-3 border-b border-border px-3">
              <HandCards size="xs" hand={SAMPLE_HANDS[i % 4] as (typeof SAMPLE_HANDS)[number]} />
              <FrequencyBar segments={actionSegments(SAMPLE_ACTIONS, FREQS)} />
              <span className="w-12 text-right text-xs tabular-nums">{i + 1}</span>
            </div>
          )}
        />
      </Panel>
    </div>
  );
}
