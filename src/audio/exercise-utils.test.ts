import { describe, it, expect } from 'vitest';
import {
  createRovingReferenceTestPair,
  createRovingReferenceTestPairWithProcessing,
  deriveRovingSeeds,
  ROVING_SEED_OFFSET,
} from './exercise-utils';

describe('exercise-utils — roving reference utilities', () => {
  describe('deriveRovingSeeds', () => {
    it('returns deterministic seed pair', () => {
      const [ref, test] = deriveRovingSeeds(42);
      expect(ref).toBe(42);
      expect(test).toBe(42 ^ 0x5555);
    });

    it('same base seed always produces same pair', () => {
      const [ref1, test1] = deriveRovingSeeds(100);
      const [ref2, test2] = deriveRovingSeeds(100);
      expect(ref1).toBe(ref2);
      expect(test1).toBe(test2);
    });

    it('different base seeds produce different pairs', () => {
      const [ref1, test1] = deriveRovingSeeds(1);
      const [ref2, test2] = deriveRovingSeeds(2);
      expect(ref1).not.toBe(ref2);
      expect(test1).not.toBe(test2);
    });

    it('reference and test seeds are never equal', () => {
      for (let i = 0; i < 100; i++) {
        const [ref, test] = deriveRovingSeeds(i);
        expect(ref).not.toBe(test);
      }
    });
  });

  describe('ROVING_SEED_OFFSET', () => {
    it('is 0x5555', () => {
      expect(ROVING_SEED_OFFSET).toBe(0x5555);
    });
  });

  describe('createRovingReferenceTestPair', () => {
    it('creates reference and test with different seeds', () => {
      const { reference, test } = createRovingReferenceTestPair(
        42,
        (s) => ({ type: 'noise', color: 'pink', duration: 2, seed: s }),
        (s) => ({ type: 'noise', color: 'pink', duration: 2, seed: s })
      );

      expect(reference.generator.seed).toBe(42);
      expect(test.generator.seed).toBe(42 ^ 0x5555);
      expect(reference.generator.seed).not.toBe(test.generator.seed);
    });

    it('both intervals have empty processing chains by default', () => {
      const { reference, test } = createRovingReferenceTestPair(
        42,
        (s) => ({ type: 'noise', color: 'pink', duration: 2, seed: s }),
        (s) => ({ type: 'noise', color: 'pink', duration: 2, seed: s })
      );

      expect(reference.processingChain).toEqual([]);
      expect(test.processingChain).toEqual([]);
    });

    it('is deterministic — same base seed produces identical exercises', () => {
      const ex1 = createRovingReferenceTestPair(
        42,
        (s) => ({ type: 'noise', color: 'pink', duration: 2, seed: s }),
        (s) => ({ type: 'noise', color: 'pink', duration: 2, seed: s })
      );
      const ex2 = createRovingReferenceTestPair(
        42,
        (s) => ({ type: 'noise', color: 'pink', duration: 2, seed: s }),
        (s) => ({ type: 'noise', color: 'pink', duration: 2, seed: s })
      );

      expect(ex1).toEqual(ex2);
    });
  });

  describe('createRovingReferenceTestPairWithProcessing', () => {
    it('applies processing chains to both intervals', () => {
      const refProcessing = [
        { type: 'biquad', params: { type: 'peaking', frequency: 1000, Q: 1, gain: 3 } },
      ];
      const testProcessing = [
        { type: 'biquad', params: { type: 'peaking', frequency: 1000, Q: 1, gain: 6 } },
      ];

      const { reference, test } = createRovingReferenceTestPairWithProcessing(
        42,
        (s) => ({ type: 'noise', color: 'pink', duration: 2, seed: s }),
        refProcessing,
        (s) => ({ type: 'noise', color: 'pink', duration: 2, seed: s }),
        testProcessing
      );

      expect(reference.generator.seed).toBe(42);
      expect(test.generator.seed).toBe(42 ^ 0x5555);
      expect(reference.processingChain).toEqual(refProcessing);
      expect(test.processingChain).toEqual(testProcessing);
    });

    it('is deterministic', () => {
      const refProcessing = [
        { type: 'biquad', params: { type: 'peaking', frequency: 1000, Q: 1, gain: 3 } },
      ];
      const testProcessing = [
        { type: 'biquad', params: { type: 'peaking', frequency: 1000, Q: 1, gain: 6 } },
      ];

      const ex1 = createRovingReferenceTestPairWithProcessing(
        42,
        (s) => ({ type: 'noise', color: 'pink', duration: 2, seed: s }),
        refProcessing,
        (s) => ({ type: 'noise', color: 'pink', duration: 2, seed: s }),
        testProcessing
      );
      const ex2 = createRovingReferenceTestPairWithProcessing(
        42,
        (s) => ({ type: 'noise', color: 'pink', duration: 2, seed: s }),
        refProcessing,
        (s) => ({ type: 'noise', color: 'pink', duration: 2, seed: s }),
        testProcessing
      );

      expect(ex1).toEqual(ex2);
    });
  });

  describe('Memorization attack resistance', () => {
    it('reference seed varies across trials — cannot memorize single reference', () => {
      const seeds = new Set<number>();
      for (let trial = 0; trial < 100; trial++) {
        const { reference } = createRovingReferenceTestPair(
          trial,
          (s) => ({ type: 'noise', color: 'pink', duration: 2, seed: s }),
          (s) => ({ type: 'noise', color: 'pink', duration: 2, seed: s })
        );
        seeds.add(reference.generator.seed as number);
      }
      // All 100 trials should have unique reference seeds
      expect(seeds.size).toBe(100);
    });

    it('test seed varies across trials', () => {
      const seeds = new Set<number>();
      for (let trial = 0; trial < 100; trial++) {
        const { test } = createRovingReferenceTestPair(
          trial,
          (s) => ({ type: 'noise', color: 'pink', duration: 2, seed: s }),
          (s) => ({ type: 'noise', color: 'pink', duration: 2, seed: s })
        );
        seeds.add(test.generator.seed as number);
      }
      expect(seeds.size).toBe(100);
    });

    it('reference and test seeds never collide for same trial', () => {
      for (let trial = 0; trial < 1000; trial++) {
        const { reference, test } = createRovingReferenceTestPair(
          trial,
          (s) => ({ type: 'noise', color: 'pink', duration: 2, seed: s }),
          (s) => ({ type: 'noise', color: 'pink', duration: 2, seed: s })
        );
        expect(reference.generator.seed).not.toBe(test.generator.seed);
      }
    });
  });
});
