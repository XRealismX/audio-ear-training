import { describe, it, expect } from 'vitest';
import { DiagnosticBattery, type SerializedBattery } from './battery';
import { DOMAIN_TESTS, getDomainSpec } from './domain-tests';
import { SimulatedObserver } from '@/progression/simulated-observer';
import type { DiagnosticDomain } from '@/audio/types';

const CONFIG = { userId: 'user-test-1', calibrationProfileId: 'cal-1', seedBase: 100 };

/** True skill thresholds per domain (higher = more skilled). */
const TRUE_THRESHOLDS: Record<DiagnosticDomain, number> = {
  frequency: 0.55,
  level: 0.25, // weakest -> 'level' module should be priority 1
  pitch: 0.65,
  dynamics: 0.5,
  spatial: 0.45,
  spectral: 0.7,
  temporal: 0.6,
  'timbre-discrimination': 0.5,
  'source-identification': 0.5,
  mix: 0.55,
};

function makeObserver(domain: DiagnosticDomain, seed = 99): SimulatedObserver {
  const spec = getDomainSpec(domain);
  return new SimulatedObserver({
    threshold: TRUE_THRESHOLDS[domain],
    slope: 12,
    guessRate: spec.guessRate,
    lapseRate: 0.02,
    seed,
  });
}

/** Run the whole battery against simulated observers. */
function runFullBattery(
  battery: DiagnosticBattery,
  observers: Map<DiagnosticDomain, SimulatedObserver>
) {
  let guard = 0;
  while (!battery.isComplete() && guard++ < 500) {
    const ex = battery.nextExercise();
    const observer = observers.get(ex.domain)!;
    const correct = observer.respond(ex.level);
    battery.submitOutcome(correct);
  }
}

