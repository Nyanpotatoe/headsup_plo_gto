import { assert } from '@/lib';
import type { SpotConfig } from './types';

const HU_100: SpotConfig = {
  id: 'hu-100',
  name: 'HU Cash 100bb',
  stackBb: 100,
  sb: 0.5,
  bb: 1,
  sizing: {
    preflopRaiseFracs: [1],
    maxPreflopRaises: 4,
    postflopBetFracs: [0.33, 0.66, 1],
    postflopRaiseFracs: [1],
    maxPostflopRaises: 3,
  },
};

export const SPOTS: readonly SpotConfig[] = [HU_100];

export function getSpot(id: string): SpotConfig {
  const spot = SPOTS.find((s) => s.id === id);
  assert(spot, `unknown spot: "${id}"`);
  return spot;
}
