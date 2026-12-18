/**
 * Diagnostic battery orchestrator.
 *
 * Runs the 9 domain tests in adaptive order (highest information first):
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
  DiagnosticResult,
  EngineState,
  ProgressionEngine,
  ThresholdEstimate,
  TrainingDomain,
  Trial,
  UserResponse,
} from '@/audio/types';
import { createProgressionEngine, deserializeEngine } from '@/progression';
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
  domain: TrainingDomain;
  engine: ProgressionEngine;
  history: Trial[];
  exercise: DiagnosticExercise | null;
  estimate: ThresholdEstimate | null;
  completed: boolean;
  trialCounter: number;
}

export interface DomainProgress {
  domain: TrainingDomain;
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
  domain: TrainingDomain;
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
  currentDomain: TrainingDomain | null;
  domains: SerializedDomainState[];
  trialIdCounter: number;
}

function createEngineFor(spec: DomainTestSpec): ProgressionEngine {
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
        fsrs: { minReviewsToAdvance: spec.minTrials },
      });
    case 'custom':
      return createProgressionEngine('custom', spec.domain);
    default:
      return createProgressionEngine('staircase', spec.domain, {});
  }
}

export class DiagnosticBattery {
  private config: BatteryConfig;
  private states: Map<TrainingDomain, DomainState>;
  private current: TrainingDomain | null = null;
  private trialIdCounter = 0;

  constructor(config: BatteryConfig, serialized?: SerializedBattery) {
    this.config = { seedBase: 1, ...config };
    this.states = new Map();
    for (const spec of DOMAIN_TESTS) {
      this.states.set(spec.domain, {
        domain: spec.domain,
        engine: createEngineFor(spec),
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
  nextDomain(): TrainingDomain | null {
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
  domainUncertainty(domain: TrainingDomain): number {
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

  startDomain(domain: TrainingDomain): void {
    if (this.states.get(domain)!.completed) {
      throw new Error(`Domain ${domain} already completed`);
    }
    this.current = domain;
  }

  currentDomain(): TrainingDomain | null {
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
    } else {
      const correctInterval = Number(st.exercise.correctAnswer);
      const wrongInterval = ((correctInterval + 1) % 3) + 1; // a different interval
      response = { type: 'forced-choice', interval: correct ? correctInterval : wrongInterval };
    }
    return this.recordOutcome(domain, correct, response, st.exercise, reactionTime);
  }

  private recordOutcome(
    domain: TrainingDomain,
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

  isDomainComplete(domain: TrainingDomain): boolean {
    return this.states.get(domain)!.completed;
  }

  isComplete(): boolean {
    return DOMAIN_TESTS.every((s) => this.states.get(s.domain)!.completed);
  }

  getEstimate(domain: TrainingDomain): ThresholdEstimate | null {
    return this.states.get(domain)!.estimate;
  }

  getHistory(domain: TrainingDomain): Trial[] {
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
