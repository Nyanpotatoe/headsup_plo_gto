import { useState } from 'react';
import { Button } from './Button';
import { Checkbox } from './Checkbox';
import { EmptyState } from './EmptyState';
import { IconButton } from './IconButton';
import { Kbd } from './Kbd';
import { Panel } from './Panel';
import { SegmentedControl } from './SegmentedControl';
import { Select } from './Select';
import { Skeleton } from './Skeleton';
import { Spinner } from './Spinner';
import { Tabs } from './Tabs';
import { TextInput } from './TextInput';
import { Toggle } from './Toggle';
import { Tooltip } from './Tooltip';

export function GalleryControls() {
  const [tab, setTab] = useState('hands');
  const [view, setView] = useState('strategy');
  const [on, setOn] = useState(true);

  return (
    <Panel title="Controls" bodyClassName="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="primary">Primary</Button>
        <Button>Secondary</Button>
        <Button variant="ghost">Ghost</Button>
        <Button variant="primary" size="sm">
          Small
        </Button>
        <Button loading>Loading</Button>
        <Button disabled>Disabled</Button>
        <IconButton aria-label="Close" variant="secondary">
          {'✕'}
        </IconButton>
        <Tooltip content="Appears after 300ms">
          <Button variant="ghost">Hover me</Button>
        </Tooltip>
      </div>
      <Tabs
        tabs={[
          { id: 'hands', label: 'Hands' },
          { id: 'categories', label: 'Categories' },
        ]}
        value={tab}
        onChange={setTab}
      />
      <div className="flex flex-wrap items-center gap-3">
        <SegmentedControl
          aria-label="Matrix view"
          options={[
            { id: 'strategy', label: 'Strategy' },
            { id: 'range', label: 'Range' },
            { id: 'ev', label: 'EV' },
          ]}
          value={view}
          onChange={setView}
        />
        <Select aria-label="Spot">
          <option>HU Cash 100bb</option>
        </Select>
        <TextInput aria-label="Hand search" placeholder="Search hands, e.g. AsKs" />
        <Toggle label="Toggle" checked={on} onChange={setOn} />
        <Checkbox label="Checkbox" checked={on} onChange={setOn} />
      </div>
      <div className="flex items-center gap-3">
        <Spinner />
        <Spinner size="sm" />
        <Skeleton className="h-6 w-40" />
        <span className="flex items-center gap-1 text-xs text-text-muted">
          Fold <Kbd>F</Kbd> Next <Kbd>Space</Kbd>
        </span>
      </div>
      <div className="h-24 rounded-md border border-border">
        <EmptyState title="No hand selected" description="Pick a row in the hand table." />
      </div>
    </Panel>
  );
}
