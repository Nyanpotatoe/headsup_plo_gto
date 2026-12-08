/* Handles on the motion classes of theme.css. */
import type { CSSProperties } from 'react';

export type CardMotion = 'deal' | 'flip';

export const motionClass = (motion: CardMotion): string => `motion-${motion}`;

/** A delay in multiples of the current motion duration, so that speed settings scale it too. */
export const motionDelay = (units: number): CSSProperties => ({
  animationDelay: `calc(var(--motion, 0ms) * ${Math.round(units * 100) / 100})`,
});
