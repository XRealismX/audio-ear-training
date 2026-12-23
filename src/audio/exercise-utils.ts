/**
 * Shared utilities for exercise generation.
 * Provides common patterns like roving reference to prevent memorization attacks.
 */

import type { AudioBufferSpec } from './types';

/**
 * Creates a roving reference/test pair with different noise seeds.
 *
 * This prevents users from memorizing a fixed reference stimulus.
 * Each trial gets a unique reference and test, both derived deterministically
 * from the base seed.
 *
 * @param baseSeed - Base seed for the trial
 * @param referenceGenerator - Function to create reference generator from seed
 * @param testGenerator - Function to create test generator from seed
 * @returns Object with reference and test AudioBufferSpecs
 */
export function createRovingReferenceTestPair(
  baseSeed: number,
  referenceGenerator: (seed: number) => AudioBufferSpec['generator'],
  testGenerator: (seed: number) => AudioBufferSpec['generator']
): { reference: AudioBufferSpec; test: AudioBufferSpec } {
  const referenceSeed = baseSeed;
  const testSeed = baseSeed ^ 0x5555; // Deterministic offset for well-separated RNG streams

  return {
    reference: {
      generator: referenceGenerator(referenceSeed),
      processingChain: [],
    },
    test: {
      generator: testGenerator(testSeed),
      processingChain: [],
    },
  };
}

/**
 * Creates a roving reference/test pair where both intervals get processing chains.
 *
 * @param baseSeed - Base seed for the trial
 * @param referenceGenerator - Function to create reference generator from seed
 * @param referenceProcessing - Processing chain for reference
 * @param testGenerator - Function to create test generator from seed
 * @param testProcessing - Processing chain for test
 * @returns Object with reference and test AudioBufferSpecs
 */
export function createRovingReferenceTestPairWithProcessing(
  baseSeed: number,
  referenceGenerator: (seed: number) => AudioBufferSpec['generator'],
  referenceProcessing: AudioBufferSpec['processingChain'],
  testGenerator: (seed: number) => AudioBufferSpec['generator'],
  testProcessing: AudioBufferSpec['processingChain']
): { reference: AudioBufferSpec; test: AudioBufferSpec } {
  const referenceSeed = baseSeed;
  const testSeed = baseSeed ^ 0x5555;

  return {
    reference: {
      generator: referenceGenerator(referenceSeed),
      processingChain: referenceProcessing,
    },
    test: {
      generator: testGenerator(testSeed),
      processingChain: testProcessing,
    },
  };
}

/**
 * Default seed offset used for roving reference.
 * 0x5555 = 0b0101010101010101 provides good bit-level separation.
 */
export const ROVING_SEED_OFFSET = 0x5555;

/**
 * Derives reference and test seeds from a base seed.
 *
 * @param baseSeed - Base seed
 * @returns [referenceSeed, testSeed]
 */
export function deriveRovingSeeds(baseSeed: number): [number, number] {
  return [baseSeed, baseSeed ^ ROVING_SEED_OFFSET];
}
