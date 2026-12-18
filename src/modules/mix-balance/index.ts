/** Mix Balance Trainer — multitrack relative-level and frequency-masking practice. */

import type {
  AudioBufferSpec,
  DifficultyParams,
  ExerciseInstance,
  MixBalanceAssessment,
  MixTrackSpec,
  ThresholdEstimate,
  TrainingModule,
  Trial,
  UserResponse,
} from '@/audio/types';
import { ParetoFrontierEngine, type ParetoAxis } from '@/progression/pareto-engine';
import { mulberry32 } from '@/progression/rng';

const TRACKS: readonly MixTrackSpec[] = [
  { id: 'kick', label: 'Kick', frequency: 65, pan: 0, waveform: 'sine' },
  { id: 'bass', label: 'Bass', frequency: 98, pan: -0.1, waveform: 'triangle' },
  { id: 'guitar', label: 'Guitar', frequency: 220, pan: -0.55, waveform: 'sawtooth' },
  { id: 'keys', label: 'Keys', frequency: 330, pan: 0.45, waveform: 'triangle' },
  { id: 'vocal', label: 'Vocal', frequency: 440, pan: 0, waveform: 'sine' },
  { id: 'synth', label: 'Synth lead', frequency: 660, pan: 0.6, waveform: 'sawtooth' },
  { id: 'strings', label: 'Strings', frequency: 880, pan: -0.4, waveform: 'sine' },
  { id: 'hats', label: 'Hi-hats', frequency: 6000, pan: 0.35, waveform: 'noise' },
];

const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value));
const round = (value: number, places = 3) => Number(value.toFixed(places));

function shuffledTracks(rng: () => number, count: number): MixTrackSpec[] {
  const tracks = TRACKS.map((track) => ({ ...track }));
  for (let index = tracks.length - 1; index > 0; index--) {
    const other = Math.floor(rng() * (index + 1));
    [tracks[index], tracks[other]] = [tracks[other], tracks[index]];
  }
  return tracks.slice(0, count);
}

function nearestConflictTrack(tracks: MixTrackSpec[], targetIndex: number): number {
  const targetFrequency = tracks[targetIndex].frequency;
  let bestIndex = targetIndex === 0 ? 1 : 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  tracks.forEach((track, index) => {
    if (index === targetIndex) return;
    const distance = Math.abs(Math.log2(track.frequency / targetFrequency));
    if (distance < bestDistance) {
      bestDistance = distance;
      bestIndex = index;
    }
  });
  return bestIndex;
}

