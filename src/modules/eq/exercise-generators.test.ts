import { describe, it, expect } from 'vitest';
import {
  generateEQExercise,
  validateABResponse,
  validateAdjustMatchResponse,
  estimateEQThreshold,
  type EQPerceptualParams,
} from './exercise-generators';
import type { Trial } from '@/audio/types';

describe('EQ Module - Exercise Generators', () => {
  describe('generateEQExercise', () => {
    it('should generate deterministic exercise for given seed', () => {
      const diff1 = { level: 0.5 };
      const diff2 = { level: 0.5 };

      const ex1 = generateEQExercise(diff1, 42);
      const ex2 = generateEQExercise(diff2, 42);

      expect(ex1.seed).toBe(42);
      expect(ex2.seed).toBe(42);
      expect(ex1.difficulty.centerFreq).toBe(ex2.difficulty.centerFreq);
      expect(ex1.difficulty.gainDb).toBe(ex2.difficulty.gainDb);
      expect(ex1.difficulty.q).toBe(ex2.difficulty.q);
      expect(ex1.difficulty.filterType).toBe(ex2.difficulty.filterType);
    });

    it('should generate different exercises for different seeds', () => {
      const ex1 = generateEQExercise({ level: 0.5 }, 1);
      const ex2 = generateEQExercise({ level: 0.5 }, 2);

      expect(ex1.difficulty.centerFreq).not.toBe(ex2.difficulty.centerFreq);
    });

    it('should produce easier parameters at lower difficulty', () => {
      const easy = generateEQExercise({ level: 0.1 }, 100);
      const hard = generateEQExercise({ level: 0.9 }, 100);

      // Harder should have smaller gain (more subtle)
      expect(Math.abs(hard.difficulty.gainDb as number)).toBeLessThanOrEqual(
        Math.abs(easy.difficulty.gainDb as number) + 1
      );

      // Harder should have higher Q (narrower)
      expect(hard.difficulty.q as number).toBeGreaterThanOrEqual((easy.difficulty.q as number) - 1);
    });

    it('should include perceptual description', () => {
      const ex = generateEQExercise({ level: 0.5 }, 123);
      const description = ex.metadata.perceptualParams.description as string;
      expect(description).toBeDefined();
      expect(typeof description).toBe('string');
      expect(description.length).toBeGreaterThan(5);
    });
  });

  describe('validateABResponse', () => {
    it('should return true for correct answer', () => {
      const exercise = generateEQExercise({ level: 0.5 }, 1);
      exercise.correctAnswer = 'A';

      expect(validateABResponse(exercise, { type: 'ab-choice', choice: 'A' })).toBe(true);
      expect(validateABResponse(exercise, { type: 'ab-choice', choice: 'B' })).toBe(false);
    });
  });

  describe('validateAdjustMatchResponse', () => {
    it('should accept responses within tolerance', () => {
      const exercise = generateEQExercise({ level: 0.5 }, 1);
      const target = exercise.metadata.perceptualParams as EQPerceptualParams;

      const response = {
        type: 'adjust-match' as const,
        params: {
          gain: target.gainDb,
          freq: target.centerFreq,
          q: target.q,
        },
      };

      expect(validateAdjustMatchResponse(exercise, response)).toBe(true);
    });

    it('should reject responses outside tolerance', () => {
      const exercise = generateEQExercise({ level: 0.5 }, 1);
      const target = exercise.metadata.perceptualParams as EQPerceptualParams;

      const response = {
        type: 'adjust-match' as const,
        params: {
          gain: target.gainDb + 10, // Way off
          freq: target.centerFreq,
          q: target.q,
        },
      };

      expect(validateAdjustMatchResponse(exercise, response)).toBe(false);
    });
  });

  describe('estimateEQThreshold', () => {
    it('should return low confidence for few trials', () => {
      const trials: Trial[] = [
        {
          id: 1,
          timestamp: 1,
          moduleId: 'eq',
          seed: 1,
          difficulty: { level: 0.5 },
          response: { type: 'ab-choice', choice: 'A' },
          correct: true,
          reactionTime: 1000,
          difficultyLevel: 0.5,
        },
        {
          id: 2,
          timestamp: 2,
          moduleId: 'eq',
          seed: 2,
          difficulty: { level: 0.5 },
          response: { type: 'ab-choice', choice: 'B' },
          correct: false,
          reactionTime: 1000,
          difficultyLevel: 0.5,
        },
      ];

      const result = estimateEQThreshold(trials);
      expect(result.confidence).toBeLessThan(0.5);
      expect(result.trials).toBe(2);
    });

    it('should estimate threshold from reversals', () => {
      // Create trials with clear reversals
      const trials: Trial[] = [];
      let difficulty = 0.5;
      let correct = true;

      for (let i = 0; i < 20; i++) {
        trials.push({
          id: i,
          timestamp: i,
          moduleId: 'eq',
          seed: i,
          difficulty: { level: difficulty },
          response: { type: 'ab-choice', choice: correct ? 'A' : 'B' },
          correct,
          reactionTime: 1000,
          difficultyLevel: difficulty,
        });

        // Simulate staircase: reverse on each trial for testing
        correct = !correct;
        difficulty = correct ? Math.min(0.9, difficulty + 0.05) : Math.max(0.1, difficulty - 0.05);
      }

      const result = estimateEQThreshold(trials);
      expect(result.trials).toBe(20);
      expect(result.value).toBeGreaterThan(0);
      expect(result.value).toBeLessThan(1);
      expect(result.standardError).toBeGreaterThan(0);
    });
  });
});
