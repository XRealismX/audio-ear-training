/**
 * Diagnostic battery orchestrator.
 *
 * Runs the 10 domain tests in adaptive order (highest information first):
 * before each domain block starts, remaining domains are ranked by
 * remaining uncertainty (current SE, normalized) times the domain's
 * information weight, so the least-converged, most foundational domain goes
 * next. Within a domain, the domain's progression engine (QUEST / Staircase /
 * AFC from @progression) picks each trial's difficulty adaptively.
 *
 * The battery is serializable so a diagnostic session can be paused and
 * resumed (IndexedDB persistence).
 */

import type {
  DiagnosticDomain,
  DiagnosticResult,
  EngineState,
  ProgressionEngine,
  ThresholdEstimate,
  Trial,
  UserResponse,
} from '@/audio/types';
import { createProgressionEngine, deserializeEngine, mulberry32 } from '@/progression';
import {
  DOMAIN_TESTS,
  getDomainSpec,
  type DiagnosticExercise,
  type DomainTestSpec,
} from './domain-tests';
import { DOMAIN_TO_MODULES, recommendModules } from './recommendations';

export interface BatteryConfig {
  userId: string;
  calibrationProfileId?: string;
  /** Base seed so exercise generation is deterministic per battery. */
  seedBase?: number;
}

interface DomainState {
  domain: DiagnosticDomain;
  engine: ProgressionEngine;
  history: Trial[];
  exercise: DiagnosticExercise | null;
  estimate: ThresholdEstimate | null;
  completed: boolean;
  trialCounter: number;
}

export interface DomainProgress {
  domain: DiagnosticDomain;
  name: string;
  status: 'pending' | 'current' | 'complete';
  trials: number;
  estimate: ThresholdEstimate | null;
}

export interface BatteryProgress {
  total: number;
  completed: number;
  percent: number;
  domains: DomainProgress[];
}

export interface SubmitResult {
  correct: boolean;
  domainComplete: boolean;
  trial: Trial;
  estimate: ThresholdEstimate | null;
}

interface SerializedDomainState {
  domain: DiagnosticDomain;
  engineState: EngineState;
  history: Trial[];
  exercise: DiagnosticExercise | null;
  estimate: ThresholdEstimate | null;
  completed: boolean;
  trialCounter: number;
}

export interface SerializedBattery {
  version: 1;
  config: BatteryConfig;
  currentDomain: DiagnosticDomain | null;
  domains: SerializedDomainState[];
  trialIdCounter: number;
}

function shuffleInPlace<T>(items: T[], rng: () => number): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

/**
 * Deterministically shuffle a category-prefixed item pool round by round so
 * consecutive sessions vary their starting stem while every round visits
 * each category once before any stem repeats.
 */
function buildInterleavedPool(rawPool: readonly string[] | undefined, seed: number): string[] {
  if (!rawPool || rawPool.length === 0) return [];
  const rng = mulberry32(seed ^ 0x50c1d);
  const groups = new Map<string, string[]>();
  for (const itemId of rawPool) {
    const separator = itemId.indexOf(':');
    const key = separator >= 0 ? itemId.slice(0, separator) : itemId;
    const bucket = groups.get(key) ?? [];
    bucket.push(itemId);
    groups.set(key, bucket);
  }
  const buckets = [...groups.values()].map((items) => shuffleInPlace([...items], rng));
  const maxLen = Math.max(...buckets.map((items) => items.length));
  const pool: string[] = [];
  for (let slot = 0; slot < maxLen; slot++) {
    const active = buckets.filter((items) => slot < items.length);
    shuffleInPlace(active, rng);
    for (const bucket of active) {
      pool.push(bucket[slot]);
    }
  }
  return pool;
}

