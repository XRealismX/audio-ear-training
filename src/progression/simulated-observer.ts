/**
 * Simulated observer — test harness for the progression engines.
 *
 * A configurable virtual listener with a known true threshold, psychometric
 * slope and lapse rate. Given a stimulus level it samples a binary response
 * from the psychometric function, using a seeded RNG so experiments are
 * exactly reproducible.
 */

import { probabilityCorrect, type PsychometricParams } from './psychometric';
import { mulberry32, type Rng } from './rng';

export interface SimulatedObserverConfig {
  /** True threshold: level at which F = 0.5 (higher level = harder). */
  threshold: number;
  /** Psychometric slope (steepness). */
  slope: number;
  /** Guess rate: 0 for detection, 0.5 for 2AFC, 1/3 for 3AFC. */
  guessRate?: number;
  /** Lapse rate. */
  lapseRate?: number;
  /** RNG seed for reproducibility. */
  seed?: number;
}

export class SimulatedObserver {
  readonly params: PsychometricParams;
  private rng: Rng;

  constructor(config: SimulatedObserverConfig) {
    this.params = {
      threshold: config.threshold,
      slope: config.slope,
      guessRate: config.guessRate ?? 0,
      lapseRate: config.lapseRate ?? 0.02,
    };
    this.rng = mulberry32(config.seed ?? 42);
  }

  /** Theoretical P(correct) at a given level. */
  probabilityCorrect(level: number): number {
    return probabilityCorrect(level, this.params);
  }

  /** Sample a binary response for a stimulus at `level`. */
  respond(level: number): boolean {
    return this.rng() < this.probabilityCorrect(level);
  }

  /**
   * Sample an n-AFC response: returns true if the observer "got it right".
   * Convenience wrapper that sets the guess rate from n before responding.
   */
  respondAFC(level: number, nAFC: 2 | 3): boolean {
    return (
      this.rng() <
      probabilityCorrect(level, {
        ...this.params,
        guessRate: 1 / nAFC,
      })
    );
  }
}
