import { describe, it, expect } from 'vitest';
import { createAFCEngine, AFCEngine, AFC_TARGET_PERFORMANCE } from './afc-engine';
import { SimulatedObserver } from './simulated-observer';
import { deserializeEngine } from './index';
import { runTrials } from './test-utils';
import type { EngineState } from './types';

describe('AFCEngine', () => {
  it('exposes the ticket-specified target performance levels', () => {
    expect(AFC_TARGET_PERFORMANCE[2]).toBeCloseTo(0.75, 10);
    expect(AFC_TARGET_PERFORMANCE[3]).toBeCloseTo(0.58, 10);
  });

  it('2AFC: MLE recovers a known threshold', () => {
    const observer = new SimulatedObserver({
      threshold: 0.4,
      slope: 12,
      guessRate: 0.5,
      lapseRate: 0.02,
      seed: 314,
    });
    const engine = createAFCEngine('eq', { nAFC: 2 });
    const history = runTrials(engine, observer, 'eq', 60);
    const est = engine.estimateThreshold(history);

    expect(est.method).toBe('afc');
    expect(est.trials).toBe(60);
    expect(Math.abs(est.value - 0.4)).toBeLessThan(0.08);
    expect(est.standardError).toBeLessThan(0.1);
    expect(est.standardError).toBeGreaterThan(0);
  });

  it('3AFC: MLE recovers a known threshold', () => {
    const observer = new SimulatedObserver({
      threshold: 0.65,
      slope: 10,
      guessRate: 1 / 3,
      lapseRate: 0.02,
      seed: 271,
    });
    const engine = createAFCEngine('timbre', { nAFC: 3 });
    const history = runTrials(engine, observer, 'timbre', 80);
    const est = engine.estimateThreshold(history);

    expect(Math.abs(est.value - 0.65)).toBeLessThan(0.1);
  });

  it('hovers near the target performance once adapted', () => {
    const observer = new SimulatedObserver({
      threshold: 0.5,
      slope: 12,
      guessRate: 0.5,
      lapseRate: 0.02,
      seed: 99,
    });
    const engine = createAFCEngine('eq', { nAFC: 2 });
    const history = runTrials(engine, observer, 'eq', 60);
    const last20 = history.slice(-20);
    const pCorrect = last20.filter((t) => t.correct).length / last20.length;
    // Should sit near the 75% target (allowing sampling noise)
    expect(pCorrect).toBeGreaterThan(0.55);
    expect(pCorrect).toBeLessThan(0.95);
  });

  it('includes nAFC in nextDifficulty output', () => {
    const engine = createAFCEngine('eq', { nAFC: 3 });
    const d = engine.nextDifficulty([]);
    expect(d.nAFC).toBe(3);
    expect(typeof d.level).toBe('number');
  });

  it('shouldAdvanceModule after enough converged trials', () => {
    const observer = new SimulatedObserver({
      threshold: 0.5,
      slope: 14,
      guessRate: 0.5,
      lapseRate: 0.02,
      seed: 8,
    });
    const engine = createAFCEngine('eq', { nAFC: 2, minTrialsToAdvance: 30 });
    const history = runTrials(engine, observer, 'eq', 60);
    expect(engine.shouldAdvanceModule(history)).toBe(true);
  });

  it('serialization round-trip preserves AFC state', () => {
    const mk = () =>
      new SimulatedObserver({
        threshold: 0.45,
        slope: 12,
        guessRate: 0.5,
        lapseRate: 0.02,
        seed: 515,
      });
    const engineA = createAFCEngine('eq', { nAFC: 2 });
    const hA = runTrials(engineA, mk(), 'eq', 50);

    const engineB = createAFCEngine('eq', { nAFC: 2 });
    const observerB = mk();
    const p1 = runTrials(engineB, observerB, 'eq', 25);
    const restored = deserializeEngine(
      JSON.parse(JSON.stringify(engineB.serialize())) as EngineState
    );
    const hB = runTrials(restored, observerB, 'eq', 25, 26, p1);

    expect(JSON.parse(JSON.stringify(restored.serialize()))).toEqual(
      JSON.parse(JSON.stringify(engineA.serialize()))
    );
    expect(restored.estimateThreshold(hB).value).toBeCloseTo(
      engineA.estimateThreshold(hA).value,
      10
    );
  });

  it('works with no history (falls back to running estimate)', () => {
    const engine = new AFCEngine('eq', { nAFC: 2 });
    const est = engine.estimateThreshold([]);
    expect(est.trials).toBe(0);
    expect(est.method).toBe('afc');
    const d = engine.nextDifficulty([]);
    expect(d.level).toBeGreaterThan(0);
  });
});
