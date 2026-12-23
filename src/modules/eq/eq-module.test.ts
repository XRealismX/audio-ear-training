import { describe, it, expect } from 'vitest';
import { eqModule } from './index';
import {
  generateEQExercise,
  validate2AFCResponse,
  validateABResponse,
  validateAdjustMatchResponse,
  type EQPerceptualParams,
} from './exercise-generators';
import { createQUESTEngine } from './progression-engine';
import { getModule, listModules } from '../registry';
import { SimulatedObserver } from '@/progression/simulated-observer';
import type { EngineState, Trial, UserResponse } from '@/audio/types';

function makeTrial(level: number, correct: boolean, seed: number, response: UserResponse): Trial {
  return {
    id: seed,
    timestamp: 1700000000000 + seed,
    moduleId: 'eq',
    seed,
    difficulty: { level },
    response,
    correct,
    reactionTime: 1000,
    difficultyLevel: level,
  };
}

describe('eqModule — registration & metadata', () => {
  it('is registered in the module registry', () => {
    expect(getModule('eq')).toBe(eqModule);
    expect(listModules().map((m) => m.id)).toContain('eq');
  });

  it('exposes the three interaction modes', () => {
    expect(eqModule.getInteractionModes()).toEqual(['ab', 'adjust', 'choice']);
  });
});

describe('generateEQExercise — determinism', () => {
  it('is fully deterministic including answers (same seed -> same exercise)', () => {
    const a = generateEQExercise({ level: 0.5 }, 42);
    const b = generateEQExercise({ level: 0.5 }, 42);
    expect(a.difficulty).toEqual(b.difficulty);
    expect(a.correctAnswer).toBe(b.correctAnswer);
    expect(a.metadata.correctInterval).toBe(b.metadata.correctInterval);
    expect(a.metadata.correctIndex).toBe(b.metadata.correctIndex);
    expect(a.reference).toEqual(b.reference);
    expect(a.test).toEqual(b.test);
  });

  it('produces audio specs: roving reference — different seeds, biquad chain on test only', () => {
    const ex = generateEQExercise({ level: 0.6 }, 7);
    const ref = ex.reference as {
      generator: { seed?: number; color: string };
      processingChain: unknown[];
    };
    const tst = ex.test as {
      generator: { seed?: number };
      processingChain: Array<{
        type: string;
        params: { type: string; frequency: number; Q: number; gain: number };
      }>;
    };
    expect(ref.generator.color).toBe('pink');
    expect(ref.processingChain).toEqual([]);
    // Roving reference: test uses different seed (7 ^ 0x5555 = 21872)
    expect(tst.generator.seed).toBe(7 ^ 0x5555);
    expect(ref.generator.seed).toBe(7);
    expect(tst.generator.seed).not.toBe(ref.generator.seed);
    expect(tst.processingChain.length).toBe(1);
    expect(tst.processingChain[0].type).toBe('biquad');
    expect(tst.processingChain[0].params.frequency).toBe(ex.difficulty.centerFreq as number);
    expect(tst.processingChain[0].params.gain).toBe(ex.difficulty.gainDb as number);
  });

  it('maps difficulty to parameter ranges per the ticket', () => {
    const easy = generateEQExercise({ level: 0.05 }, 100);
    const hard = generateEQExercise({ level: 0.95 }, 100);
    // easier = larger gain swings
    expect(Math.abs(easy.difficulty.gainDb as number)).toBeGreaterThan(
      Math.abs(hard.difficulty.gainDb as number) - 1e-9
    );
    // harder = higher Q allowed
    expect(hard.difficulty.q as number).toBeGreaterThanOrEqual(
      (easy.difficulty.q as number) - 1e-9
    );
    // all params in range
    for (const ex of [easy, hard]) {
      expect(ex.difficulty.centerFreq as number).toBeGreaterThanOrEqual(20);
      expect(ex.difficulty.centerFreq as number).toBeLessThanOrEqual(20000);
      expect(Math.abs(ex.difficulty.gainDb as number)).toBeLessThanOrEqual(6 + 1e-9);
      expect(ex.difficulty.q as number).toBeGreaterThanOrEqual(0.5);
      expect(ex.difficulty.q as number).toBeLessThanOrEqual(10.5 + 1e-9);
    }
  });

  it('perceptual descriptions are human-readable and specific', () => {
    const ex = generateEQExercise({ level: 0.7 }, 123);
    const desc = ex.metadata.perceptualParams.description as string;
    expect(desc).toMatch(/boost|cut/);
    expect(desc).toMatch(/Hz/);
    expect(desc).toMatch(/Q=/);
  });
});