function createEngineFor(spec: DomainTestSpec, seedBase: number): ProgressionEngine {
  switch (spec.engineType) {
    case 'quest':
      return createProgressionEngine('quest', spec.domain, {
        quest: {
          guessRate: spec.guessRate,
          lapseRate: 0.02,
          convergenceSE: spec.convergenceSE,
          minTrialsToAdvance: spec.minTrials,
        },
      });
    case 'staircase':
      return createProgressionEngine('staircase', spec.domain, {
        staircase: {
          convergenceSE: spec.convergenceSE,
          minReversalsToAdvance: 4,
        },
      });
    case 'afc':
      return createProgressionEngine('afc', spec.domain, {
        afc: {
          nAFC: 3,
          lapseRate: 0.02,
          windowSize: 6,
          convergenceSE: spec.convergenceSE,
          minTrialsToAdvance: spec.minTrials,
        },
      });
    case 'fsrs':
      return createProgressionEngine('fsrs', spec.domain, {
        fsrs: {
          minReviewsToAdvance: spec.minTrials,
          itemPool: buildInterleavedPool(spec.itemPool, seedBase),
        },
      });
    case 'custom':
      return createProgressionEngine('custom', spec.domain);
    default:
      return createProgressionEngine('staircase', spec.domain, {});
  }
}

export class DiagnosticBattery {
  private config: BatteryConfig;
  private states: Map<DiagnosticDomain, DomainState>;
  private current: DiagnosticDomain | null = null;
  private trialIdCounter = 0;

  constructor(config: BatteryConfig, serialized?: SerializedBattery) {
    this.config = { seedBase: 1, ...config };
    this.states = new Map();
    const seedBase = this.config.seedBase ?? 1;
    for (const spec of DOMAIN_TESTS) {
      this.states.set(spec.domain, {
        domain: spec.domain,
        engine: createEngineFor(spec, seedBase),
        history: [],
        exercise: null,
        estimate: null,
        completed: false,
        trialCounter: 0,
      });
    }
    if (serialized) this.load(serialized);
  }

  // ========================================================================
  // Orchestration
  // ========================================================================

  /** All domain specs, in default (information) order. */
  get specs(): DomainTestSpec[] {
    return DOMAIN_TESTS;
  }

  /**
   * Pick the next domain to test: unfinished domains ranked by remaining
   * uncertainty x information gain, highest first. Unstarted domains count as
   * fully uncertain (normalized SE = 1); started ones scale by SE/initialSE.
   */
  nextDomain(): DiagnosticDomain | null {
    const remaining = DOMAIN_TESTS.filter((s) => !this.states.get(s.domain)!.completed);
    if (remaining.length === 0) return null;
    const scored = remaining.map((spec) => {
      const st = this.states.get(spec.domain)!;
      const initialSE = this.initialSE(spec);
      const se =
        st.trialCounter === 0
          ? initialSE
          : (st.estimate?.standardError ?? this.engineEstimate(st).standardError);
      const normalized = initialSE > 0 ? Math.min(1, se / initialSE) : 1;
      return { spec, score: normalized * spec.informationGain };
    });
    scored.sort(
      (a, b) => b.score - a.score || DOMAIN_TESTS.indexOf(a.spec) - DOMAIN_TESTS.indexOf(b.spec)
    );
    return scored[0].spec.domain;
  }

  private initialSE(spec: DomainTestSpec): number {
    // Uncertainty before any trials: engines report prior-level SE on empty history
    return this.states.get(spec.domain)!.engine.estimateThreshold([]).standardError;
  }

  /**
   * Normalized remaining uncertainty for a domain (1 = unstarted, shrinking
   * toward 0 as the engine converges). Public so callers/tests can inspect
   * the adaptive ordering rationale.
   */
  domainUncertainty(domain: DiagnosticDomain): number {
    const spec = getDomainSpec(domain);
    const st = this.states.get(domain)!;
    const initialSE = this.initialSE(spec);
    const se =
      st.trialCounter === 0
        ? initialSE
        : (st.estimate?.standardError ?? this.engineEstimate(st).standardError);
    return initialSE > 0 ? Math.min(1, se / initialSE) : 1;
  }

  private engineEstimate(st: DomainState): ThresholdEstimate {
    return st.engine.estimateThreshold(st.history);
  }

