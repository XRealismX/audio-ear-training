/**
 * Domain test specifications for the diagnostic battery.
 *
 * Each of the 10 domains defines:
 *  - which progression engine it uses (QUEST / Staircase / AFC-3 / FSRS / custom) and the
 *    guess rate implied by its interaction mode
 *  - a deterministic exercise generator: (level, seed) -> DiagnosticExercise
 *  - level -> physical JND/metric mapping
 *  - response validation
 *
 * Level convention (shared with @progression): level in [0,1], HIGHER = HARDER.
 */

import type { DiagnosticDomain, DifficultyParams, UserResponse } from '@/audio/types';
import type { EngineType } from '@/progression/types';
import { mulberry32 } from '@/progression/rng';
import {
  TIMBRE_CATEGORIES,
  TIMBRE_CATEGORY_LABELS,
  TIMBRE_SIMILARITY_LADDERS,
  TIMBRE_SOURCES,
  findTimbreSourceByStem,
  type TimbreSource,
} from '@/modules/timbre/sources';

// ============================================================================
// Types
// ============================================================================

export type InteractionMode = 'ab' | 'afc3' | 'afc4';
export type DiagnosticInterval = 'A' | 'B' | '1' | '2' | '3' | '4';
export type ReferenceMode = 'randomized' | 'fixed-a' | 'none';

const DIAGNOSTIC_INTERVALS: Record<InteractionMode, readonly DiagnosticInterval[]> = {
  ab: ['A', 'B'],
  afc3: ['1', '2', '3'],
  afc4: ['1', '2', '3', '4'],
};

export function diagnosticIntervals(mode: InteractionMode): readonly DiagnosticInterval[] {
  return DIAGNOSTIC_INTERVALS[mode];
}

export interface PhysicalJND {
  value: number;
  unit: string;
  label: string;
}

export interface DiagnosticExercise {
  domain: DiagnosticDomain;
  seed: number;
  level: number;
  interactionMode: InteractionMode;
  /** Physical stimulus parameters (human-readable for the UI). */
  stimulus: Record<string, number | string>;
  /** 'A' | 'B' for ab mode, '1' | '2' | '3' for afc3, '1' | '2' | '3' | '4' for afc4. */
  correctAnswer: DiagnosticInterval;
  /** Choice labels for identification domains (e.g. 4AFC source labels). */
  options?: readonly string[];
  /** Perceptual description of the reference interval. */
  referenceDescription: string;
  /** Perceptual description of the changed interval(s) or target source. */
  testDescription: string;
}

export interface DomainUiSpec {
  /** Prompt shown above the playback and answer controls during a trial. */
  trialPrompt: string;
  /** Accessible label for the answer radiogroup. */
  answerGroupLabel: string;
  /** Optional guidance inside the reference sound context callout. */
  referenceContextHint?: string;
  /** Display text for a single radio choice. */
  formatChoiceLabel: (label: DiagnosticInterval, exercise: DiagnosticExercise) => string;
  /** Feedback sentence summarizing the true answer after submitting. */
  formatAnswerSummary: (exercise: DiagnosticExercise) => string;
}

export interface DomainTestSpec {
  domain: DiagnosticDomain;
  name: string;
  description: string;
  engineType: EngineType;
  /** Guess rate for the engine's psychometric model. */
  guessRate: number;
  interactionMode: InteractionMode;
  /** How the reference stimulus is mapped to playback intervals. */
  referenceMode: ReferenceMode;
  /** Optional ordered item pool for FSRS-scheduled identification domains. */
  itemPool?: readonly string[];
  /** UI copy and formatting callbacks driven by the domain spec. */
  ui: DomainUiSpec;
  /** Rough information weight — higher = more foundational, tested earlier. */
  informationGain: number;
  /** Estimated minutes to run this domain's block in the diagnostic. */
  estimatedMinutes: number;
  minTrials: number;
  maxTrials: number;
  convergenceSE: number;
  /** Map a normalized level to a physical JND (delta magnitude) or metric. */
  levelToPhysical: (level: number) => PhysicalJND;
  /** Deterministically generate an exercise at a difficulty level. */
  generateExercise: (
    level: number,
    seed: number,
    difficulty?: DifficultyParams
  ) => DiagnosticExercise;
  /** Validate a user response against the exercise. */
  checkResponse: (exercise: DiagnosticExercise, response: UserResponse) => boolean;
  /** Plain-terms orientation shown before the domain's scored trials (issue #21). */
  intro: {
    /** What the intervals contain and how they are played. */
    whatYouHear: string;
    /** What differs between the reference and the changed interval. */
    whatChanges: string;
    /** The perceptual cue to attend to. */
    listenFor: string;
    /** How to respond in this domain's interaction mode. */
    howToAnswer: string;
    /** Plain-terms description of the unchanged reference sound (non-spoiler). */
    referenceSound: string;
  };
}

