/**
 * Domain test specifications for the diagnostic battery.
 *
 * Each of the 7 domains defines:
 *  - which progression engine it uses (QUEST / Staircase / AFC-3) and the
 *    guess rate implied by its interaction mode
 *  - a deterministic exercise generator: (level, seed) -> DiagnosticExercise
 *  - level -> physical JND mapping (higher level = harder = smaller JND)
 *  - response validation
 *
 * Level convention (shared with @progression): level in [0,1], HIGHER = HARDER.
 */

import type { DifficultyParams, TrainingDomain, UserResponse } from '@/audio/types';
import type { EngineType } from '@/progression/types';
import { mulberry32 } from '@/progression/rng';

// ============================================================================
// Types
// ============================================================================

export type InteractionMode = 'ab' | 'afc3';
export type DiagnosticInterval = 'A' | 'B' | '1' | '2' | '3';

const DIAGNOSTIC_INTERVALS: Record<InteractionMode, readonly DiagnosticInterval[]> = {
  ab: ['A', 'B'],
  afc3: ['1', '2', '3'],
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
  domain: TrainingDomain;
  seed: number;
  level: number;
  interactionMode: InteractionMode;
  /** Physical stimulus parameters (human-readable for the UI). */
  stimulus: Record<string, number | string>;
  /** 'A' | 'B' for ab mode, '1' | '2' | '3' for afc3. */
  correctAnswer: DiagnosticInterval;
  /** Perceptual description of the reference interval. */
  referenceDescription: string;
  /** Perceptual description of the changed interval(s). */
  testDescription: string;
}

export interface DomainTestSpec {
  domain: TrainingDomain;
  name: string;
  description: string;
  engineType: EngineType;
  /** Guess rate for the engine's psychometric model. */
  guessRate: number;
  interactionMode: InteractionMode;
  /** Rough information weight — higher = more foundational, tested earlier. */
  informationGain: number;
  /** Estimated minutes to run this domain's block in the diagnostic. */
  estimatedMinutes: number;
  minTrials: number;
  maxTrials: number;
  convergenceSE: number;
  /** Map a normalized level to a physical JND (delta magnitude). */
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
 * Identify which rendered interval holds the unchanged reference sound.
 * Timbre always places the reference in Interval A; other A/B domains place
 * the changed interval at `correctAnswer`; 3AFC domains have two reference
 * intervals and this returns the first one.
 */
export function getReferenceInterval(exercise: DiagnosticExercise): DiagnosticInterval {
  if (exercise.domain === 'timbre') return 'A';
  if (exercise.interactionMode === 'ab') {
    return exercise.correctAnswer === 'A' ? 'B' : 'A';
  }
  return exercise.correctAnswer === '1' ? '2' : '1';
}

// ============================================================================
// Shared helpers
// ============================================================================

function abExercise(
  domain: TrainingDomain,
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
  domain: TrainingDomain,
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

// ============================================================================
// The 9 domain specs
// ============================================================================

const TIMBRE_DIAGNOSTIC_SOURCES = [
  {
    itemId: 'mic-placement:close-mic',
    category: 'mic-placement',
    stemId: 'close-mic',
    label: 'Close microphone',
  },
  {
    itemId: 'mic-placement:far-room',
    category: 'mic-placement',
    stemId: 'far-room',
    label: 'Room microphone',
  },
  {
    itemId: 'amp-sim:clean-warm',
    category: 'amp-sim',
    stemId: 'clean-warm',
    label: 'Clean tube amp',
  },
  {
    itemId: 'amp-sim:bright-lead',
    category: 'amp-sim',
    stemId: 'bright-lead',
    label: 'High-gain amp',
  },
  {
    itemId: 'synth-patch:warm-pad',
    category: 'synth-patch',
    stemId: 'warm-pad',
    label: 'Warm pad',
  },
  {
    itemId: 'synth-patch:bright-supersaw',
    category: 'synth-patch',
    stemId: 'bright-supersaw',
    label: 'Supersaw',
  },
  {
    itemId: 'instrument:instrument-piano',
    category: 'instrument',
    stemId: 'instrument-piano',
    label: 'Piano',
  },
  {
    itemId: 'instrument:instrument-drums',
    category: 'instrument',
    stemId: 'instrument-drums',
    label: 'Drums',
  },
] as const;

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
    domain: 'timbre',
    name: 'Timbre & Source Identification',
    description: 'Same/different source recognition with spaced categorical review',
    intro: {
      whatYouHear:
        'A short recording of one source, then a second recording that either uses the same source or a different one from the same family.',
      whatChanges:
        'Interval B either repeats the source of interval A or swaps it — for example a close microphone swapped for a room microphone.',
      listenFor:
        'The character of the sound itself: brightness, distance and texture, rather than the notes being played.',
      howToAnswer: 'Answer A if the source is the same, B if it is different.',
      referenceSound: 'Original source recording — Interval A always plays this reference.',
    },
    engineType: 'fsrs',
    guessRate: 0.5,
    interactionMode: 'ab',
    informationGain: 0.65,
    estimatedMinutes: 2,
    minTrials: 8,
    maxTrials: 24,
    convergenceSE: 0.12,
    levelToPhysical: (level) => ({
      value: round2(80 * (1 - level) + 5),
      unit: '%',
      label: 'source-variation JND',
    }),
    generateExercise: (level, seed, difficulty = {}) => {
      const rng = mulberry32(seed ^ 0x71b3);
      const scheduled = TIMBRE_DIAGNOSTIC_SOURCES.find(
        (source) => source.itemId === difficulty.itemId
      );
      const source =
        scheduled ??
        TIMBRE_DIAGNOSTIC_SOURCES[Math.floor(rng() * TIMBRE_DIAGNOSTIC_SOURCES.length)];
      const same = rng() < 0.5;
      const distractor =
        TIMBRE_DIAGNOSTIC_SOURCES.find(
          (candidate) =>
            candidate.itemId !== source.itemId && candidate.category === source.category
        ) ??
        TIMBRE_DIAGNOSTIC_SOURCES[
          (TIMBRE_DIAGNOSTIC_SOURCES.indexOf(source) + 1) % TIMBRE_DIAGNOSTIC_SOURCES.length
        ];
      const testSource = same ? source : distractor;
      return {
        domain: 'timbre',
        seed,
        level,
        interactionMode: 'ab',
        correctAnswer: same ? 'A' : 'B',
        stimulus: {
          category: source.category,
          itemId: source.itemId,
          sourceStemId: source.stemId,
          testItemId: testSource.itemId,
          testStemId: testSource.stemId,
          match: same ? 'same' : 'different',
          variation: round2(0.8 * (1 - level) + 0.05),
        },
        referenceDescription: `Reference ${source.category} source`,
        testDescription: `${same ? 'Same' : 'Different'} source: ${testSource.label}`,
      };
    },
    checkResponse: checkAB,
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

export const DOMAIN_SPEC: Record<TrainingDomain, DomainTestSpec> = Object.fromEntries(
  DOMAIN_TESTS.map((s) => [s.domain, s])
) as Record<TrainingDomain, DomainTestSpec>;

export function getDomainSpec(domain: TrainingDomain): DomainTestSpec {
  const spec = DOMAIN_SPEC[domain];
  if (!spec) throw new Error(`Unknown diagnostic domain: ${domain}`);
  return spec;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