  startDomain(domain: DiagnosticDomain): void {
    if (this.states.get(domain)!.completed) {
      throw new Error(`Domain ${domain} already completed`);
    }
    this.current = domain;
  }

  currentDomain(): DiagnosticDomain | null {
    if (this.current) return this.current;
    return this.nextDomain();
  }

  /** Generate the next exercise for the current domain (auto-starts one). */
  nextExercise(): DiagnosticExercise {
    const domain = this.currentDomain();
    if (!domain) throw new Error('Diagnostic battery is complete');
    const spec = getDomainSpec(domain);
    const st = this.states.get(domain)!;
    const difficulty = st.engine.nextDifficulty(st.history);
    const level = typeof difficulty.level === 'number' ? difficulty.level : 0.5;
    const seed = (this.config.seedBase ?? 1) + DOMAIN_TESTS.indexOf(spec) * 10000 + st.trialCounter;
    const exercise = spec.generateExercise(level, seed, difficulty);
    st.exercise = exercise;
    return exercise;
  }

  /** Submit a user response for the current exercise. */
  submitResponse(response: UserResponse): SubmitResult {
    const domain = this.currentDomain();
    if (!domain) throw new Error('Diagnostic battery is complete');
    const st = this.states.get(domain)!;
    const spec = getDomainSpec(domain);
    if (!st.exercise) throw new Error('No current exercise — call nextExercise() first');

    const correct = spec.checkResponse(st.exercise, response);
    return this.recordOutcome(domain, correct, response, st.exercise);
  }

  /**
   * Record an outcome directly (used by simulated observers in tests).
   * Synthesizes a response consistent with `correct`.
   */
  submitOutcome(correct: boolean, reactionTime = 1200): SubmitResult {
    const domain = this.currentDomain();
    if (!domain) throw new Error('Diagnostic battery is complete');
    const st = this.states.get(domain)!;
    const spec = getDomainSpec(domain);
    if (!st.exercise) throw new Error('No current exercise — call nextExercise() first');

    let response: UserResponse;
    if (spec.interactionMode === 'ab') {
      const other = st.exercise.correctAnswer === 'A' ? 'B' : 'A';
      response = {
        type: 'ab-choice',
        choice: correct ? (st.exercise.correctAnswer as 'A' | 'B') : other,
      };
    } else if (spec.interactionMode === 'afc4') {
      const correctIndex = Number(st.exercise.correctAnswer) - 1;
      const optionCount = st.exercise.options?.length ?? 4;
      const wrongIndex = (correctIndex + 1) % optionCount;
      response = {
        type: 'multiple-choice',
        index: correct ? correctIndex : wrongIndex,
      };
    } else {
      const correctInterval = Number(st.exercise.correctAnswer);
      const wrongInterval = ((correctInterval + 1) % 3) + 1; // a different interval
      response = { type: 'forced-choice', interval: correct ? correctInterval : wrongInterval };
    }
    return this.recordOutcome(domain, correct, response, st.exercise, reactionTime);
  }

  private recordOutcome(
    domain: DiagnosticDomain,
    correct: boolean,
    response: UserResponse,
    exercise: DiagnosticExercise,
    reactionTime = 1200
  ): SubmitResult {
    const st = this.states.get(domain)!;
    const spec = getDomainSpec(domain);
    this.trialIdCounter++;
    const trial: Trial = {
      id: this.trialIdCounter,
      timestamp: Date.now(),
      moduleId: domain,
      seed: exercise.seed,
      difficulty: { level: exercise.level, ...exercise.stimulus },
      response,
      correct,
      reactionTime,
      difficultyLevel: exercise.level,
    };
    st.history.push(trial);
    st.trialCounter++;
    st.exercise = null;

    // Completion: engine converged, or hit the trial cap (always complete then)
    const estimate = st.engine.estimateThreshold(st.history);
    const converged =
      st.trialCounter >= spec.minTrials &&
      (st.engine.shouldAdvanceModule(st.history) ||
        estimate.standardError <= spec.convergenceSE ||
        st.trialCounter >= spec.maxTrials);
    if (converged) {
      st.completed = true;
      st.estimate = estimate;
      if (this.current === domain) {
        this.current = this.nextDomain();
      }
    }
    return {
      correct,
      domainComplete: st.completed,
      trial,
      estimate: st.estimate,
    };
  }

