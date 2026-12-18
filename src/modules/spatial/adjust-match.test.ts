import { describe, expect, it } from 'vitest';
import type { SpatialProcessingParams } from '@/audio/types';
import { generateSpatialExercise } from './index';
import { createSpatialAdjustMatchSpec, DEFAULT_SPATIAL_ADJUST_VALUES } from './adjust-match';

describe('Spatial Adjust & Match preview', () => {
  it('renders the user controls onto the same reference source and preserves delay direction', () => {
    const exercise = generateSpatialExercise({ level: 0.5 }, 42);
    const spec = createSpatialAdjustMatchSpec(exercise, {
      pan: -0.35,
      width: 0.62,
      correlation: 0.41,
      delay: -2.5,
    });
    const node = spec.processingChain?.[0];

    expect(spec.generator).toEqual(exercise.reference.generator);
    expect(spec.processingChain).toHaveLength(1);
    expect(node?.type).toBe('spatial');
    expect(node?.params as SpatialProcessingParams).toEqual({
      pan: -0.35,
      width: 0.62,
      correlation: 0.41,
      delayTime: 0.0025,
      delayChannel: 'left',
    });
    expect(DEFAULT_SPATIAL_ADJUST_VALUES).toEqual({
      pan: 0,
      width: 1,
      correlation: 1,
      delay: 0,
    });
  });
});
