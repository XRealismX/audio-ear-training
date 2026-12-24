/**
 * FSRS engine — Free Spaced Repetition Scheduler (SM-2/FSRS-style) for
 * categorical skills (timbre ID, mix balance, interval naming...).
 *
 * Unlike the threshold engines, FSRS does not adapt stimulus difficulty; it
 * schedules WHEN each item should be reviewed. Each item carries a stability
 * S (days) and difficulty D. Forgetting is modeled as exponential decay of
 * retrievability: R(I) = 0.9^(I / S), so the interval for a desired retention
 * R* is I = S * ln(R*) / ln(0.9). Grades update stability/difficulty:
 *   Again -> S * 0.4 (min 0.1d), short relearn interval
 *   Hard  -> S * 1.2
 *   Good  -> S * 2.2
 *   Easy  -> S * 3.0
 *
 * The engine still conforms to `ProgressionEngine`: `nextDifficulty` returns
 * the most overdue item (with its difficulty mapped to a 0-1 level), and
 * `estimateThreshold` reports retention as the "threshold" with a binomial SE.
 */

import type {
  ProgressionEngine,
  Trial,
  ThresholdEstimate,
  DifficultyParams,
  EngineState,
} from '@/audio/types';
import { cloneEngineState, type SerializedEngine } from './types';

/** Review grades, SM-2 style: 1=Again, 2=Hard, 3=Good, 4=Easy. */
export type ReviewGrade = 1 | 2 | 3 | 4;

export interface FSRSItemState {
  itemId: string;
  stability: number; // days
  difficulty: number; // 1-10
  reps: number;
  lapses: number;
  lastGrade: ReviewGrade | null;
  lastReview: number; // timestamp ms
  lastReviewSeq?: number; // monotonic review counter for deterministic LRU tie-breaking
  intervalDays: number;
  dueDate: number; // timestamp ms
}

export interface FSRSConfig {
  desiredRetention?: number; // default 0.9
  minIntervalDays?: number; // floor for computed intervals
  relearnIntervalDays?: number; // interval after Again (default 10 min)
  minReviewsToAdvance?: number;
  /** Ordered pool of candidate item IDs to introduce before repeating items. */
  itemPool?: readonly string[];
  /** Map a Trial to a review grade. correct=true -> Good(3), false -> Again(1). */
  gradeFromTrial?: (trial: Trial) => ReviewGrade;
}

interface FSRSState extends SerializedEngine {
  engineType: 'fsrs';
  desiredRetention: number;
  minIntervalDays: number;
  relearnIntervalDays: number;
  minReviewsToAdvance: number;
  itemPool: string[];
  items: Record<string, FSRSItemState>;
  processedTrials: number;
  totalReviews: number;
  totalCorrect: number;
}

const DAY_MS = 86400_000;

const DEFAULTS = {
  desiredRetention: 0.9,
  minIntervalDays: 1 / 1440, // 1 minute
  relearnIntervalDays: 10 / 1440, // 10 minutes
  minReviewsToAdvance: 20,
};

const GRADE_STABILITY_FACTOR: Record<ReviewGrade, number> = {
  1: 0.4,
  2: 1.2,
  3: 2.2,
  4: 3.0,
};

const GRADE_DIFFICULTY_DELTA: Record<ReviewGrade, number> = {
  1: 1,
  2: 0.5,
  3: -0.3,
  4: -0.5,
};

function clampDifficulty(d: number): number {
  return Math.min(10, Math.max(1, d));
}

export class FSRSEngine implements ProgressionEngine {
  readonly moduleId: string;
  private state: FSRSState;
  private gradeFromTrial: (trial: Trial) => ReviewGrade;

  constructor(moduleId = 'default', config: FSRSConfig = {}, state?: EngineState) {
    this.moduleId = moduleId;
    this.gradeFromTrial = config.gradeFromTrial ?? ((t) => (t.correct ? 3 : 1));
    if (state && (state as SerializedEngine).engineType === 'fsrs') {
      const existing = state as FSRSState;
      this.state = {
        ...existing,
        moduleId,
        itemPool: Array.isArray(existing.itemPool) ? [...existing.itemPool] : [],
      };
      return;
    }
    this.state = {
      engineType: 'fsrs',
      moduleId,
      desiredRetention: config.desiredRetention ?? DEFAULTS.desiredRetention,
      minIntervalDays: config.minIntervalDays ?? DEFAULTS.minIntervalDays,
      relearnIntervalDays: config.relearnIntervalDays ?? DEFAULTS.relearnIntervalDays,
      minReviewsToAdvance: config.minReviewsToAdvance ?? DEFAULTS.minReviewsToAdvance,
      itemPool: config.itemPool ? [...config.itemPool] : [],
      items: {},
      processedTrials: 0,
      totalReviews: 0,
      totalCorrect: 0,
    };
  }

  // ========================================================================
  // ProgressionEngine interface
  // ========================================================================

  nextDifficulty(history: Trial[]): DifficultyParams {
    this.update(history);
    const now = Date.now();
    const due = this.dueItems(now);
    if (due.length > 0) {
      const item = due[0];
      return {
        level: (item.difficulty - 1) / 9, // map difficulty 1-10 to 0-1
        itemId: item.itemId,
        intervalDays: item.intervalDays,
      };
    }

    const unseenItemId = this.state.itemPool.find((id) => !this.state.items[id]);
    if (unseenItemId) {
      return { level: 0.5, itemId: unseenItemId };
    }

    const item = this.leastRecentlySeenItem();
    if (!item) {
      return { level: 0.5 };
    }
    return {
      level: (item.difficulty - 1) / 9, // map difficulty 1-10 to 0-1
      itemId: item.itemId,
      intervalDays: item.intervalDays,
    };
  }