  // ========================================================================
  // Status & results
  // ========================================================================

  isDomainComplete(domain: DiagnosticDomain): boolean {
    return this.states.get(domain)!.completed;
  }

  isComplete(): boolean {
    return DOMAIN_TESTS.every((s) => this.states.get(s.domain)!.completed);
  }

  getEstimate(domain: DiagnosticDomain): ThresholdEstimate | null {
    return this.states.get(domain)!.estimate;
  }

  getHistory(domain: DiagnosticDomain): Trial[] {
    return [...this.states.get(domain)!.history];
  }

  progress(): BatteryProgress {
    const domains: DomainProgress[] = DOMAIN_TESTS.map((spec) => {
      const st = this.states.get(spec.domain)!;
      return {
        domain: spec.domain,
        name: spec.name,
        status: st.completed
          ? 'complete'
          : this.currentDomain() === spec.domain
            ? 'current'
            : 'pending',
        trials: st.trialCounter,
        estimate: st.estimate,
      };
    });
    const completed = domains.filter((d) => d.status === 'complete').length;
    return {
      total: domains.length,
      completed,
      percent: Math.round((completed / domains.length) * 100),
      domains,
    };
  }

  /** Build the final DiagnosticResult once the battery is complete. */
  buildResult(): DiagnosticResult {
    const thresholds: Record<string, ThresholdEstimate> = {};
    for (const spec of DOMAIN_TESTS) {
      const st = this.states.get(spec.domain)!;
      thresholds[spec.domain] = st.estimate ?? st.engine.estimateThreshold(st.history);
    }
    const recommendedModules = recommendModules(thresholds);

    // Estimated minutes to run the recommended introductory blocks
    const recommendedDomains = new Set(recommendedModules.map((r) => r.moduleId));
    const estimatedSessionTime = Math.max(
      10,
      DOMAIN_TESTS.filter((s) => {
        // Include a domain's minutes if any of its modules is recommended.
        return DOMAIN_TO_MODULES[s.domain].some((moduleId) => recommendedDomains.has(moduleId));
      }).reduce((sum, s) => sum + s.estimatedMinutes, 0)
    );

    return {
      userId: this.config.userId,
      completedAt: Date.now(),
      calibrationProfileId: this.config.calibrationProfileId ?? '',
      thresholds,
      recommendedModules,
      estimatedSessionTime,
    };
  }

  // ========================================================================
  // Serialization
  // ========================================================================

  serialize(): SerializedBattery {
    return {
      version: 1,
      config: this.config,
      currentDomain: this.current,
      trialIdCounter: this.trialIdCounter,
      domains: DOMAIN_TESTS.map((spec) => {
        const st = this.states.get(spec.domain)!;
        return {
          domain: spec.domain,
          engineState: st.engine.serialize(),
          history: st.history,
          exercise: st.exercise,
          estimate: st.estimate,
          completed: st.completed,
          trialCounter: st.trialCounter,
        };
      }),
    };
  }

  private load(s: SerializedBattery): void {
    this.trialIdCounter = s.trialIdCounter;
    for (const ds of s.domains) {
      const st = this.states.get(ds.domain);
      if (!st) continue;
      st.engine = deserializeEngine(ds.engineState);
      st.history = ds.history;
      st.exercise = ds.exercise;
      st.estimate = ds.estimate;
      st.completed = ds.completed;
      st.trialCounter = ds.trialCounter;
    }
    this.current = s.currentDomain;
  }

  static deserialize(s: SerializedBattery): DiagnosticBattery {
    return new DiagnosticBattery(s.config, s);
  }
}
