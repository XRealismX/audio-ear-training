import type { AudioBufferSpec, ExerciseInstance, LevelProcessingParams } from '@/audio/types';

export interface LevelAdjustValues {
  gainDb: number;
  truePeak: number;
  crestFactor: number;
}

export const DEFAULT_LEVEL_ADJUST_VALUES: LevelAdjustValues = {
  gainDb: 0,
  truePeak: -1,
  crestFactor: 14,
};

/** Build an audible user-controlled variant of the exercise reference. */
export function createLevelAdjustMatchSpec(
  exercise: ExerciseInstance,
  values: LevelAdjustValues
): AudioBufferSpec {
  const reference = exercise.reference;
  const target = exercise.metadata.perceptualParams as {
    type?: 'match' | 'gain-stage' | 'peak' | 'crest';
    referenceLUFS?: number;
    referenceTruePeak?: number;
    referenceCrestFactor?: number;
  };
  const referenceLUFS = target.referenceLUFS ?? -20;
  const referenceTruePeak = target.referenceTruePeak ?? -1;
  const referenceCrestFactor = target.referenceCrestFactor ?? referenceTruePeak - referenceLUFS;
  let processing: LevelProcessingParams;

  switch (target.type) {
    case 'peak':
      processing = {
        targetLUFS: referenceLUFS,
        truePeak: values.truePeak,
        crestFactor: values.truePeak - referenceLUFS,
      };
      break;
    case 'crest':
      processing = {
        targetLUFS: referenceLUFS,
        truePeak: referenceLUFS + values.crestFactor,
        crestFactor: values.crestFactor,
      };
      break;
    default:
      processing = {
        targetLUFS: referenceLUFS + values.gainDb,
        truePeak: referenceTruePeak + values.gainDb,
        crestFactor: referenceCrestFactor,
      };
  }

  return {
    ...reference,
    processingChain: (reference.processingChain ?? []).map((node) =>
      node.type === 'level' ? { ...node, params: processing } : node
    ),
  };
}