  estimateThreshold(history: Trial[]): ThresholdEstimate {
    this.update(history);
    const s = this.state;
    const n = s.totalReviews;
    const p = n > 0 ? s.totalCorrect / n : 0;
    const se = n > 0 ? Math.sqrt((p * (1 - p)) / n) : 1;
    return {
      value: p, // retention plays the role of "threshold" here
      standardError: se,
      trials: s.processedTrials,
      confidence: Math.max(0, Math.min(1, n / 30)),
      method: 'fsrs',
    };
  }

  shouldAdvanceModule(history: Trial[]): boolean {
    const est = this.estimateThreshold(history);
    return est.trials >= this.state.minReviewsToAdvance && est.value >= this.state.desiredRetention;
  }

  serialize(): EngineState {
    return cloneEngineState(this.state);
  }

  deserialize(state: EngineState): ProgressionEngine {
    return new FSRSEngine(this.moduleId, {}, state);
  }

  static deserialize(state: EngineState): FSRSEngine {
    const s = state as SerializedEngine;
    return new FSRSEngine(s.moduleId, {}, state);
  }

  // ========================================================================
  // FSRS-specific API
  // ========================================================================

  /** Interval (in days) at which retrievability drops to the desired retention. */
  nextReviewInterval(itemId: string, grade: ReviewGrade): number {
    const item = this.state.items[itemId];
    if (!item) return this.state.minIntervalDays;
    if (grade === 1) return this.state.relearnIntervalDays;
    const newStability = Math.max(0.1, item.stability * GRADE_STABILITY_FACTOR[grade]);
    const interval = (newStability * Math.log(this.state.desiredRetention)) / Math.log(0.9);
    return Math.max(this.state.minIntervalDays, interval);
  }

  /** Record a review and return the updated item state. */
  review(itemId: string, grade: ReviewGrade, now = Date.now()): FSRSItemState {
    const s = this.state;
    let item = s.items[itemId];
    if (!item) {
      item = {
        itemId,
        stability: 1, // 1 day initial stability
        difficulty: 5,
        reps: 0,
        lapses: 0,
        lastGrade: null,
        lastReview: now,
        intervalDays: 0,
        dueDate: now,
      };
      s.items[itemId] = item;
    }

    if (grade === 1) {
      item.lapses++;
      item.reps = 0;
    } else {
      item.reps++;
    }
    item.stability = Math.max(0.1, item.stability * GRADE_STABILITY_FACTOR[grade]);
    item.difficulty = clampDifficulty(item.difficulty + GRADE_DIFFICULTY_DELTA[grade]);
    item.lastGrade = grade;
    item.lastReview = now;
    item.intervalDays = this.nextReviewInterval(itemId, grade);
    item.dueDate = now + item.intervalDays * DAY_MS;
    s.totalReviews++;
    if (grade > 1) s.totalCorrect++;
    item.lastReviewSeq = s.totalReviews;
    return { ...item };
  }

  /** All items sorted by due date (most overdue first). */
  dueItems(now = Date.now()): FSRSItemState[] {
    return Object.values(this.state.items)
      .filter((item) => item.dueDate <= now)
      .sort((a, b) => a.dueDate - b.dueDate)
      .map((item) => ({ ...item }));
  }

  getItem(itemId: string): FSRSItemState | undefined {
    const item = this.state.items[itemId];
    return item ? { ...item } : undefined;
  }

  // ========================================================================
  // Internals
  // ========================================================================

  private update(history: Trial[]): void {
    if (history.length < this.state.processedTrials) {
      const cfg = this.configFromState();
      this.state = new FSRSEngine(this.moduleId, cfg).state;
      this.gradeFromTrial = cfg.gradeFromTrial ?? ((t) => (t.correct ? 3 : 1));
    }
    const newTrials = history.slice(this.state.processedTrials);
    for (const trial of newTrials) {
      const itemId = this.itemIdFromTrial(trial);
      this.review(itemId, this.gradeFromTrial(trial), trial.timestamp || Date.now());
      this.state.processedTrials++;
    }
  }

  private itemIdFromTrial(trial: Trial): string {
    const fromDifficulty = trial.difficulty?.itemId;
    if (typeof fromDifficulty === 'string' && fromDifficulty.length > 0) {
      return fromDifficulty;
    }
    return `item-${trial.seed}`;
  }

  private leastRecentlySeenItem(): FSRSItemState | undefined {
    const items = Object.values(this.state.items);
    if (items.length === 0) return undefined;
    const sorted = items.sort(
      (a, b) =>
        a.lastReview - b.lastReview ||
        (a.lastReviewSeq ?? 0) - (b.lastReviewSeq ?? 0) ||
        a.dueDate - b.dueDate
    );
    return { ...sorted[0] };
  }

  private configFromState(): FSRSConfig {
    const s = this.state;
    return {
      desiredRetention: s.desiredRetention,
      minIntervalDays: s.minIntervalDays,
      relearnIntervalDays: s.relearnIntervalDays,
      minReviewsToAdvance: s.minReviewsToAdvance,
      itemPool: [...s.itemPool],
      gradeFromTrial: this.gradeFromTrial,
    };
  }
}

export function createFSRSEngine(moduleId: string, config?: FSRSConfig): FSRSEngine {
  return new FSRSEngine(moduleId, config);
}
