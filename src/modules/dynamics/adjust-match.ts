import type { AudioBufferSpec, CompressorParams, ExerciseInstance } from '@/audio/types';

export interface DynamicsAdjustValues {
  threshold: number;
  ratio: number;
  attack: number;
  release: number;
}

export const DEFAULT_DYNAMICS_ADJUST_VALUES: DynamicsAdjustValues = {
  threshold: -20,
  ratio: 2,
  attack: 30,
  release: 250,
};

/** Render the user's four dynamics controls onto the exercise reference source. */
export function createDynamicsAdjustMatchSpec(
  exercise: ExerciseInstance,
  values: DynamicsAdjustValues
): AudioBufferSpec {
  const reference = exercise.reference;
  const target = exercise.test;
  const targetNode = target.processingChain?.find((node) => node.type === 'compressor');
  const targetParams = targetNode?.params as CompressorParams | undefined;

  return {
    ...reference,
    processingChain: [
      {
        type: 'compressor',
        params: {
          threshold: values.threshold,
          ratio: values.ratio,
          attack: values.attack / 1000,
          release: values.release / 1000,
          knee: targetParams?.knee ?? 6,
          mode: targetParams?.mode ?? 'compressor',
        },
      },
    ],
  };
}