/**
 * Identify which rendered interval holds the unchanged reference sound, or
 * `null` for identification domains with no separate reference interval.
 * Fixed-A domains always place the reference in Interval A; randomized A/B
 * domains place the changed interval at `correctAnswer`; 3AFC domains have
 * two reference intervals and this returns the first one.
 */
export function getReferenceInterval(exercise: DiagnosticExercise): DiagnosticInterval | null {
  const spec = getDomainSpec(exercise.domain);
  if (spec.referenceMode === 'none') return null;
  if (spec.referenceMode === 'fixed-a') return 'A';
  if (exercise.interactionMode === 'ab') {
    return exercise.correctAnswer === 'A' ? 'B' : 'A';
  }
  return exercise.correctAnswer === '1' ? '2' : '1';
}

// ============================================================================
// Shared helpers
// ============================================================================

const STANDARD_AB_UI: DomainUiSpec = {
  trialPrompt: 'Listen to both intervals — which one contains the change?',
  answerGroupLabel: 'Which interval changed?',
  referenceContextHint:
    'One of Interval A or B matches the reference; the other contains the change. Replay the reference anytime to refresh your ear.',
  formatChoiceLabel: (label) => `Interval ${label}`,
  formatAnswerSummary: (exercise) => `The changed interval was ${exercise.correctAnswer}`,
};

const STANDARD_AFC3_UI: DomainUiSpec = {
  trialPrompt: 'Listen to all three intervals — which one is different?',
  answerGroupLabel: 'Which interval changed?',
  formatChoiceLabel: (label) => `Interval ${label}`,
  formatAnswerSummary: (exercise) => `The changed interval was ${exercise.correctAnswer}`,
};

const clamp = (value: number): number => Math.min(1, Math.max(0, value));

function abExercise(
  domain: DiagnosticDomain,
  level: number,
  seed: number,
  stimulus: Record<string, number | string>,
  referenceDescription: string,
  testDescription: string
): DiagnosticExercise {
  const rng = mulberry32(seed);
  // Randomize which interval (A or B) carries the change
  const changedIsA = rng() < 0.5;
  return {
    domain,
    seed,
    level,
    interactionMode: 'ab',
    stimulus,
    correctAnswer: changedIsA ? 'A' : 'B',
    referenceDescription,
    testDescription,
  };
}

function afc3Exercise(
  domain: DiagnosticDomain,
  level: number,
  seed: number,
  stimulus: Record<string, number | string>,
  referenceDescription: string,
  testDescription: string
): DiagnosticExercise {
  const rng = mulberry32(seed);
  const changedInterval = Math.floor(rng() * 3) + 1; // 1, 2 or 3
  return {
    domain,
    seed,
    level,
    interactionMode: 'afc3',
    stimulus,
    correctAnswer: diagnosticIntervals('afc3')[changedInterval - 1],
    referenceDescription,
    testDescription,
  };
}

function checkAB(exercise: DiagnosticExercise, response: UserResponse): boolean {
  return response.type === 'ab-choice' && response.choice === exercise.correctAnswer;
}

