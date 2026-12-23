import { describe, expect, it } from 'vitest';
import type { EngineState, ExerciseInstance, Trial, UserResponse } from '@/audio/types';
import { SimulatedObserver } from '@/progression/simulated-observer';
import {
  generateSpatialExercise,
  spatialModule,
  validateSpatialResponse,
  type SpatialExerciseType,
} from './index';

function exerciseOfType(type: SpatialExerciseType, level: number): ExerciseInstance {
  for (let seed = 0; seed < 200; seed++) {
    const exercise = generateSpatialExercise({ level }, seed);
    if (exercise.difficulty.type === type) return exercise;
  }
  throw new Error(`No generated exercise had type ${type}`);
}

describe('Spatial Imaging exercise generation', () => {
  it('creates a deterministic stereo pink-noise exercise with seeded A/B and 3AFC answers', () => {
    const first = spatialModule.generateExercise({ level: 0.5 }, 42);
    const second = spatialModule.generateExercise({ level: 0.5 }, 42);

    expect(first.id).toBe('spatial:0.500:42');
    expect(first.difficulty).toEqual(second.difficulty);
    expect(first.correctAnswer).toBe(second.correctAnswer);
    expect(first.metadata.correctInterval).toBe(second.metadata.correctInterval);
    expect(['A', 'B']).toContain(first.correctAnswer);
    expect([1, 2, 3]).toContain(first.metadata.correctInterval);
    expect(first.metadata.nAFC).toBe(3);

    const reference = first.reference;
    const test = first.test;
    expect(reference.generator).toMatchObject({ type: 'noise', color: 'pink', seed: 42 });
    // Roving reference: test uses different seed (42 ^ 0x5555 = 21873)
    expect(test.generator).toMatchObject({ type: 'noise', color: 'pink', seed: 42 ^ 0x5555 });
    expect(test.generator.seed).not.toBe(reference.generator.seed);
    expect(reference.processingChain?.[0].type).toBe('spatial');
    expect(test.processingChain?.[0].type).toBe('spatial');
    expect(reference.processingChain?.[0].params).toMatchObject({
      pan: 0,
      width: 1,
      correlation: 1,
      delayTime: 0,
    });
  });

  it('maps easy and hard difficulty into the specified pan, width, correlation, and delay ranges', () => {
    for (let seed = 0; seed < 100; seed++) {
      const easy = generateSpatialExercise({ level: 0 }, seed);
      const hard = generateSpatialExercise({ level: 1 }, seed);
      const type = easy.difficulty.type;
      expect(hard.difficulty.type).toBe(type);

      if (type === 'pan') {
        expect(Math.abs(easy.difficulty.pan as number)).toBeCloseTo(0.8, 3);
        expect(Math.abs(hard.difficulty.pan as number)).toBeCloseTo(0.2, 3);
      }
      if (type === 'width' || type === 'mid-side') {
        expect(easy.difficulty.width as number).toBeGreaterThanOrEqual(0.5);
        expect(easy.difficulty.width as number).toBeLessThanOrEqual(1);
        expect(hard.difficulty.width as number).toBeGreaterThanOrEqual(0.7);
        expect(hard.difficulty.width as number).toBeLessThanOrEqual(1);
        expect(hard.difficulty.width as number).toBeGreaterThanOrEqual(
          easy.difficulty.width as number
        );
      }
      if (type === 'phase' || type === 'mid-side') {
        expect(1 - (easy.difficulty.correlation as number)).toBeCloseTo(0.3, 10);
        expect(1 - (hard.difficulty.correlation as number)).toBeCloseTo(0.1, 10);
      }
      if (type === 'delay') {
        expect(Math.abs(easy.difficulty.delay as number)).toBeCloseTo(5, 2);
        expect(Math.abs(hard.difficulty.delay as number)).toBeCloseTo(1, 2);
      }
    }
  });

  it('generates all five exercise types with numeric perceptual descriptions', () => {
    const pan = exerciseOfType('pan', 0.5);
    const width = exerciseOfType('width', 0.5);
    const phase = exerciseOfType('phase', 0.5);
    const delay = exerciseOfType('delay', 0.5);
    const midSide = exerciseOfType('mid-side', 0.5);
    const delayMs = delay.difficulty.delay as number;
    const leadingChannel = delayMs < 0 ? 'right' : 'left';

    expect(pan.metadata.perceptualParams.description).toMatch(/^0\.\d{2} off-center (left|right)$/);
    expect(width.metadata.perceptualParams.description).toBe(
      `narrow stereo (width=${(width.difficulty.width as number).toFixed(2)})`
    );
    expect(phase.metadata.perceptualParams.description).toBe(
      `decorrelated (corr=${(phase.difficulty.correlation as number).toFixed(2)})`
    );
    expect(delay.metadata.perceptualParams.description).toBe(
      `${Math.abs(delayMs).toFixed(1)}ms inter-channel delay (${leadingChannel} leads)`
    );
    expect(midSide.metadata.perceptualParams.description).toBe(
      `mid/side: narrow stereo (width=${(midSide.difficulty.width as number).toFixed(2)}), decorrelated (corr=${(midSide.difficulty.correlation as number).toFixed(2)})`
    );
  });

  it('validates A/B and all three forced-choice intervals against the seeded answers', () => {
    const exercise = generateSpatialExercise({ level: 0.5 }, 19);
    const correctAB = exercise.correctAnswer;
    const correctInterval = exercise.metadata.correctInterval as number;

    expect(validateSpatialResponse(exercise, { type: 'ab-choice', choice: correctAB })).toBe(true);
    expect(
      validateSpatialResponse(exercise, {
        type: 'ab-choice',
        choice: correctAB === 'A' ? 'B' : 'A',
      })
    ).toBe(false);
    expect(
      validateSpatialResponse(exercise, { type: 'forced-choice', interval: correctInterval })
    ).toBe(true);
    for (const interval of [1, 2, 3].filter((value) => value !== correctInterval)) {
      expect(validateSpatialResponse(exercise, { type: 'forced-choice', interval })).toBe(false);
    }
    for (const interval of [0, 4, 1.5, Number.NaN]) {
      expect(validateSpatialResponse(exercise, { type: 'forced-choice', interval })).toBe(false);
    }
  });

  it('validates Adjust & Match with tolerances for the parameters used by each exercise type', () => {
    const adjust = (params: Record<string, number>): UserResponse => ({
      type: 'adjust-match',
      params,
    });
    const exercise = generateSpatialExercise({ level: 0.5 }, 5);
    const target = exercise.metadata.perceptualParams;

    Object.assign(target, { type: 'pan', pan: 0.4, width: 1, correlation: 1, delay: 0 });
    expect(validateSpatialResponse(exercise, adjust({ pan: 0.4 }))).toBe(true);
    expect(validateSpatialResponse(exercise, adjust({ pan: 0.44 }))).toBe(true);
    expect(validateSpatialResponse(exercise, adjust({ pan: 0.49 }))).toBe(false);
    expect(validateSpatialResponse(exercise, adjust({ pan: Number.NaN }))).toBe(false);
    expect(validateSpatialResponse(exercise, adjust({ pan: 1.1 }))).toBe(false);

    Object.assign(target, { type: 'width', pan: 0, width: 0.62, correlation: 1, delay: 0 });
    expect(validateSpatialResponse(exercise, adjust({ width: 0.65 }))).toBe(true);
    expect(validateSpatialResponse(exercise, adjust({ width: 0.8 }))).toBe(false);
    expect(validateSpatialResponse(exercise, adjust({}))).toBe(false);

    Object.assign(target, { type: 'phase', pan: 0, width: 1, correlation: 0.41, delay: 0 });
    expect(validateSpatialResponse(exercise, adjust({ correlation: 0.45 }))).toBe(true);
    expect(validateSpatialResponse(exercise, adjust({ correlation: 0.7 }))).toBe(false);

    Object.assign(target, { type: 'delay', pan: 0, width: 1, correlation: 1, delay: -2 });
    expect(validateSpatialResponse(exercise, adjust({ delay: -2.3 }))).toBe(true);
    expect(validateSpatialResponse(exercise, adjust({ delay: -1.4 }))).toBe(false);
    expect(validateSpatialResponse(exercise, adjust({ delay: 2 }))).toBe(false);
    expect(validateSpatialResponse(exercise, adjust({ delay: -6 }))).toBe(false);

    Object.assign(target, { type: 'mid-side', pan: 0, width: 0.62, correlation: 0.41, delay: 0 });
    expect(
      validateSpatialResponse(exercise, adjust({ pan: 0.8, width: 0.62, correlation: 0.41 }))
    ).toBe(true);
    expect(validateSpatialResponse(exercise, adjust({ width: 0.8, correlation: 0.41 }))).toBe(
      false
    );
    expect(validateSpatialResponse(exercise, adjust({ width: 0.62, correlation: 0.7 }))).toBe(
      false
    );
  });

  it('uses the shared 3AFC engine and recovers a simulated listener threshold with MLE', () => {
    const observer = new SimulatedObserver({
      threshold: 0.65,
      slope: 10,
      guessRate: 1 / 3,
      lapseRate: 0.02,
      seed: 271,
    });
    const engine = spatialModule.createProgressionEngine();
    const history: Trial[] = [];

    expect(spatialModule.getInteractionModes()).toEqual(['ab', 'afc', 'adjust']);
    expect(engine.nextDifficulty([])).toMatchObject({ nAFC: 3 });
    expect(engine.serialize()).toMatchObject({
      engineType: 'afc',
      moduleId: 'spatial',
      nAFC: 3,
      target: 0.58,
    });

    for (let index = 0; index < 80; index++) {
      const difficulty = engine.nextDifficulty(history);
      const level = difficulty.level as number;
      const exercise = spatialModule.generateExercise(difficulty, 1000 + index);
      const correct = observer.respond(level);
      const correctInterval = exercise.metadata.correctInterval as number;
      const response: UserResponse = {
        type: 'forced-choice',
        interval: correct ? correctInterval : (correctInterval % 3) + 1,
      };
      expect(spatialModule.validateResponse(exercise, response)).toBe(correct);
      history.push({
        id: index + 1,
        timestamp: 1700000000000 + index,
        moduleId: 'spatial',
        seed: exercise.seed,
        difficulty: exercise.difficulty,
        response,
        correct,
        reactionTime: 1000,
        difficultyLevel: level,
      });
    }

    const estimate = spatialModule.estimateThreshold(history);
    expect(estimate.method).toBe('afc');
    expect(estimate.trials).toBe(80);
    expect(Math.abs(estimate.value - 0.65)).toBeLessThan(0.1);
    expect(estimate.standardError).toBeGreaterThan(0);
  });

  it('restores adaptive AFC state through the module engine interface', () => {
    const engine = spatialModule.createProgressionEngine();
    const history: Trial[] = Array.from({ length: 12 }, (_, index) => ({
      id: index + 1,
      timestamp: 1700000000000 + index,
      moduleId: 'spatial',
      seed: index,
      difficulty: { level: 0.5 },
      response: { type: 'forced-choice', interval: 1 },
      correct: index % 3 !== 0,
      reactionTime: 1000,
      difficultyLevel: 0.5,
    }));
    engine.nextDifficulty(history);
    const restored = spatialModule
      .createProgressionEngine()
      .deserialize(JSON.parse(JSON.stringify(engine.serialize())) as EngineState);

    expect(restored.nextDifficulty(history)).toEqual(engine.nextDifficulty(history));
    expect(restored.estimateThreshold(history)).toEqual(engine.estimateThreshold(history));
  });
});