describe('DiagnosticBattery — orchestration', () => {
  it('starts with the highest-information domain (frequency)', () => {
    const battery = new DiagnosticBattery(CONFIG);
    expect(battery.nextDomain()).toBe('frequency');
  });

  it('after frequency completes, picks the next highest-information domain (level)', () => {
    const battery = new DiagnosticBattery(CONFIG);
    const observer = makeObserver('frequency', 1);
    battery.startDomain('frequency');
    let guard = 0;
    while (!battery.isDomainComplete('frequency') && guard++ < 100) {
      const ex = battery.nextExercise();
      battery.submitOutcome(observer.respond(ex.level));
    }
    expect(battery.isDomainComplete('frequency')).toBe(true);
    expect(battery.nextDomain()).toBe('level');
  });

  it('adaptive order picks the max (uncertainty x informationGain) domain', () => {
    const battery = new DiagnosticBattery(CONFIG);
    // Partially run two domains so their uncertainties differ
    battery.startDomain('frequency');
    const obs = makeObserver('frequency', 7);
    for (let i = 0; i < 6; i++) {
      const ex = battery.nextExercise();
      battery.submitOutcome(obs.respond(ex.level));
    }
    battery.startDomain('level');
    const obsL = makeObserver('level', 8);
    for (let i = 0; i < 2; i++) {
      const ex = battery.nextExercise();
      battery.submitOutcome(obsL.respond(ex.level));
    }
    // Contract: nextDomain() returns the unfinished domain with the highest
    // normalized-uncertainty x informationGain score
    const expected = DOMAIN_TESTS.filter((s) => !battery.isDomainComplete(s.domain))
      .map((s) => ({
        domain: s.domain,
        score: battery.domainUncertainty(s.domain) * s.informationGain,
      }))
      .sort((a, b) => b.score - a.score)[0].domain;
    expect(battery.nextDomain()).toBe(expected);
  });

  it('caps a domain at maxTrials even if the engine never converges', () => {
    const battery = new DiagnosticBattery(CONFIG);
    battery.startDomain('pitch');
    // Observer with a shallow slope and extreme threshold -> slow convergence
    const spec = getDomainSpec('pitch');
    const observer = new SimulatedObserver({
      threshold: 0.98,
      slope: 3,
      guessRate: spec.guessRate,
      lapseRate: 0.02,
      seed: 5,
    });
    let guard = 0;
    while (!battery.isDomainComplete('pitch') && guard++ < 200) {
      const ex = battery.nextExercise();
      battery.submitOutcome(observer.respond(ex.level));
    }
    expect(battery.isDomainComplete('pitch')).toBe(true);
    expect(battery.getHistory('pitch').length).toBeLessThanOrEqual(spec.maxTrials);
  });

  it('tracks progress across domains', () => {
    const battery = new DiagnosticBattery(CONFIG);
    const p0 = battery.progress();
    expect(p0.total).toBe(10);
    expect(p0.completed).toBe(0);
    expect(p0.percent).toBe(0);
    expect(p0.domains.every((d) => d.status === 'pending' || d.status === 'current')).toBe(true);

    const obs = makeObserver('frequency', 3);
    battery.startDomain('frequency');
    let guard = 0;
    while (!battery.isDomainComplete('frequency') && guard++ < 100) {
      const ex = battery.nextExercise();
      battery.submitOutcome(obs.respond(ex.level));
    }
    const p1 = battery.progress();
    expect(p1.completed).toBe(1);
    expect(p1.percent).toBe(Math.round((1 / 10) * 100));
    expect(p1.domains.find((d) => d.domain === 'frequency')?.status).toBe('complete');
    expect(p1.domains.find((d) => d.domain === 'frequency')?.estimate).not.toBeNull();
  });

  it('throws when submitting without a current exercise', () => {
    const battery = new DiagnosticBattery(CONFIG);
    battery.startDomain('level');
    expect(() => battery.submitResponse({ type: 'ab-choice', choice: 'A' })).toThrow();
  });

  it('serialization round-trip preserves battery state and determinism', () => {
    const batteryA = new DiagnosticBattery(CONFIG);
    const obsF = makeObserver('frequency', 11);
    batteryA.startDomain('frequency');
    for (let i = 0; i < 5; i++) {
      const ex = batteryA.nextExercise();
      batteryA.submitOutcome(obsF.respond(ex.level));
    }
    const obsL = makeObserver('level', 12);
    batteryA.startDomain('level');
    for (let i = 0; i < 3; i++) {
      const ex = batteryA.nextExercise();
      batteryA.submitOutcome(obsL.respond(ex.level));
    }

    // Persist through JSON (IndexedDB-style)
    const restored = DiagnosticBattery.deserialize(
      JSON.parse(JSON.stringify(batteryA.serialize())) as SerializedBattery
    );
    expect(JSON.parse(JSON.stringify(restored.serialize()))).toEqual(
      JSON.parse(JSON.stringify(batteryA.serialize())) as SerializedBattery
    );

    // Deterministic next exercise after restore
    const exA = batteryA.nextExercise();
    const exB = restored.nextExercise();
    expect(exB.seed).toBe(exA.seed);
    expect(exB.stimulus).toEqual(exA.stimulus);
  });
  it('schedules distinct unseen stems for source-identification FSRS and persists custom mix objectives', () => {
    const battery = new DiagnosticBattery(CONFIG);
    battery.startDomain('source-identification');
    const seenItems: string[] = [];
    for (let i = 0; i < 16; i++) {
      const ex = battery.nextExercise();
      seenItems.push(String(ex.stimulus.itemId));
      // Alternate correct/wrong so the block stays open through all 16 unique stems.
      const res = battery.submitOutcome(i % 2 === 0);
      expect(res.trial.response.type).toBe('multiple-choice');
      if (i > 0) expect(seenItems[i]).not.toBe(seenItems[i - 1]);
      if (res.domainComplete) break;
    }
    expect(new Set(seenItems).size).toBe(seenItems.length);
    if (seenItems.length === 16) {
      expect(new Set(seenItems).size).toBe(16);
    }

    battery.startDomain('mix');
    const firstMix = battery.nextExercise();
    battery.submitOutcome(true);
    expect(battery.getHistory('mix')[0].difficulty.balanceLevel).toEqual(expect.any(Number));
    expect(battery.getHistory('mix')[0].difficulty.maskingLevel).toEqual(expect.any(Number));
    const nextMix = battery.nextExercise();
    const restored = DiagnosticBattery.deserialize(
      JSON.parse(JSON.stringify(battery.serialize())) as SerializedBattery
    );
    expect(restored.nextExercise().stimulus).toEqual(nextMix.stimulus);
    expect(firstMix.domain).toBe('mix');
  });
});

