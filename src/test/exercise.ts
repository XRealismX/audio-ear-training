import type { ExerciseInstance } from '@/audio/types';

/** Remove the wall-clock timestamp when comparing seeded exercise content. */
export function deterministicExercise(exercise: ExerciseInstance): ExerciseInstance {
  return {
    ...exercise,
    metadata: { ...exercise.metadata, generatedAt: 0 },
  };
}