function checkAFC3(exercise: DiagnosticExercise, response: UserResponse): boolean {
  return response.type === 'forced-choice' && String(response.interval) === exercise.correctAnswer;
}

function checkMultipleChoice(exercise: DiagnosticExercise, response: UserResponse): boolean {
  const optionCount = exercise.options?.length ?? 4;
  return (
    response.type === 'multiple-choice' &&
    Number.isInteger(response.index) &&
    response.index >= 0 &&
    response.index < optionCount &&
    String(response.index + 1) === exercise.correctAnswer
  );
}

function shuffledSourceOptions(
  sources: readonly TimbreSource[],
  target: TimbreSource,
  rng: () => number
): { options: string[]; correctIndex: number } {
  const options = sources.map((source) => source.label);
  let correctIndex = sources.findIndex((source) => source.itemId === target.itemId);
  for (let index = options.length - 1; index > 0; index--) {
    const other = Math.floor(rng() * (index + 1));
    [options[index], options[other]] = [options[other], options[index]];
    if (correctIndex === index) correctIndex = other;
    else if (correctIndex === other) correctIndex = index;
  }
  return { options, correctIndex };
}

// Round-robin interleave all 16 stems across the 4 categories so even an
// 8-trial session hits every category twice and all 16 appear before repeating.
const INTERLEAVED_SOURCE_POOL: readonly string[] = (() => {
  const grouped = TIMBRE_CATEGORIES.map((category) =>
    TIMBRE_SOURCES.filter((source) => source.category === category).map((source) => source.itemId)
  );
  const maxLen = Math.max(...grouped.map((items) => items.length));
  const pool: string[] = [];
  for (let slot = 0; slot < maxLen; slot++) {
    for (const group of grouped) {
      if (slot < group.length) pool.push(group[slot]);
    }
  }
  return pool;
})();

// ============================================================================
// The 10 domain specs
// ============================================================================

