import { describe, expect, it } from 'vitest';
import type { EngineState, Trial, UserResponse } from '@/audio/types';
import { SimulatedObserver } from '@/progression/simulated-observer';
import {
  generateLevelExercise,
  levelModule,
  validateLevelResponse,
  type LevelExerciseType,
} from './index';

function exerciseOfType(type: LevelExerciseType) {
  for (let seed = 0; seed < 200; seed++) {
    const exercise = generateLevelExercise({ level: 0.5 }, seed);
    if (exercise.difficulty.type === type) return exercise;
  }
  throw new Error(`No generated exercise had type ${type}`);
}

describe('Level & Loudness exercise generation', () => {
  it('creates deterministic pink-noise exercises with coherent level targets and seeded answers', () => {
    const first = generateLevelExercise({ level: 0.5 }, 42);
    const second = generateLevelExercise({ level: 0.5 }, 42);

    expect(first.id).toBe('level:0.500:42');
    expect(first.difficulty).toEqual(second.difficulty);
    expect(first.correctAnswer).toBe(second.correctAnswer);
    expect(first.metadata.correctInterval).toBe(second.metadata.correctInterval);
    expect(['A', 'B']).toContain(first.correctAnswer);
    expect([1, 2]).toContain(first.metadata.correctInterval);

    const reference = first.reference;
    const test = first.test;
    expect(reference.generator).toMatchObject({ type: 'noise', color: 'pink', seed: 42 });
    expect(test.generator).toEqual(reference.generator);
    expect(reference.processingChain?.[0].type).toBe('level');
    expect(test.processingChain?.[0].type).toBe('level');

    for (let seed = 0; seed < 100; seed++) {
      const easy = generateLevelExercise({ level: 0 }, seed);
      const hard = generateLevelExercise({ level: 1 }, seed);
      expect(hard.difficulty.type).toBe(easy.difficulty.type);

      for (const exercise of [easy, hard]) {
        const { targetLUFS, referenceLUFS, truePeak, crestFactor, type } = exercise.difficulty;
        expect(['match', 'gain-stage', 'peak', 'crest']).toContain(type);
        expect(targetLUFS as number).toBeGreaterThanOrEqual(-23);
        expect(targetLUFS as number).toBeLessThanOrEqual(-13);
        expect(referenceLUFS as number).toBeGreaterThanOrEqual(-23);
        expect(referenceLUFS as number).toBeLessThanOrEqual(-13);
        expect(truePeak as number).toBeGreaterThanOrEqual(-3);
        expect(truePeak as number).toBeLessThanOrEqual(-0.5);
        expect(crestFactor as number).toBeGreaterThanOrEqual(8);
        expect(crestFactor as number).toBeLessThanOrEqual(20);
        expect(exercise.metadata.referenceTruePeak as number).toBeGreaterThanOrEqual(-3);
        expect(exercise.metadata.referenceTruePeak as number).toBeLessThanOrEqual(-0.5);
        expect(exercise.metadata.referenceCrestFactor as number).toBeGreaterThanOrEqual(8);
        expect(exercise.metadata.referenceCrestFactor as number).toBeLessThanOrEqual(20);
        expect(exercise.metadata.perceptualParams.description).toMatch(
          /LU (louder|quieter)|True peak|Crest factor/
        );

        if (type === 'match' || type === 'gain-stage') {
          const magnitude = Math.abs((targetLUFS as number) - (referenceLUFS as number));
          expect(magnitude).toBeCloseTo(exercise === easy ? 4 : 0.5, 1);
        }
      }
    }
  });

  it('validates comparisons, 2AFC, and Adjust & Match with the ticket tolerances', () => {
    const match = exerciseOfType('match');
    const correctAB = match.correctAnswer;
    const correctInterval = match.metadata.correctInterval as number;
    expect(validateLevelResponse(match, { type: 'ab-choice', choice: correctAB })).toBe(true);
    expect(
      validateLevelResponse(match, {
        type: 'ab-choice',
        choice: correctAB === 'A' ? 'B' : 'A',
      })
    ).toBe(false);
    expect(validateLevelResponse(match, { type: 'forced-choice', interval: correctInterval })).toBe(
      true
    );
    expect(
      validateLevelResponse(match, {
        type: 'forced-choice',
        interval: correctInterval === 1 ? 2 : 1,
      })
    ).toBe(false);
    expect(validateLevelResponse(match, { type: 'forced-choice', interval: 3 })).toBe(false);

    const gainDb =
      (match.difficulty.targetLUFS as number) - (match.difficulty.referenceLUFS as number);
    expect(validateLevelResponse(match, { type: 'adjust-match', params: { gainDb } })).toBe(true);
    expect(
      validateLevelResponse(match, { type: 'adjust-match', params: { gainDb: gainDb + 0.5 } })
    ).toBe(true);
    expect(
      validateLevelResponse(match, { type: 'adjust-match', params: { gainDb: gainDb + 0.51 } })
    ).toBe(false);
    expect(
      validateLevelResponse(match, { type: 'adjust-match', params: { gainDb: Number.NaN } })
    ).toBe(false);

    const peak = exerciseOfType('peak');
    const targetPeak = peak.difficulty.truePeak as number;
    expect(
      validateLevelResponse(peak, { type: 'adjust-match', params: { truePeak: targetPeak } })
    ).toBe(true);
    expect(
      validateLevelResponse(peak, { type: 'adjust-match', params: { truePeak: targetPeak + 0.3 } })
    ).toBe(true);
    expect(
      validateLevelResponse(peak, { type: 'adjust-match', params: { truePeak: targetPeak + 0.31 } })
    ).toBe(false);

    const crest = exerciseOfType('crest');
    const targetCrest = crest.difficulty.crestFactor as number;
    expect(
      validateLevelResponse(crest, { type: 'adjust-match', params: { crestFactor: targetCrest } })
    ).toBe(true);
    expect(
      validateLevelResponse(crest, {
        type: 'adjust-match',
        params: { crestFactor: targetCrest + 0.5 },
      })
    ).toBe(true);
    expect(
      validateLevelResponse(crest, {
        type: 'adjust-match',
        params: { crestFactor: targetCrest + 0.51 },
      })
    ).toBe(false);
    expect(validateLevelResponse(crest, { type: 'adjust-match', params: {} })).toBe(false);
  });

  it('uses the same louder or quieter judgement for A/B and 2AFC', () => {
    let sawLouder = false;
    let sawQuieter = false;

    for (let seed = 0; seed < 200; seed++) {
      const exercise = generateLevelExercise({ level: 0.5 }, seed);
      if (exercise.difficulty.type !== 'match' && exercise.difficulty.type !== 'gain-stage') {
        continue;
      }
      const comparison = exercise.metadata.comparison;
      sawLouder ||= comparison === 'louder';
      sawQuieter ||= comparison === 'quieter';
      const testInterval = exercise.metadata.testInterval as number;
      const testWins =
        comparison === 'quieter'
          ? (exercise.difficulty.targetLUFS as number) <
            (exercise.difficulty.referenceLUFS as number)
          : (exercise.difficulty.targetLUFS as number) >
            (exercise.difficulty.referenceLUFS as number);
      const expectedInterval = testWins ? testInterval : 3 - testInterval;

      expect(exercise.metadata.correctInterval).toBe(expectedInterval);
      expect(exercise.correctAnswer).toBe(expectedInterval === 1 ? 'A' : 'B');
      expect(
        validateLevelResponse(exercise, { type: 'forced-choice', interval: expectedInterval })
      ).toBe(true);
      expect(
        validateLevelResponse(exercise, {
          type: 'forced-choice',
          interval: expectedInterval === 1 ? 2 : 1,
        })
      ).toBe(false);
    }

    expect(sawLouder).toBe(true);
    expect(sawQuieter).toBe(true);
  });

  it('uses the shared staircase and restores its reversal-based threshold state', () => {
    const observer = new SimulatedObserver({
      threshold: 0.6,
      slope: 12,
      guessRate: 0,
      lapseRate: 0.02,
      seed: 2026,
    });
    const engine = levelModule.createProgressionEngine();
    const history: Trial[] = [];

    expect(levelModule.getInteractionModes()).toEqual(['adjust', 'ab', 'choice']);
    expect(engine.serialize()).toMatchObject({ engineType: 'staircase', moduleId: 'level' });

    for (let index = 0; index < 60; index++) {
      const difficulty = engine.nextDifficulty(history);
      const level = difficulty.level as number;
      const exercise = levelModule.generateExercise(difficulty, 1000 + index);
      const correct = observer.respond(level);
      const correctInterval = exercise.metadata.correctInterval as number;
      const response: UserResponse = {
        type: 'forced-choice',
        interval: correct ? correctInterval : correctInterval === 1 ? 2 : 1,
      };
      expect(levelModule.validateResponse(exercise, response)).toBe(correct);
      history.push({
        id: index + 1,
        timestamp: 1700000000000 + index,
        moduleId: 'level',
        seed: exercise.seed,
        difficulty: exercise.difficulty,
        response,
        correct,
        reactionTime: 1000,
        difficultyLevel: level,
      });
    }

    const estimate = levelModule.estimateThreshold(history);
    expect(estimate.method).toBe('staircase');
    expect(estimate.trials).toBe(60);
    // The simulated normalized 0.6 threshold maps to 4 - 0.6 * 3.5 = 1.9 LU.
    expect(Math.abs(estimate.value - 1.9)).toBeLessThan(0.28);
    expect(estimate.standardError).toBeGreaterThan(0);

    const restored = levelModule
      .createProgressionEngine()
      .deserialize(JSON.parse(JSON.stringify(engine.serialize())) as EngineState);
    expect(restored.nextDifficulty(history)).toEqual(engine.nextDifficulty(history));
    expect(restored.estimateThreshold(history)).toEqual(engine.estimateThreshold(history));
  });
});