describe('DiagnosticBattery — full integration run with simulated observers', () => {
  it('produces a valid DiagnosticResult with accurate thresholds and recommendations', () => {
    const battery = new DiagnosticBattery(CONFIG);
    const observers = new Map<DiagnosticDomain, SimulatedObserver>();
    for (const spec of DOMAIN_TESTS) {
      observers.set(spec.domain, makeObserver(spec.domain, 1000 + DOMAIN_TESTS.indexOf(spec)));
    }

    runFullBattery(battery, observers);
    expect(battery.isComplete()).toBe(true);

    const result = battery.buildResult();

    // Shape
    expect(result.userId).toBe('user-test-1');
    expect(result.calibrationProfileId).toBe('cal-1');
    expect(result.completedAt).toBeGreaterThan(0);
    expect(Object.keys(result.thresholds).sort()).toEqual(DOMAIN_TESTS.map((s) => s.domain).sort());
    expect(result.recommendedModules.length).toBeGreaterThan(0);
    expect(result.recommendedModules.length).toBeLessThanOrEqual(6);
    expect(result.estimatedSessionTime).toBeGreaterThanOrEqual(10);

    // Accuracy: each domain estimate within tolerance of the true threshold
    for (const spec of DOMAIN_TESTS) {
      const est = result.thresholds[spec.domain];
      expect(est.trials).toBeGreaterThanOrEqual(spec.minTrials);
      expect(est.trials).toBeLessThanOrEqual(spec.maxTrials);
      expect(est.standardError).toBeGreaterThanOrEqual(0);
      if (spec.domain !== 'source-identification' && spec.domain !== 'mix') {
        expect(Math.abs(est.value - TRUE_THRESHOLDS[spec.domain])).toBeLessThan(0.2);
        expect(est.standardError).toBeGreaterThan(0);
      }
    }

    // Recommendations: weakest domain was 'level' (0.25) -> module 'level' priority 1
    expect(result.recommendedModules[0].moduleId).toBe('level');
    expect(result.recommendedModules[0].priority).toBe(1);
    expect(result.recommendedModules[0].estimatedSessionsToImprove).toBeGreaterThanOrEqual(1);
    expect(result.recommendedModules[0].reason).toContain('LUFS');

    // Priorities are 1..n ascending
    expect(result.recommendedModules.map((r) => r.priority)).toEqual(
      result.recommendedModules.map((_, i) => i + 1)
    );

    // Result is JSON-serializable (result serialization requirement)
    const roundTripped = JSON.parse(JSON.stringify(result)) as ReturnType<
      DiagnosticBattery['buildResult']
    >;
    expect(roundTripped.thresholds.frequency.value).toBe(result.thresholds.frequency.value);
    expect(roundTripped.recommendedModules).toEqual(result.recommendedModules);
  });

  it('records trials with full Trial shape for persistence', () => {
    const battery = new DiagnosticBattery(CONFIG);
    battery.startDomain('spatial');
    const obs = makeObserver('spatial', 21);
    const ex = battery.nextExercise();
    const res = battery.submitOutcome(obs.respond(ex.level), 900);
    expect(res.trial.moduleId).toBe('spatial');
    expect(res.trial.seed).toBe(ex.seed);
    expect(res.trial.difficultyLevel).toBe(ex.level);
    expect(res.trial.difficulty.level).toBe(ex.level);
    expect(res.trial.reactionTime).toBe(900);
    expect(typeof res.trial.id).toBe('number');
    expect(res.trial.timestamp).toBeGreaterThan(0);
    expect(res.correct).toBe(res.trial.correct);
    // 3AFC response shape
    expect(res.trial.response.type).toBe('forced-choice');
  });
});
