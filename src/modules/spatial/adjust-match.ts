import type { AudioBufferSpec, ExerciseInstance, SpatialProcessingParams } from '@/audio/types';

export interface SpatialAdjustValues {
  pan: number;
  width: number;
  correlation: number;
  /** Signed milliseconds; negative delays the left channel. */
  delay: number;
}

export const DEFAULT_SPATIAL_ADJUST_VALUES: SpatialAdjustValues = {
  pan: 0,
  width: 1,
  correlation: 1,
  delay: 0,
};

export function spatialValuesToProcessing(values: SpatialAdjustValues): SpatialProcessingParams {
  return {
    pan: values.pan,
    width: values.width,
    correlation: values.correlation,
    delayTime: Math.abs(values.delay) / 1000,
    delayChannel: values.delay < 0 ? 'left' : 'right',
  };
}

/** Render the user's spatial controls onto the exercise reference source. */
export function createSpatialAdjustMatchSpec(
  exercise: ExerciseInstance,
  values: SpatialAdjustValues
): AudioBufferSpec {
  const reference = exercise.reference;

  return {
    ...reference,
    processingChain: [{ type: 'spatial', params: spatialValuesToProcessing(values) }],
  };
}
