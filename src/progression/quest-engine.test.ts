import { describe, it, expect } from 'vitest';
import { createQuestEngine, QuestEngine } from './quest-engine';
import { SimulatedObserver } from './simulated-observer';
import { deserializeEngine } from './index';
import { runTrials, makeTrial } from './test-utils';
import type { EngineState, Trial } from '@/audio/types';

describe('QuestEngine', () => {
  it('converges to a known threshold within ~30 trials', () => {
    const observer = new SimulatedObserver({
      threshold: 0.3,
      slope: 12,
      guessRate: 0.5,
      lapseRate: 0.02,
      seed: 123,
    });
    const engine = createQuestEngine('eq', { guessRate: 0.5, lapseRate: 0.02 });
    const history = runTrials(engine, observer, 'eq', 30);
    const est = engine.estimateThreshold(history);

    expect(est.method).toBe('quest');
    expect(est.trials).toBe(30);
    expect(Math.abs(est.value - 0.3)).toBeLessThan(0.08);
    // with a 2AFC guess rate the psychometric is flat near chance, so the
    // posterior SE at 30 trials is ~0.08-0.1; the key property is that it
    // keeps shrinking with more trials (checked in the next test)
    expect(est.standardError).toBeLessThan(0.12);
    expect(est.confidence).toBeGreaterThan(0.5);
  });

  it('standard error shrinks as trials accumulate', () => {
    const observer = new SimulatedObserver({
      threshold: 0.5,
      slope: 10,
      guessRate: 0.5,
      lapseRate: 0.02,
      seed: 77,
    });
    const engine = createQuestEngine('dynamics', { guessRate: 0.5, lapseRate: 0.02 });

    const early = runTrials(engine, observer, 'dynamics', 8);
    const estEarly = engine.estimateThreshold(early);

    const more = runTrials(engine, observer, 'dynamics', 32, 100, early);
    const estLate = engine.estimateThreshold(more);

    expect(estLate.standardError).toBeLessThan(estEarly.standardError);
    expect(Math.abs(estLate.value - 0.5)).toBeLessThan(0.1);
  });

  it('places the next stimulus near the modal threshold', () => {
    const observer = new SimulatedObserver({
      threshold: 0.25,
      slope: 12,
      guessRate: 0.5,
      lapseRate: 0.02,
      seed: 55,
    });
    const engine = createQuestEngine('eq', { guessRate: 0.5, lapseRate: 0.02 });
    const history = runTrials(engine, observer, 'eq', 25);
    const next = engine.nextDifficulty(history);
    const est = engine.estimateThreshold(history);
    expect(Math.abs((next.level as number) - est.value)).toBeLessThan(0.1);
  });

  it('shouldAdvanceModule once converged', () => {
    const observer = new SimulatedObserver({
      threshold: 0.5,
      slope: 14,
      guessRate: 0.5,
      lapseRate: 0.02,
      seed: 9,
    });
    const engine = createQuestEngine('eq', { guessRate: 0.5, lapseRate: 0.02, convergenceSE: 0.1 });
    const history = runTrials(engine, observer, 'eq', 40);
    const est = engine.estimateThreshold(history);
    expect(est.standardError).toBeLessThanOrEqual(0.1);
    expect(engine.shouldAdvanceModule(history)).toBe(true);
  });

  it('does not advance before enough trials', () => {
    const observer = new SimulatedObserver({
      threshold: 0.5,
      slope: 14,
      guessRate: 0.5,
      lapseRate: 0.02,
      seed: 9,
    });
    const engine = createQuestEngine('eq', { guessRate: 0.5, lapseRate: 0.02 });
    const history = runTrials(engine, observer, 'eq', 5);
    expect(engine.shouldAdvanceModule(history)).toBe(false);
  });

  it('serialization round-trip preserves the posterior exactly', () => {
    const mkObserver = () =>
      new SimulatedObserver({
        threshold: 0.35,
        slope: 12,
        guessRate: 0.5,
        lapseRate: 0.02,
        seed: 31,
      });

    // Branch A: uninterrupted, one observer
    const engineA = createQuestEngine('eq', { guessRate: 0.5, lapseRate: 0.02 });
    const historyA = runTrials(engineA, mkObserver(), 'eq', 30);

    // Branch B: 15 trials, serialize -> JSON -> deserialize, then 15 more.
    // The SAME observer instance continues so the response stream matches branch A.
    const engineB = createQuestEngine('eq', { guessRate: 0.5, lapseRate: 0.02 });
    const observerB = mkObserver();
    const part1 = runTrials(engineB, observerB, 'eq', 15);
    const json = JSON.stringify(engineB.serialize());
    const restored = deserializeEngine(JSON.parse(json) as EngineState);
    const historyB = runTrials(restored, observerB, 'eq', 15, 16, part1);

    const estA = engineA.estimateThreshold(historyA);
    const estB = restored.estimateThreshold(historyB);
    expect(estB.value).toBeCloseTo(estA.value, 10);
    expect(estB.standardError).toBeCloseTo(estA.standardError, 10);
    expect(JSON.parse(JSON.stringify(restored.serialize()))).toEqual(
      JSON.parse(JSON.stringify(engineA.serialize()))
    );
  });

  it('handles empty history with the prior', () => {
    const engine = new QuestEngine('eq');
    const est = engine.estimateThreshold([]);
    expect(est.value).toBeCloseTo(0.5, 1);
    expect(est.standardError).toBeCloseTo(0.3, 1);
    expect(est.trials).toBe(0);
    const d = engine.nextDifficulty([]);
    expect(d.level).toBeGreaterThan(0);
    expect(d.level).toBeLessThan(1);
  });

  it('rebuilds correctly if history shrinks (defensive reset)', () => {
    const observer = new SimulatedObserver({
      threshold: 0.4,
      slope: 12,
      guessRate: 0.5,
      lapseRate: 0.02,
      seed: 64,
    });
    const engine = createQuestEngine('eq', { guessRate: 0.5, lapseRate: 0.02 });
    const full = runTrials(engine, observer, 'eq', 20);
    engine.estimateThreshold(full);
    const short: Trial[] = [makeTrial('eq', 0.5, true, 1)];
    const est = engine.estimateThreshold(short);
    expect(est.trials).toBe(1);
  });
});
