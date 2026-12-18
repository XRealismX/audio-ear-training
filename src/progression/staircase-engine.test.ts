import { describe, it, expect } from 'vitest';
import { createStaircaseEngine, StaircaseEngine } from './staircase-engine';
import { SimulatedObserver } from './simulated-observer';
import { deserializeEngine } from './index';
import { runTrials } from './test-utils';
import type { EngineState, SerializedEngine } from './types';

// Staircase targets the 50% correct point, so the observer uses guessRate 0
// (detection-style) so that the 50% point coincides with the true threshold.
describe('StaircaseEngine', () => {
  it('converges to the ~50% correct point (known threshold)', () => {
    const observer = new SimulatedObserver({
      threshold: 0.6,
      slope: 12,
      guessRate: 0,
      lapseRate: 0.02,
      seed: 202,
    });
    const engine = createStaircaseEngine('level');
    const history = runTrials(engine, observer, 'level', 60);
    const est = engine.estimateThreshold(history);

    expect(est.method).toBe('staircase');
    expect(est.trials).toBe(60);
    expect(Math.abs(est.value - 0.6)).toBeLessThan(0.08);
  });

  it('estimates threshold from reversal levels with decreasing SE', () => {
    const observer = new SimulatedObserver({
      threshold: 0.35,
      slope: 10,
      guessRate: 0,
      lapseRate: 0.02,
      seed: 88,
    });
    const engine = createStaircaseEngine('spatial');
    const h30 = runTrials(engine, observer, 'spatial', 30);
    const est30 = engine.estimateThreshold(h30);
    const h70 = runTrials(engine, observer, 'spatial', 40, 100);
    const est70 = engine.estimateThreshold([...h30, ...h70]);

    expect(Math.abs(est70.value - 0.35)).toBeLessThan(0.08);
    expect(est70.standardError).toBeLessThanOrEqual(est30.standardError + 1e-9);
  });

  it('shrinks the step size after reversals', () => {
    const observer = new SimulatedObserver({
      threshold: 0.5,
      slope: 10,
      guessRate: 0,
      lapseRate: 0.02,
      seed: 5,
    });
    const engine = createStaircaseEngine('eq');
    runTrials(engine, observer, 'eq', 50);
    const state = engine.serialize() as SerializedEngine & {
      step: number;
      initialStep: number;
      reversalLevels: number[];
    };
    expect(state.step).toBeLessThan(state.initialStep);
    expect(state.reversalLevels.length).toBeGreaterThanOrEqual(4);
  });

  it('shouldAdvanceModule after enough reversals with tight SE', () => {
    const observer = new SimulatedObserver({
      threshold: 0.5,
      slope: 14,
      guessRate: 0,
      lapseRate: 0.02,
      seed: 17,
    });
    const engine = createStaircaseEngine('dynamics');
    const history = runTrials(engine, observer, 'dynamics', 80);
    expect(engine.shouldAdvanceModule(history)).toBe(true);
  });

  it('nextDifficulty stays within [0,1]', () => {
    const observer = new SimulatedObserver({
      threshold: 0.95,
      slope: 8,
      guessRate: 0,
      lapseRate: 0.02,
      seed: 3,
    });
    const engine = createStaircaseEngine('eq');
    const history = runTrials(engine, observer, 'eq', 30);
    for (const d of [engine.nextDifficulty(history)]) {
      expect(d.level).toBeGreaterThanOrEqual(0);
      expect(d.level).toBeLessThanOrEqual(1);
    }
  });

  it('serialization round-trip preserves staircase state', () => {
    const mk = () =>
      new SimulatedObserver({
        threshold: 0.45,
        slope: 12,
        guessRate: 0,
        lapseRate: 0.02,
        seed: 41,
      });
    const engineA = createStaircaseEngine('eq');
    const hA = runTrials(engineA, mk(), 'eq', 40);

    const engineB = createStaircaseEngine('eq');
    const observerB = mk();
    const p1 = runTrials(engineB, observerB, 'eq', 20);
    const restored = deserializeEngine(
      JSON.parse(JSON.stringify(engineB.serialize())) as EngineState
    );
    const hB = runTrials(restored, observerB, 'eq', 20, 21, p1);

    expect(JSON.parse(JSON.stringify(restored.serialize()))).toEqual(
      JSON.parse(JSON.stringify(engineA.serialize()))
    );
    const estA = engineA.estimateThreshold(hA);
    const estB = restored.estimateThreshold(hB);
    expect(estB.value).toBeCloseTo(estA.value, 10);
  });

  it('starts at the prior level with no history', () => {
    const engine = new StaircaseEngine('eq');
    expect(engine.nextDifficulty([]).level).toBeCloseTo(0.5, 5);
    const est = engine.estimateThreshold([]);
    expect(est.trials).toBe(0);
    expect(est.method).toBe('staircase');
  });
});