describe('validators', () => {
  it('A/B validator', () => {
    const ex = generateEQExercise({ level: 0.5 }, 1);
    expect(validateABResponse(ex, { type: 'ab-choice', choice: ex.correctAnswer })).toBe(true);
    expect(
      validateABResponse(ex, { type: 'ab-choice', choice: ex.correctAnswer === 'A' ? 'B' : 'A' })
    ).toBe(false);
  });

  it('2AFC validator checks the correct interval (1 or 2 only)', () => {
    const ex = generateEQExercise({ level: 0.5 }, 2);
    const correctInterval = ex.metadata.correctInterval as number;
    expect([1, 2]).toContain(correctInterval);
    expect(validate2AFCResponse(ex, { type: 'forced-choice', interval: correctInterval })).toBe(
      true
    );
    expect(
      validate2AFCResponse(ex, { type: 'forced-choice', interval: correctInterval === 1 ? 2 : 1 })
    ).toBe(false);
    expect(validate2AFCResponse(ex, { type: 'forced-choice', interval: 3 })).toBe(false);
  });

  it('adjust-match validator enforces tolerances (±1.5 dB, ±100 Hz, ±0.5 Q)', () => {
    const ex = generateEQExercise({ level: 0.5 }, 5);
    const t = ex.metadata.perceptualParams as EQPerceptualParams;
    const good = {
      type: 'adjust-match' as const,
      params: { gain: t.gainDb, freq: t.centerFreq, q: t.q },
    };
    expect(validateAdjustMatchResponse(ex, good)).toBe(true);
    const edgeGain = {
      type: 'adjust-match' as const,
      params: { gain: t.gainDb + 1.4, freq: t.centerFreq, q: t.q },
    };
    expect(validateAdjustMatchResponse(ex, edgeGain)).toBe(true);
    const badGain = {
      type: 'adjust-match' as const,
      params: { gain: t.gainDb + 2, freq: t.centerFreq, q: t.q },
    };
    expect(validateAdjustMatchResponse(ex, badGain)).toBe(false);
    const badFreq = {
      type: 'adjust-match' as const,
      params: { gain: t.gainDb, freq: t.centerFreq + 200, q: t.q },
    };
    expect(validateAdjustMatchResponse(ex, badFreq)).toBe(false);
  });

  it('module.validateResponse dispatches all modes', () => {
    const ex = generateEQExercise({ level: 0.5 }, 8);
    const ci = ex.metadata.correctInterval as number;
    expect(eqModule.validateResponse(ex, { type: 'forced-choice', interval: ci })).toBe(true);
    expect(eqModule.validateResponse(ex, { type: 'ab-choice', choice: ex.correctAnswer })).toBe(
      true
    );
    const t = ex.metadata.perceptualParams as EQPerceptualParams;
    expect(
      eqModule.validateResponse(ex, {
        type: 'adjust-match',
        params: { gain: t.gainDb, freq: t.centerFreq, q: t.q },
      })
    ).toBe(true);
    expect(
      eqModule.validateResponse(ex, {
        type: 'multiple-choice',
        index: ex.metadata.correctIndex as number,
      })
    ).toBe(true);
  });
});

describe('QUEST engine integration (ticket 05 engine driving the EQ module)', () => {
  it("adapts difficulty and converges to the simulated listener's threshold", () => {
    const observer = new SimulatedObserver({
      threshold: 0.4,
      slope: 12,
      guessRate: 0.5,
      lapseRate: 0.02,
      seed: 2024,
    });
    const engine = createQUESTEngine();
    const history: Trial[] = [];

    for (let i = 0; i < 30; i++) {
      const difficulty = engine.nextDifficulty(history);
      const level = difficulty.level as number;
      const ex = eqModule.generateExercise(difficulty, 5000 + i);
      const correct = observer.respond(level);
      const response: UserResponse = correct
        ? { type: 'ab-choice', choice: ex.correctAnswer }
        : { type: 'ab-choice', choice: ex.correctAnswer === 'A' ? 'B' : 'A' };
      // validator agrees with the observer's outcome
      expect(eqModule.validateResponse(ex, response)).toBe(correct);
      history.push(makeTrial(level, correct, 5000 + i, response));
    }

    const est = engine.estimateThreshold(history);
    expect(est.method).toBe('quest');
    expect(est.trials).toBe(30);
    expect(Math.abs(est.value - 0.4)).toBeLessThan(0.1);
    expect(est.standardError).toBeLessThan(0.15);
  });

  it('engine state serializes and deserializes for IndexedDB persistence', () => {
    const engine = createQUESTEngine();
    const history: Trial[] = [];
    const observer = new SimulatedObserver({
      threshold: 0.6,
      slope: 10,
      guessRate: 0.5,
      lapseRate: 0.02,
      seed: 77,
    });
    for (let i = 0; i < 12; i++) {
      const d = engine.nextDifficulty(history);
      const level = d.level as number;
      const correct = observer.respond(level);
      history.push(
        makeTrial(level, correct, 100 + i, { type: 'ab-choice', choice: correct ? 'A' : 'B' })
      );
    }
    const state = JSON.parse(JSON.stringify(engine.serialize())) as EngineState;
    const restored = createQUESTEngine(state);
    const estA = engine.estimateThreshold(history);
    const estB = restored.estimateThreshold(history);
    expect(estB.value).toBeCloseTo(estA.value, 10);
    expect(estB.standardError).toBeCloseTo(estA.standardError, 10);
  });

  it('module.createProgressionEngine returns a working engine', () => {
    const engine = eqModule.createProgressionEngine();
    expect(engine.moduleId).toBe('eq');
    const d = engine.nextDifficulty([]);
    expect(typeof d.level).toBe('number');
  });
});
