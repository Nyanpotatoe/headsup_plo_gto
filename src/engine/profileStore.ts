import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { PARAM_IDS, PRESET_PROFILES, PROFILE_PARAMS } from './types';
import type { Archetype, OpponentProfile, ParamId, Seat } from './types';

export interface OpponentState {
  profile: OpponentProfile;
  /** The exploiting seat: hero's seat. The opponent plays the other one. */
  heroSeat: Seat;
  setProfile: (profile: OpponentProfile) => void;
  /** Values are clamped to the parameter's range. */
  setParam: (id: ParamId, value: number) => void;
  /** Restores the preset of `archetype` (default: the current archetype). */
  resetToPreset: (archetype?: Archetype) => void;
  setHeroSeat: (seat: Seat) => void;
}

/** True when any parameter differs from the preset of the profile's archetype. */
export const isCustomised = (p: OpponentProfile): boolean =>
  PARAM_IDS.some((id) => p.params[id] !== PRESET_PROFILES[p.archetype].params[id]);

const clamp = (id: ParamId, v: number): number => {
  const def = PROFILE_PARAMS.find((d) => d.id === id);
  return def ? Math.min(def.max, Math.max(def.min, v)) : v;
};

export const useOpponentStore = create<OpponentState>()(
  persist(
    (set, get) => ({
      profile: PRESET_PROFILES.tag,
      heroSeat: 'BB',
      setProfile: (profile) => set({ profile }),
      setParam: (id, value) =>
        set({
          profile: {
            ...get().profile,
            params: { ...get().profile.params, [id]: clamp(id, value) },
          },
        }),
      resetToPreset: (archetype) =>
        set({ profile: PRESET_PROFILES[archetype ?? get().profile.archetype] }),
      setHeroSeat: (heroSeat) => set({ heroSeat }),
    }),
    { name: 'hupl:opponent:v1' },
  ),
);
