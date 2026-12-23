import { describe, expect, it } from 'vitest';
import { dynamicsModule, generateDynamicsExercise, validateDynamicsResponse } from './index';
import type { CompressorParams, EngineState, Trial, UserResponse } from '@/audio/types';
import { SimulatedObserver } from '@/progression/simulated-observer';

describe('Dynamics Trainer exercise generation', () => {
  it('creates the same seeded pink-noise-burst exercise and dynamics chain on every generation', () => {
    const first = generateDynamicsExercise({ level: 0.75 }, 42);
    const second = generateDynamicsExercise({ level: 0.75 }, 42);

    expect(first.difficulty).toEqual(second.difficulty);
    expect(first.correctAnswer).toBe(second.correctAnswer);
    expect(first.metadata.correctInterval).toBe(second.metadata.correctInterval);
    expect(first.metadata.multipleChoice).toEqual(second.metadata.multipleChoice);
    expect([1, 2]).toContain(first.metadata.correctInterval);
    expect(first.metadata.multipleChoice).toBeDefined();

    const reference = first.reference;
    const test = first.test;
    expect(reference.generator).toMatchObject({ type: 'noise', color: 'pink', seed: 42 });
    expect(reference.generator).toHaveProperty('bursts');
    expect(reference.processingChain).toEqual([]);
    // Roving reference: test uses different seed (42 ^ 0x5555 = 21873)
    expect(test.generator).toMatchObject({ type: 'noise', color: 'pink', seed: 42 ^ 0x5555 });
    expect(test.generator).toHaveProperty('bursts');
    expect(test.generator.seed).not.toBe(reference.generator.seed);
    expect(test.processingChain).toHaveLength(1);
    expect(test.processingChain?.[0].type).toBe('compressor');

    const processor = test.processingChain?.[0].params as CompressorParams;
    expect(processor.threshold).toBe(first.difficulty.threshold);
    expect(processor.ratio).toBe(first.difficulty.ratio);
    expect(processor.attack).toBe((first.difficulty.attack as number) / 1000);
    expect(processor.release).toBe((first.difficulty.release as number) / 1000);
    expect(processor.mode).toBe(first.difficulty.type);
  });

  it('maps difficulty into the ticket ranges with broader high-level variety', () => {
    const highTypes = new Set<string>();
    for (let seed = 0; seed < 100; seed++) {
      const easy = generateDynamicsExercise({ level: 0 }, seed);
      const hard = generateDynamicsExercise({ level: 1 }, seed);
      highTypes.add(hard.difficulty.type as string);

      for (const exercise of [easy, hard]) {
        const { threshold, ratio, attack, release } = exercise.difficulty;
        expect(threshold as number).toBeGreaterThanOrEqual(-35);
        expect(threshold as number).toBeLessThanOrEqual(-20);
        expect(ratio as number).toBeGreaterThanOrEqual(2);
        expect(ratio as number).toBeLessThanOrEqual(15);
        expect(attack as number).toBeGreaterThanOrEqual(1);
        expect(attack as number).toBeLessThanOrEqual(60);
        expect(release as number).toBeGreaterThanOrEqual(50);
        expect(release as number).toBeLessThanOrEqual(1250);
        expect(exercise.metadata.perceptualParams.description).toMatch(
          /^(gentle|moderate|heavy) (compression|limiting|expansion|gating) \(\d+\.\d:1, (fast|medium|slow) attack, (fast|medium|slow) release\)$/
        );
      }
      expect(easy.difficulty.type).toBe('compressor');
      expect(hard.difficulty.ratio as number).toBeGreaterThanOrEqual(
        easy.difficulty.ratio as number
      );
      expect(hard.difficulty.attack as number).toBeGreaterThanOrEqual(
        easy.difficulty.attack as number
      );
      expect(hard.difficulty.release as number).toBeGreaterThanOrEqual(
        easy.difficulty.release as number
      );
    }
    expect(highTypes).toEqual(new Set(['compressor', 'limiter', 'expander', 'gate']));
  });

  it('converges to a simulated listener threshold through the module engine', () => {
    const observer = new SimulatedObserver({
      threshold: 0.6,
      slope: 12,
      guessRate: 0,
      lapseRate: 0.02,
      seed: 202,
    });
    const engine = dynamicsModule.createProgressionEngine();
    const history: Trial[] = [];

    for (let i = 0; i < 60; i++) {
      const difficulty = engine.nextDifficulty(history);
      const level = difficulty.level as number;
      const exercise = dynamicsModule.generateExercise(difficulty, 1000 + i);
      const correct = observer.respond(level);
      const correctInterval = exercise.metadata.correctInterval as number;
      const response: UserResponse = {
        type: 'forced-choice',
        interval: correct ? correctInterval : correctInterval === 1 ? 2 : 1,
      };
      expect(dynamicsModule.validateResponse(exercise, response)).toBe(correct);
      history.push({
        id: i + 1,
        timestamp: 1700000000000 + i,
        moduleId: 'dynamics',
        seed: exercise.seed,
        difficulty: exercise.difficulty,
        response,
        correct,
        reactionTime: 1000,
        difficultyLevel: level,
      });
    }

    const estimate = engine.estimateThreshold(history);
    expect(estimate.method).toBe('staircase');
    expect(estimate.trials).toBe(60);
    expect(Math.abs(estimate.value - 0.6)).toBeLessThan(0.08);
  });

  it('restores adaptive steps and reversal-based estimates from serialized module state', () => {
    const observer = new SimulatedObserver({
      threshold: 0.45,
      slope: 12,
      guessRate: 0,
      lapseRate: 0.02,
      seed: 41,
    });
    const engine = dynamicsModule.createProgressionEngine();
    const history: Trial[] = [];
    for (let i = 0; i < 40; i++) {
      const level = engine.nextDifficulty(history).level as number;
      const correct = observer.respond(level);
      history.push({
        id: i + 1,
        timestamp: 1700000000000 + i,
        moduleId: 'dynamics',
        seed: i,
        difficulty: { level },
        response: { type: 'forced-choice', interval: 1 },
        correct,
        reactionTime: 1000,
        difficultyLevel: level,
      });
    }

    const estimate = engine.estimateThreshold(history);
    const restored = dynamicsModule
      .createProgressionEngine()
      .deserialize(JSON.parse(JSON.stringify(engine.serialize())) as EngineState);
    expect(restored.nextDifficulty(history)).toEqual(engine.nextDifficulty(history));
    expect(restored.estimateThreshold(history)).toEqual(estimate);
    expect(estimate.standardError).toBeGreaterThanOrEqual(0);
    expect(estimate.confidence).toBeGreaterThan(0);
  });

  it('exposes the ticket interaction modes and shared Staircase engine state', () => {
    expect(dynamicsModule.getInteractionModes()).toEqual(['adjust', 'choice', 'multiple']);
    const engine = dynamicsModule.createProgressionEngine();
    expect(engine.moduleId).toBe('dynamics');
    expect(engine.serialize()).toMatchObject({ engineType: 'staircase', moduleId: 'dynamics' });
  });

  it('enforces parameter-specific Adjust & Match tolerances', () => {
    const exercise = generateDynamicsExercise({ level: 0.5 }, 5);
    Object.assign(exercise.metadata.perceptualParams, {
      threshold: -25,
      ratio: 4,
      attack: 10,
      release: 200,
    });
    const target = { threshold: -25, ratio: 4, attack: 10, release: 200 };
    const response = (params: Record<string, number>) => ({
      type: 'adjust-match' as const,
      params,
    });

    expect(validateDynamicsResponse(exercise, response(target))).toBe(true);
    expect(validateDynamicsResponse(exercise, response({ ...target, threshold: -23.1 }))).toBe(
      true
    );
    expect(validateDynamicsResponse(exercise, response({ ...target, ratio: 4.7 }))).toBe(true);
    expect(validateDynamicsResponse(exercise, response({ ...target, attack: 12.9 }))).toBe(true);
    expect(validateDynamicsResponse(exercise, response({ ...target, release: 240 }))).toBe(true);

    expect(validateDynamicsResponse(exercise, response({ ...target, threshold: -22.9 }))).toBe(
      false
    );
    expect(validateDynamicsResponse(exercise, response({ ...target, ratio: 5 }))).toBe(false);
    expect(validateDynamicsResponse(exercise, response({ ...target, attack: 14 }))).toBe(false);
    expect(validateDynamicsResponse(exercise, response({ ...target, release: 260 }))).toBe(false);
    expect(validateDynamicsResponse(exercise, response({ threshold: -25 }))).toBe(false);
    expect(validateDynamicsResponse(exercise, response({ ...target, ratio: Number.NaN }))).toBe(
      false
    );
  });

  it('rejects Adjust & Match values outside the legal control ranges even within tolerance', () => {
    const exercise = generateDynamicsExercise({ level: 0.5 }, 5);
    const target = exercise.metadata.perceptualParams;
    const response = (params: Record<string, number>) => ({
      type: 'adjust-match' as const,
      params,
    });

    Object.assign(target, { threshold: -20, ratio: 2, attack: 1, release: 50 });
    expect(
      validateDynamicsResponse(
        exercise,
        response({ threshold: -18, ratio: 2, attack: 1, release: 50 })
      )
    ).toBe(false);
    expect(
      validateDynamicsResponse(
        exercise,
        response({ threshold: -20, ratio: 1.9, attack: 1, release: 50 })
      )
    ).toBe(false);
    expect(
      validateDynamicsResponse(
        exercise,
        response({ threshold: -20, ratio: 2, attack: -1, release: 50 })
      )
    ).toBe(false);
    expect(
      validateDynamicsResponse(
        exercise,
        response({ threshold: -20, ratio: 2, attack: 1, release: 0 })
      )
    ).toBe(false);
  });

  it('validates 2AFC and three-option parameter choices against seeded answers', () => {
    const exercise = generateDynamicsExercise({ level: 0.8 }, 19);
    const correctInterval = exercise.metadata.correctInterval as number;
    const correctIndex = exercise.metadata.correctIndex as number;
    const choice = exercise.metadata.multipleChoice as { options: number[] };

    expect(choice.options).toHaveLength(3);
    expect(new Set(choice.options).size).toBe(3);
    expect(
      validateDynamicsResponse(exercise, { type: 'forced-choice', interval: correctInterval })
    ).toBe(true);
    expect(
      validateDynamicsResponse(exercise, {
        type: 'forced-choice',
        interval: correctInterval === 1 ? 2 : 1,
      })
    ).toBe(false);
    expect(validateDynamicsResponse(exercise, { type: 'forced-choice', interval: 3 })).toBe(false);
    expect(
      dynamicsModule.validateResponse(exercise, { type: 'multiple-choice', index: correctIndex })
    ).toBe(true);
    expect(
      dynamicsModule.validateResponse(exercise, {
        type: 'multiple-choice',
        index: (correctIndex + 1) % 3,
      })
    ).toBe(false);
  });
});