export const DOMAIN_TESTS: DomainTestSpec[] = [
  {
    domain: 'frequency',
    name: 'Frequency Discrimination',
    description: 'Parametric EQ JND with swept center frequency (20 Hz – 20 kHz)',
    intro: {
      whatYouHear:
        'The same recording twice, back to back. One copy has a small EQ boost applied somewhere between 20 Hz and 20 kHz; the other is flat.',
      whatChanges:
        'A narrow parametric EQ boost at one center frequency. The boost gets smaller as the test narrows in on your threshold.',
      listenFor:
        'Tone color rather than loudness: the boosted version sounds slightly honky, thinner or brighter in one region of the spectrum.',
      howToAnswer: 'Pick the interval (A or B) that contains the EQ boost.',
      referenceSound: 'Unprocessed noise with neutral EQ — no boost or cut applied.',
    },
    engineType: 'quest',
    guessRate: 0.5, // 2AFC
    interactionMode: 'ab',
    referenceMode: 'randomized',
    ui: STANDARD_AB_UI,
    informationGain: 1.0,
    estimatedMinutes: 3,
    minTrials: 10,
    maxTrials: 30,
    convergenceSE: 0.1,
    levelToPhysical: (level) => ({
      value: round2(6 * (1 - level) + 0.25),
      unit: 'dB',
      label: 'EQ gain JND',
    }),
    generateExercise: (level, seed) => {
      const rng = mulberry32(seed ^ 0xf4e9);
      // Log-uniform sweep across the audible range so trials can't be predicted
      // from a handful of fixed bands.
      const centerFreq = Math.round(
        Math.exp(Math.log(200) + rng() * (Math.log(10000) - Math.log(200)))
      );
      const gainDb = 6 * (1 - level) + 0.25;
      const q = 1 + rng() * 2;
      const sign = rng() < 0.5 ? 1 : -1;
      return abExercise(
        'frequency',
        level,
        seed,
        { centerFreq, gainDb: round2(sign * gainDb), q: round2(q) },
        'Flat response (no EQ)',
        `${sign > 0 ? 'boost' : 'cut'} of ${round2(Math.abs(sign * gainDb))} dB at ${centerFreq} Hz, Q=${round2(q)}`
      );
    },
    checkResponse: checkAB,
  },
  {
    domain: 'level',
    name: 'Level / Loudness',
    description: 'LUFS and true-peak level JND',
    intro: {
      whatYouHear:
        'The same recording twice, back to back. One copy plays at a slightly different level than the other.',
      whatChanges:
        'The overall playback level by a small amount — from a few decibels down to a fraction of a decibel.',
      listenFor:
        'Loudness alone, not tone: ignore the character of the sound and judge only which version is louder or quieter.',
      howToAnswer: 'Pick the interval (A or B) whose level has been changed.',
      referenceSound: 'Baseline loudness level (-20 LUFS) before any gain change.',
    },
    engineType: 'staircase',
    guessRate: 0, // detection (same/different)
    interactionMode: 'ab',
    referenceMode: 'randomized',
    ui: STANDARD_AB_UI,
    informationGain: 0.95,
    estimatedMinutes: 2,
    minTrials: 8,
    maxTrials: 30,
    convergenceSE: 0.08,
    levelToPhysical: (level) => ({
      value: round2(6 * (1 - level) + 0.1),
      unit: 'dB',
      label: 'LUFS JND',
    }),
    generateExercise: (level, seed) => {
      const deltaDb = 6 * (1 - level) + 0.1;
      return abExercise(
        'level',
        level,
        seed,
        { deltaDb: round2(deltaDb), targetLufs: -20 },
        'Reference loudness (-20 LUFS)',
        `${deltaDb > 0 ? 'Louder' : 'Quieter'} by ${round2(Math.abs(deltaDb))} dB`
      );
    },
    checkResponse: checkAB,
  },
  {
    domain: 'pitch',
    name: 'Pitch Accuracy',
    description: 'Cents deviation JND (tuning discrimination)',
    intro: {
      whatYouHear: 'Two short tones, one in each interval. Both sit near the same pitch.',
      whatChanges:
        'One tone is exactly in tune; the other is detuned by a small number of cents, sharp or flat.',
      listenFor:
        'Steadiness: the detuned tone can sound slightly unstable or restless next to the in-tune one.',
      howToAnswer: 'Pick the interval (A or B) whose tone is out of tune.',
      referenceSound: 'In-tune reference sine tone at the trial’s target pitch.',
    },
    engineType: 'staircase',
    guessRate: 0,
    interactionMode: 'ab',
    referenceMode: 'randomized',
    ui: STANDARD_AB_UI,
    informationGain: 0.9,
    estimatedMinutes: 2,
    minTrials: 8,
    maxTrials: 30,
    convergenceSE: 0.08,
    levelToPhysical: (level) => ({
      value: round2(100 * (1 - level) + 1),
      unit: 'cents',
      label: 'pitch JND',
    }),
    generateExercise: (level, seed) => {
      const rng = mulberry32(seed ^ 0x9171c4);
      const baseFreq = 200 + rng() * 800; // 200-1000 Hz
      const cents = 100 * (1 - level) + 1;
      const direction = rng() < 0.5 ? 1 : -1;
      const detuned = baseFreq * Math.pow(2, (direction * cents) / 1200);
      return abExercise(
        'pitch',
        level,
        seed,
        { baseFreq: round2(baseFreq), detunedFreq: round2(detuned), cents: round2(cents) },
        `${round2(baseFreq)} Hz sine (in tune)`,
        `${round2(detuned)} Hz sine (${round2(cents)} cents ${direction > 0 ? 'sharp' : 'flat'})`
      );
    },
    checkResponse: checkAB,
  },
  {
    domain: 'dynamics',
    name: 'Dynamics Perception',
    description: 'Compression threshold / ratio / attack / release JND',
    intro: {
      whatYouHear:
        'The same recording twice, back to back. One copy is compressed; the other is not.',
      whatChanges:
        'A compressor on one version. As the test gets harder, the gain reduction becomes smaller and subtler.',
      listenFor:
        'How the loud parts behave: compression pulls peaks down, evens out the volume and can add a slight pumping movement.',
      howToAnswer: 'Pick the interval (A or B) that is compressed.',
      referenceSound: 'Uncompressed signal with full natural transient peaks.',
    },
    engineType: 'staircase',
    guessRate: 0,
    interactionMode: 'ab',
    referenceMode: 'randomized',
    ui: STANDARD_AB_UI,
    informationGain: 0.85,
    estimatedMinutes: 3,
    minTrials: 8,
    maxTrials: 30,
    convergenceSE: 0.08,
    levelToPhysical: (level) => ({
      value: round2(12 * (1 - level) + 0.5),
      unit: 'dB',
      label: 'gain-reduction JND',
    }),
    generateExercise: (level, seed) => {
      const rng = mulberry32(seed ^ 0xd9a2);
      const grDb = 12 * (1 - level) + 0.5;
      const ratio = 2 + rng() * 8;
      const attack = 1 + rng() * 50;
      const release = 50 + rng() * 1000;
      return abExercise(
        'dynamics',
        level,
        seed,
        {
          gainReductionDb: round2(grDb),
          ratio: round2(ratio),
          attackMs: round2(attack),
          releaseMs: round2(release),
        },
        'Uncompressed signal',
        `Compressed: ${round2(grDb)} dB gain reduction, ${round2(ratio)}:1, ${round2(attack)} ms attack, ${round2(release)} ms release`
      );
    },
    checkResponse: checkAB,
  },
  {
    domain: 'spatial',
    name: 'Spatial Imaging',
    description: 'Panning angle, stereo width, phase correlation JND (3AFC)',
    intro: {
      whatYouHear:
        'Three recordings of the same source. Two are panned exactly to the center; one is panned slightly to the left or right.',
      whatChanges:
        'The panned version sits off-center by a small angle. The angle shrinks as the test homes in on your threshold.',
      listenFor:
        'Position in the stereo field: judge whether the source sits dead center or leans to one side.',
      howToAnswer: 'Choose the interval (1, 2 or 3) whose source is not centered.',
      referenceSound: 'Center-panned mono source sitting dead center between left and right.',
    },
    engineType: 'afc',
    guessRate: 1 / 3, // 3AFC
    interactionMode: 'afc3',
    referenceMode: 'randomized',
    ui: STANDARD_AFC3_UI,
    informationGain: 0.8,
    estimatedMinutes: 2,
    minTrials: 10,
    maxTrials: 40,
    convergenceSE: 0.1,
    levelToPhysical: (level) => ({
      value: round2(60 * (1 - level) + 1),
      unit: '°',
      label: 'pan-angle JND',
    }),
    generateExercise: (level, seed) => {
      const rng = mulberry32(seed ^ 0x5a07);
      const panDegrees = 60 * (1 - level) + 1;
      const direction = rng() < 0.5 ? -1 : 1; // L or R
      return afc3Exercise(
        'spatial',
        level,
        seed,
        { panDegrees: round2(direction * panDegrees) },
        'Center-panned source (0°)',
        `Source panned ${round2(Math.abs(panDegrees))}° to the ${direction < 0 ? 'left' : 'right'}`
      );
    },
    checkResponse: checkAFC3,
  },
  {
    domain: 'spectral',
    name: 'Spectral Balance',
    description: 'Tilt EQ / shelf gain JND (broadband balance)',
    intro: {
      whatYouHear:
        'The same full-range recording twice, back to back. One copy has a broad EQ tilt; the other is flat.',
      whatChanges:
        'A wide shelf that lifts or cuts everything above or below a crossover point — the whole spectrum leans darker or brighter, never at one single spot.',
      listenFor:
        'Overall balance: does one version lean brighter or darker across the entire sound, rather than changing in one narrow region?',
      howToAnswer: 'Pick the interval (A or B) with the shelving EQ applied.',
      referenceSound: 'Unprocessed full-range noise with neutral broadband balance.',
    },
    engineType: 'staircase',
    guessRate: 0,
    interactionMode: 'ab',
    referenceMode: 'randomized',
    ui: STANDARD_AB_UI,
    informationGain: 0.75,
    estimatedMinutes: 2,
    minTrials: 8,
    maxTrials: 30,
    convergenceSE: 0.08,
    levelToPhysical: (level) => ({
      value: round2(8 * (1 - level) + 0.3),
      unit: 'dB',
      label: 'shelf/tilt JND',
    }),
    generateExercise: (level, seed) => {
      const rng = mulberry32(seed ^ 0x5e17);
      const shelfDb = 8 * (1 - level) + 0.3;
      const highShelf = rng() < 0.5;
      // Sweep the shelf turnover point instead of fixed 200 Hz / 6 kHz.
      const freq = highShelf ? Math.round(3000 + rng() * 7000) : Math.round(80 + rng() * 320);
      return abExercise(
        'spectral',
        level,
        seed,
        { shelfDb: round2(shelfDb), type: highShelf ? 'highshelf' : 'lowshelf', freq },
        'Flat spectral balance',
        `${highShelf ? 'High' : 'Low'} shelf ${shelfDb > 0 ? 'boost' : 'cut'} of ${round2(Math.abs(shelfDb))} dB at ${freq} Hz`
      );
    },
    checkResponse: checkAB,
  },
  {
    domain: 'temporal',
    name: 'Temporal Resolution',
    description: 'Delay time / pre-delay JND',
    intro: {
      whatYouHear:
        'The same recording twice, back to back. One copy is doubled with a very short delayed copy of itself; the other is dry.',
      whatChanges:
        'The delay time — from an audible slap echo down to a few milliseconds that blend into the original.',
      listenFor:
        'Coloration rather than echo: very short delays make the sound thinner, hollow or smeared instead of producing a distinct repeat.',
      howToAnswer: 'Pick the interval (A or B) that contains the delayed copy.',
      referenceSound: 'Dry signal with no delayed copy or comb filtering.',
    },
    engineType: 'quest',
    guessRate: 0.5, // 2AFC
    interactionMode: 'ab',
    referenceMode: 'randomized',
    ui: STANDARD_AB_UI,
    informationGain: 0.7,
    estimatedMinutes: 2,
    minTrials: 10,
    maxTrials: 30,
    convergenceSE: 0.1,
    levelToPhysical: (level) => ({
      value: round2(20 * (1 - level) + 0.2),
      unit: 'ms',
      label: 'delay-time JND',
    }),
    generateExercise: (level, seed) => {
      const delayMs = 20 * (1 - level) + 0.2;
      return abExercise(
        'temporal',
        level,
        seed,
        { delayMs: round2(delayMs) },
        'No delay (dry signal)',
        `Delayed copy at ${round2(delayMs)} ms`
      );
    },
    checkResponse: checkAB,
  },
  {
    domain: 'timbre-discrimination',
    name: 'Timbre Discrimination',
    description: 'Same/different within-category timbre discrimination across similarity rungs',
    intro: {
      whatYouHear:
        'A short recording of one source, then a second recording that either repeats the exact same source or swaps it for another source from the same family.',
      whatChanges:
        'Interval B either repeats Interval A identically or uses a different source from the same category (mic placement, amp model, synth patch, or instrument). As difficulty increases, the paired sources become more similar.',
      listenFor:
        'Subtle timbral character — brightness, distance, harmonic texture, and resonance — rather than loudness alone.',
      howToAnswer: 'Answer A if the source timbre is the same, B if it is different.',
      referenceSound: 'Original source recording — Interval A always plays this reference.',
    },
    engineType: 'quest',
    guessRate: 0.5,
    interactionMode: 'ab',
    referenceMode: 'fixed-a',
    ui: {
      trialPrompt:
        'Does interval B have the same source timbre as interval A? Select A for same or B for different.',
      answerGroupLabel: 'Was the timbre the same or different?',
      referenceContextHint:
        'Interval A is always the reference sound. Compare Interval B against it to decide whether the source is the same or different.',
      formatChoiceLabel: (label) => (label === 'A' ? 'A — Same timbre' : 'B — Different timbre'),
      formatAnswerSummary: (exercise) =>
        `The timbre was ${exercise.correctAnswer === 'A' ? 'the same (A)' : 'different (B)'}`,
    },
    informationGain: 0.6,
    estimatedMinutes: 2,
    minTrials: 8,
    maxTrials: 24,
    convergenceSE: 0.12,
    levelToPhysical: (level) => ({
      value: round2(1 + 5 * (1 - clamp(level))),
      unit: '/ 6',
      label: 'discrimination rung',
    }),
    generateExercise: (level, seed) => {
      const rng = mulberry32(seed ^ 0x71b3);
      const rung = Math.min(6, Math.max(1, Math.round(1 + 5 * (1 - clamp(level)))));
      const category = TIMBRE_CATEGORIES[Math.floor(rng() * TIMBRE_CATEGORIES.length)];
      const [stemA, stemB] = TIMBRE_SIMILARITY_LADDERS[category][rung - 1];
      const flip = rng() < 0.5;
      const source = findTimbreSourceByStem(category, flip ? stemB : stemA)!;
      const distractor = findTimbreSourceByStem(category, flip ? stemA : stemB)!;
      const same = rng() < 0.5;
      const testSource = same ? source : distractor;
      const categoryLabel = TIMBRE_CATEGORY_LABELS[category];
      return {
        domain: 'timbre-discrimination',
        seed,
        level,
        interactionMode: 'ab',
        correctAnswer: same ? 'A' : 'B',
        stimulus: {
          category,
          rung,
          itemId: source.itemId,
          sourceStemId: source.stemId,
          testItemId: testSource.itemId,
          testStemId: testSource.stemId,
          match: same ? 'same' : 'different',
          variation: 0,
        },
        referenceDescription: `Reference ${categoryLabel}: ${source.label}`,
        testDescription: `${same ? 'Same' : 'Different'} ${categoryLabel}: ${testSource.label}`,
      };
    },
    checkResponse: checkAB,
  },
  {
    domain: 'source-identification',
    name: 'Source Identification',
    description:
      '4AFC source identification across mic placements, amp models, synth patches, and instruments',
    intro: {
      whatYouHear:
        'A single short recording drawn from one of four families: microphone placements, amplifier models, synth patches, or instruments.',
      whatChanges:
        'Each trial presents a different source from the 16-stem library and asks you to identify it from the four options in its family.',
      listenFor:
        'Distinctive tonal cues such as room distance, overdrive harmonics, envelope shape, or acoustic body resonance.',
      howToAnswer: 'Select which of the four options (1–4) matches the sound you heard.',
      referenceSound: 'Example source recording from the 16-stem library.',
    },
    engineType: 'fsrs',
    guessRate: 0.25,
    interactionMode: 'afc4',
    referenceMode: 'none',
    itemPool: INTERLEAVED_SOURCE_POOL,
    ui: {
      trialPrompt: 'Listen to the sound — which source produced it?',
      answerGroupLabel: 'Which source was played?',
      formatChoiceLabel: (label, exercise) =>
        `${label} — ${exercise.options?.[Number(label) - 1] ?? `Option ${label}`}`,
      formatAnswerSummary: (exercise) =>
        `The source was ${exercise.options?.[Number(exercise.correctAnswer) - 1] ?? exercise.correctAnswer} (Option ${exercise.correctAnswer})`,
    },
    informationGain: 0.6,
    estimatedMinutes: 2,
    minTrials: 8,
    maxTrials: 24,
    convergenceSE: 0.12,
    levelToPhysical: (level) => ({
      value: round2(clamp(level) * 100),
      unit: '%',
      label: 'identification accuracy',
    }),
    generateExercise: (level, seed, difficulty = {}) => {
      const rng = mulberry32(seed ^ 0x50c1);
      const scheduled = TIMBRE_SOURCES.find((source) => source.itemId === difficulty.itemId);
      const target = scheduled ?? TIMBRE_SOURCES[Math.floor(rng() * TIMBRE_SOURCES.length)];
      const categorySources = TIMBRE_SOURCES.filter(
        (source) => source.category === target.category
      );
      const { options, correctIndex } = shuffledSourceOptions(categorySources, target, rng);
      const categoryLabel = TIMBRE_CATEGORY_LABELS[target.category];
      return {
        domain: 'source-identification',
        seed,
        level,
        interactionMode: 'afc4',
        correctAnswer: diagnosticIntervals('afc4')[correctIndex],
        options,
        stimulus: {
          category: target.category,
          itemId: target.itemId,
          sourceStemId: target.stemId,
          sourceLabel: target.label,
          variation: 0,
        },
        referenceDescription: `${categoryLabel} source`,
        testDescription: `Source: ${target.label} (${categoryLabel})`,
      };
    },
    checkResponse: checkMultipleChoice,
  },
  {
    domain: 'mix',
    name: 'Mix Balance & Masking',
    description: 'Relative-track level and frequency-conflict detection',
    intro: {
      whatYouHear:
        'A short multitrack mix played twice, with the balance of several instruments in play.',
      whatChanges:
        'In one version a single track has been nudged up or down in level, or is being masked by a neighboring track in the same frequency range. The other version is the balanced reference.',
      listenFor:
        'Whether any one instrument sits wrong: too loud, too quiet, or buried under a neighboring part.',
      howToAnswer: 'Pick the interval (A or B) whose mix balance has been changed.',
      referenceSound: 'Balanced multitrack mix with every instrument sitting at even level.',
    },
    engineType: 'custom',
    guessRate: 0.5,
    interactionMode: 'ab',
    referenceMode: 'randomized',
    ui: STANDARD_AB_UI,
    informationGain: 0.6,
    estimatedMinutes: 3,
    minTrials: 8,
    maxTrials: 24,
    convergenceSE: 0.12,
    levelToPhysical: (level) => ({
      value: round2(12 * (1 - level) + 0.5),
      unit: 'dB',
      label: 'relative-level JND',
    }),
    generateExercise: (level, seed, difficulty = {}) => {
      const rng = mulberry32(seed ^ 0x31ba);
      const balanceLevel =
        typeof difficulty.balanceLevel === 'number' ? difficulty.balanceLevel : level;
      const maskingLevel =
        typeof difficulty.maskingLevel === 'number' ? difficulty.maskingLevel : level;
      const focus =
        difficulty.focus === 'balance' || difficulty.focus === 'masking'
          ? difficulty.focus
          : rng() < 0.5
            ? 'balance'
            : 'masking';
      const magnitude =
        focus === 'balance' ? 12 * (1 - balanceLevel) + 0.5 : 10 * (1 - maskingLevel) + 0.5;
      const direction = focus === 'masking' || rng() < 0.5 ? -1 : 1;
      const trackCount = 4 + Math.floor(rng() * 5);
      return abExercise(
        'mix',
        level,
        seed,
        {
          balanceLevel: round2(balanceLevel),
          maskingLevel: round2(maskingLevel),
          focus,
          trackCount,
          // Target any track in the mix, not just the first four.
          targetTrack: Math.floor(rng() * trackCount),
          changeDb: round2(direction * magnitude),
        },
        'Balanced multitrack reference',
        `${focus === 'masking' ? 'Masked track' : 'Track level'} changed by ${round2(direction * magnitude)} dB`
      );
    },
    checkResponse: checkAB,
  },
];

export const DOMAIN_SPEC: Record<DiagnosticDomain, DomainTestSpec> = Object.fromEntries(
  DOMAIN_TESTS.map((s) => [s.domain, s])
) as Record<DiagnosticDomain, DomainTestSpec>;

export function getDomainSpec(domain: DiagnosticDomain): DomainTestSpec {
  const spec = DOMAIN_SPEC[domain];
  if (!spec) throw new Error(`Unknown diagnostic domain: ${domain}`);
  return spec;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
