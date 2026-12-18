/**
 * Shared helpers for progression engine tests.
 */

import type { ProgressionEngine, Trial } from '@/audio/types';
import type { SimulatedObserver } from './simulated-observer';

let trialIdCounter = 0;

export function makeTrial(moduleId: string, level: number, correct: boolean, seed: number): Trial {
  trialIdCounter++;
  return {
    id: trialIdCounter,
    // timestamp derived from seed so parallel test branches with the same
    // seeds produce identical trial records
    timestamp: 1700000000000 + seed * 1000,
    moduleId,
    seed,
    difficulty: { level },
    response: { type: 'forced-choice', interval: correct ? 1 : 2 },
    correct,
    reactionTime: 800 + (seed % 400),
    difficultyLevel: level,
  };
}

/**
 * Run `n` trials against an engine + simulated observer, feeding the growing
 * history back into the engine each time (the real training loop pattern).
 * Pass `initialHistory` to continue a session from an existing trial history.
 */
export function runTrials(
  engine: ProgressionEngine,
  observer: SimulatedObserver,
  moduleId: string,
  n: number,
  seedStart = 1,
  initialHistory: Trial[] = []
): Trial[] {
  const history: Trial[] = [...initialHistory];
  for (let i = 0; i < n; i++) {
    const difficulty = engine.nextDifficulty(history);
    const level = typeof difficulty.level === 'number' ? difficulty.level : 0.5;
    const correct = observer.respond(level);
    history.push(makeTrial(moduleId, level, correct, seedStart + i));
  }
  return history;
}
