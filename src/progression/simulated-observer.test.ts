import { describe, it, expect } from 'vitest';
import { SimulatedObserver } from './simulated-observer';
import { probabilityCorrect, fitLogisticMLE, logisticF } from './psychometric';

describe('SimulatedObserver', () => {
  it('is deterministic for a given seed', () => {
    const a = new SimulatedObserver({ threshold: 0.4, slope: 10, guessRate: 0.5, seed: 7 });
    const b = new SimulatedObserver({ threshold: 0.4, slope: 10, guessRate: 0.5, seed: 7 });
    const levels = [0.2, 0.3, 0.4, 0.5, 0.6, 0.35, 0.45, 0.55, 0.25, 0.65];
    const seqA = levels.map((l) => a.respond(l));
    const seqB = levels.map((l) => b.respond(l));
    expect(seqA).toEqual(seqB);
  });

  it('produces different sequences for different seeds', () => {
    const a = new SimulatedObserver({ threshold: 0.4, slope: 10, guessRate: 0.5, seed: 1 });
    const b = new SimulatedObserver({ threshold: 0.4, slope: 10, guessRate: 0.5, seed: 999 });
    const levels = Array.from({ length: 30 }, (_, i) => 0.1 + (i / 30) * 0.8);
    const seqA = levels.map((l) => a.respond(l));
    const seqB = levels.map((l) => b.respond(l));
    expect(seqA).not.toEqual(seqB);
  });

  it('has a monotonically decreasing psychometric function in level', () => {
    const obs = new SimulatedObserver({
      threshold: 0.5,
      slope: 8,
      guessRate: 0,
      lapseRate: 0.02,
      seed: 3,
    });
    let prev = Infinity;
    for (let x = 0; x <= 1; x += 0.05) {
      const p = obs.probabilityCorrect(x);
      expect(p).toBeLessThanOrEqual(prev + 1e-12);
      prev = p;
    }
  });

  it('passes through guess + (1-guess-lapse)/2 at the true threshold', () => {
    const guess = 0.5;
    const lapse = 0.02;
    const obs = new SimulatedObserver({
      threshold: 0.35,
      slope: 12,
      guessRate: guess,
      lapseRate: lapse,
      seed: 5,
    });
    expect(obs.probabilityCorrect(0.35)).toBeCloseTo(guess + (1 - guess - lapse) * 0.5, 10);
  });

  it('empirical response rate matches the psychometric function', () => {
    const obs = new SimulatedObserver({
      threshold: 0.5,
      slope: 10,
      guessRate: 0,
      lapseRate: 0,
      seed: 11,
    });
    const level = 0.5;
    let correct = 0;
    const n = 4000;
    for (let i = 0; i < n; i++) {
      if (obs.respond(level)) correct++;
    }
    const empirical = correct / n;
    expect(empirical).toBeCloseTo(0.5, 1); // at threshold, F = 0.5
  });
});

describe('psychometric utilities', () => {
  it('logisticF is 0.5 at the threshold and decays symmetrically', () => {
    expect(logisticF(0.4, 0.4, 10)).toBeCloseTo(0.5, 12);
    expect(logisticF(0.5, 0.4, 10)).toBeCloseTo(1 - logisticF(0.3, 0.4, 10), 12);
    expect(logisticF(0.0, 0.4, 10)).toBeGreaterThan(0.95);
    expect(logisticF(1.0, 0.4, 10)).toBeLessThan(0.05);
  });

  it('probabilityCorrect folds in guess and lapse rates', () => {
    const p = probabilityCorrect(0.3, {
      threshold: 0.3,
      slope: 10,
      guessRate: 0.5,
      lapseRate: 0.02,
    });
    expect(p).toBeCloseTo(0.5 + 0.48 * 0.5, 10);
  });

  it('fitLogisticMLE recovers a known threshold from simulated data', () => {
    const obs = new SimulatedObserver({
      threshold: 0.45,
      slope: 12,
      guessRate: 0,
      lapseRate: 0,
      seed: 21,
    });
    const trials: { level: number; correct: boolean }[] = [];
    for (let i = 0; i < 400; i++) {
      const level = 0.1 + (i / 400) * 0.8;
      trials.push({ level, correct: obs.respond(level) });
    }
    const fit = fitLogisticMLE(trials, 0, 0);
    expect(Math.abs(fit.threshold - 0.45)).toBeLessThan(0.05);
    expect(fit.thresholdSE).toBeLessThan(0.05);
    expect(fit.thresholdSE).toBeGreaterThan(0);
  });
});