export function generateMixBalanceExercise(
  difficulty: DifficultyParams,
  seed: number
): ExerciseInstance {
  const level = clamp(typeof difficulty.level === 'number' ? difficulty.level : 0.5);
  const balanceLevel = clamp(
    typeof difficulty.balanceLevel === 'number' ? difficulty.balanceLevel : level
  );
  const maskingLevel = clamp(
    typeof difficulty.maskingLevel === 'number' ? difficulty.maskingLevel : level
  );
  const rng = mulberry32(seed);
  const trackCount = 4 + Math.floor(rng() * 3 + level * 2);
  const tracks = shuffledTracks(rng, trackCount);
  const focus: ParetoAxis =
    difficulty.focus === 'balance' || difficulty.focus === 'masking'
      ? difficulty.focus
      : rng() < 0.5
        ? 'balance'
        : 'masking';
  const targetTrackIndex = Math.floor(rng() * trackCount);
  const conflictTrackIndex = nearestConflictTrack(tracks, targetTrackIndex);
  const baseLevels = tracks.map(() => round(-24 + rng() * 10, 1));
  const targetLevels = [...baseLevels];
  const changeDb =
    focus === 'balance'
      ? (rng() < 0.5 ? -1 : 1) * round(12 - balanceLevel * 9 + rng() * 3, 1)
      : -round(10 - maskingLevel * 7 + rng() * 2, 1);
  targetLevels[targetTrackIndex] = round(
    clamp(targetLevels[targetTrackIndex] + changeDb, -42, 3),
    1
  );
  const assessment: MixBalanceAssessment =
    focus === 'masking' ? 'masked' : changeDb > 0 ? 'too-loud' : 'too-quiet';
  const conflictFrequency = Math.sqrt(
    tracks[targetTrackIndex].frequency * tracks[conflictTrackIndex].frequency
  );
  const testTracks = tracks.map((track, index) => {
    if (focus !== 'masking' || (index !== targetTrackIndex && index !== conflictTrackIndex)) {
      return { ...track };
    }
    const isTarget = index === targetTrackIndex;
    return {
      ...track,
      processing: {
        type: 'peaking' as const,
        frequency: round(conflictFrequency, 1),
        Q: 1.2,
        gain: round((isTarget ? -1 : 1) * (3 + maskingLevel * 6), 1),
      },
    };
  });
  const answerRng = mulberry32(seed ^ 0xa5a5);
  const correctInterval = answerRng() < 0.5 ? 1 : 2;
  const targetLabel = tracks[targetTrackIndex].label;
  const description =
    focus === 'balance'
      ? `${targetLabel} is ${Math.abs(changeDb).toFixed(1)} dB ${changeDb > 0 ? 'too loud' : 'too quiet'} in a ${trackCount}-track balance`
      : `${targetLabel} is masked by ${tracks[conflictTrackIndex].label}; relative level ${Math.abs(changeDb).toFixed(1)} dB lower in the conflicting band`;
  const generator = (
    levels: number[],
    trackSpecs: MixTrackSpec[] = tracks
  ): AudioBufferSpec['generator'] => ({
    type: 'mix',
    tracks: trackSpecs,
    levels,
    duration: 2.2,
    seed,
  });
  return {
    id: `mix-balance:${level.toFixed(3)}:${seed}`,
    moduleId: 'mix-balance',
    seed,
    difficulty: {
      level,
      balanceLevel,
      maskingLevel,
      focus,
      trackCount,
      targetTrackIndex,
      changeDb,
      assessment,
    },
    reference: { generator: generator(baseLevels), processingChain: [] },
    test: { generator: generator(targetLevels, testTracks), processingChain: [] },
    correctAnswer: correctInterval === 1 ? 'A' : 'B',
    metadata: {
      generatedAt: Date.now(),
      generatorVersion: '1.0.0',
      correctInterval,
      targetTrackIndex,
      assessment,
      conflictTrackIndex: focus === 'masking' ? conflictTrackIndex : undefined,
      conflictFrequency: focus === 'masking' ? conflictFrequency : undefined,
      trackLabels: tracks.map((track) => track.label),
      trackIds: tracks.map((track) => track.id),
      baseLevels,
      targetLevels,
      frequencyConflict: focus === 'masking',
      perceptualParams: { description, focus, targetTrackIndex, changeDb },
    },
  };
}

export function validateMixBalanceResponse(
  exercise: ExerciseInstance,
  response: UserResponse
): boolean {
  if (response.type === 'forced-choice') return false;
  if (response.type === 'mix-identification') {
    return (
      (response.interval === 1 || response.interval === 2) &&
      response.interval === exercise.metadata.correctInterval &&
      Number.isInteger(response.trackIndex) &&
      response.trackIndex === exercise.metadata.targetTrackIndex &&
      response.assessment === exercise.metadata.assessment
    );
  }
  if (response.type !== 'adjust-match') return false;
  const targetLevels = exercise.metadata.targetLevels;
  if (!Array.isArray(targetLevels) || targetLevels.length < 4 || targetLevels.length > 8) {
    return false;
  }
  if (Object.keys(response.params).some((key) => !/^track\d+$/.test(key))) return false;
  return targetLevels.every((target, index) => {
    if (typeof target !== 'number' || !Number.isFinite(target)) return false;
    const guess = response.params[`track${index}`];
    return Number.isFinite(guess) && guess >= -48 && guess <= 6 && Math.abs(guess - target) <= 1.5;
  });
}

export const mixBalanceModule: TrainingModule = {
  id: 'mix-balance',
  domain: 'mix',
  name: 'Mix Balance Trainer',
  description: 'Relative levels, loud/quiet tracks, and frequency masking in 4-8 track mixes',
  generateExercise: generateMixBalanceExercise,
  getInteractionModes: () => ['adjust', 'choice'],
  createProgressionEngine: () => new ParetoFrontierEngine('mix-balance'),
  validateResponse: validateMixBalanceResponse,
  estimateThreshold: (history: Trial[]): ThresholdEstimate =>
    new ParetoFrontierEngine('mix-balance').estimateThreshold(history),
};
