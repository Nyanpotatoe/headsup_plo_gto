/* Optional extensions to the `SolutionProvider` contract. Providers may ignore all of them. */
import type { Hand, MatrixSelection, Player } from '@/core';
import type { HandFilterSpec } from './filter';
import type {
  ActionPath,
  HandStrategy,
  MatrixStats,
  NodeStrategy,
  SolutionProvider,
  StrategyQuery,
} from './types';

export interface RequestOptions {
  /** A newer request on the same channel supersedes this one, which then rejects. */
  channel?: string;
  /**
   * Practice: the hero's hand. The engine keeps its reach through the hero's actions so it can still be
   * graded after a mistake (SPEC_D 0). Study never sets it.
   */
  pinHand?: Hand;
}

export interface FilteredStrategyQuery extends StrategyQuery, RequestOptions {
  /** Applied where the hands are computed, so prefer it to `handFilter`. */
  filterSpec?: HandFilterSpec;
}

/** What an engine answer says about how far its numbers can be trusted (see `NodeStrategy`). */
export interface AnswerNote {
  quality: 0 | 1 | 2;
  seRoot: number;
  /** EV of the hand's suit-equivalent class per action; steadier than the hand's own when approximate. */
  groupEvs: readonly number[];
}

/** Any `SolutionProvider` is assignable to this, so callers can always pass the extras. */
export interface RequestAwareProvider extends SolutionProvider {
  /** Without this the caller has to apply `filterSpec` itself. */
  readonly supportsFilterSpec?: boolean;
  getStrategy(
    spotId: string,
    path: ActionPath,
    query?: FilteredStrategyQuery,
  ): Promise<NodeStrategy>;
  getMatrix(
    spotId: string,
    path: ActionPath,
    selection: MatrixSelection,
    options?: RequestOptions,
  ): Promise<MatrixStats>;
  getHandStrategy(
    spotId: string,
    path: ActionPath,
    hand: Hand,
    options?: RequestOptions,
  ): Promise<HandStrategy | null>;
  getRange(
    spotId: string,
    path: ActionPath,
    player: Player,
    options?: RequestOptions,
  ): Promise<readonly { hand: Hand; weight: number }[]>;
  /** Supersedes whatever is outstanding on `channel`. */
  cancel?(channel: string): void;
  /** The note on an answer already fetched with `getHandStrategy`; undefined if there is none. */
  noteFor?(spotId: string, path: ActionPath, hand: Hand): AnswerNote | undefined;
  /** Cancels the engine jobs started without a channel (Practice): the hand they served was abandoned. */
  abandon?(): void;
  /** Calls `listener` when answers already given may have changed (new opponent, EVs arrived). */
  subscribe?(listener: () => void): () => void;
}
