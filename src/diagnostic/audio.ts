import type {
  AudioBufferSpec,
  BiquadFilterType,
  DiagnosticDomain,
  EverydaySourceCategory,
  TimbreCategory,
} from '@/audio/types';
import { renderAudioBuffer, renderExercisePair } from '@/audio/render/exercise-renderer';
import { mulberry32 } from '@/progression/rng';
import {
  diagnosticIntervals,
  getDomainSpec,
  type DiagnosticExercise,
  type DiagnosticInterval,
} from './domain-tests';

/** Stable seed used for each domain's unscored example trial and intro reference preview. */
export const DIAGNOSTIC_EXAMPLE_SEED = 9137;

const NOISE_COLORS = ['pink', 'pink', 'white', 'brown'] as const;

/**
 * Per-trial source character, derived deterministically from the exercise seed
 * so consecutive trials don't all sound like the same noise take while resume
 * still replays identical audio.
 */
export function deriveSourceCharacter(seed: number): {
  color: (typeof NOISE_COLORS)[number];
  duration: number;
} {
  const rng = mulberry32(seed ^ 0x5017ce);
  return {
    color: NOISE_COLORS[Math.floor(rng() * NOISE_COLORS.length)],
    duration: 1 + Math.round(rng() * 4) * 0.25, // 1.0–2.0 s in 0.25 s steps
  };
}

function diagnosticAudioSpecs(exercise: DiagnosticExercise): {
  reference: AudioBufferSpec;
  test: AudioBufferSpec;
} {
  // Vary the source take per trial (noise color + duration); A and B still
  // share one identical source by design.
  const source = deriveSourceCharacter(exercise.seed);
  const generator: AudioBufferSpec['generator'] = {
    type: 'noise',
    color: source.color,
    duration: source.duration,
    seed: exercise.seed,
  };
  const reference: AudioBufferSpec = { generator, processingChain: [] };

  switch (exercise.domain) {
    case 'frequency':
      return {
        reference,
        test: {
          generator,
          processingChain: [
            {
              type: 'biquad',
              params: {
                type: 'peaking',
                frequency: Number(exercise.stimulus.centerFreq),
                gain: Number(exercise.stimulus.gainDb),
                Q: Number(exercise.stimulus.q),
              },
            },
          ],
        },
      };
    case 'level':
      return {
        reference,
        test: {
          generator,
          processingChain: [
            { type: 'gain', params: { gain: 10 ** (Number(exercise.stimulus.deltaDb) / 20) } },
          ],
        },
      };
    case 'pitch': {
      const oscillator = (frequency: number): AudioBufferSpec['generator'] => ({
        type: 'oscillator',
        params: { type: 'sine', frequency, gain: 0.5 },
        duration: source.duration,
        seed: exercise.seed,
      });
      return {
        reference: {
          generator: oscillator(Number(exercise.stimulus.baseFreq)),
          processingChain: [],
        },
        test: {
          generator: oscillator(Number(exercise.stimulus.detunedFreq)),
          processingChain: [],
        },
      };
    }
    case 'dynamics': {
      const burstRng = mulberry32(exercise.seed ^ 0x6e23);
      const transientGenerator: AudioBufferSpec['generator'] = {
        ...generator,
        bursts: {
          interval: 0.3 + Math.round(burstRng() * 4) * 0.05, // 0.30–0.50 s
          duration: 0.15,
          attack: 0.005,
          release: 0.04,
        },
      };
      const targetLUFS = -20;
      const gainReductionDb = Number(exercise.stimulus.gainReductionDb);
      const ratio = Number(exercise.stimulus.ratio);
      const normalization = {
        truePeak: -1,
        crestFactor: 1 - targetLUFS,
      };
      return {
        reference: {
          generator: transientGenerator,
          processingChain: [{ type: 'level', params: { ...normalization, targetLUFS } }],
        },
        test: {
          generator: transientGenerator,
          processingChain: [
            { type: 'level', params: { ...normalization, targetLUFS } },
            {
              type: 'compressor',
              params: {
                threshold: -24,
                ratio,
                attack: Number(exercise.stimulus.attackMs) / 1000,
                release: Number(exercise.stimulus.releaseMs) / 1000,
                knee: 6,
                mode: 'compressor',
              },
            },
            // Make up the processed program to the requested integrated gain
            // reduction while retaining its attack/release envelope.
            {
              type: 'level',
              params: { ...normalization, targetLUFS: targetLUFS - gainReductionDb },
            },
          ],
        },
      };
    }
    case 'spatial': {
      const spatial = (pan: number) => ({
        pan,
        width: 0,
        correlation: 1,
        delayTime: 0,
        delayChannel: 'right' as const,
      });
      return {
        reference: { generator, processingChain: [{ type: 'spatial', params: spatial(0) }] },
        test: {
          generator,
          processingChain: [
            {
              type: 'spatial',
              params: spatial(Number(exercise.stimulus.panDegrees) / 90),
            },
          ],
        },
      };
    }
    case 'spectral':
      return {
        reference,
        test: {
          generator,
          processingChain: [
            {
              type: 'biquad',
              params: {
                type: String(exercise.stimulus.type) as BiquadFilterType,
                frequency: Number(exercise.stimulus.freq),
                gain: Number(exercise.stimulus.shelfDb),
                Q: 0.707,
              },
            },
          ],
        },
      };
    case 'temporal':
      return {
        reference,
        test: {
          generator,
          processingChain: [
            {
              type: 'delay',
              params: {
                delayTime: Number(exercise.stimulus.delayMs) / 1000,
                feedback: 0,
                wetLevel: 0.35,
                dryLevel: 0.75,
                modulationRate: 0,
                modulationDepth: 0,
              },
            },
          ],
        },
      };
    case 'timbre-discrimination': {
      const stem = (stemId: string): AudioBufferSpec['generator'] => ({
        type: 'stem',
        stemId,
        category: String(exercise.stimulus.category) as TimbreCategory,
        duration: 1.5,
        seed: exercise.seed,
        variation: Number(exercise.stimulus.variation ?? 0),
      });
      return {
        reference: { generator: stem(String(exercise.stimulus.sourceStemId)), processingChain: [] },
        test: { generator: stem(String(exercise.stimulus.testStemId)), processingChain: [] },
      };
    }
    case 'source-identification': {
      const stemSpec: AudioBufferSpec = {
        generator: {
          type: 'stem',
          stemId: String(exercise.stimulus.sourceStemId),
          category: String(exercise.stimulus.category) as EverydaySourceCategory,
          duration: 2.0,
          seed: exercise.seed,
          variation: Number(exercise.stimulus.variation ?? 0),
        },
        processingChain: [],
      };
      return { reference: stemSpec, test: stemSpec };
    }
    case 'mix': {
      const catalog = [
        { id: 'kick', label: 'Kick', frequency: 65, pan: 0, waveform: 'sine' as const },
        { id: 'bass', label: 'Bass', frequency: 98, pan: -0.2, waveform: 'triangle' as const },
        { id: 'guitar', label: 'Guitar', frequency: 220, pan: -0.5, waveform: 'sawtooth' as const },
        { id: 'keys', label: 'Keys', frequency: 330, pan: 0.5, waveform: 'triangle' as const },
        { id: 'vocal', label: 'Vocal', frequency: 440, pan: 0, waveform: 'sine' as const },
        { id: 'synth', label: 'Synth', frequency: 660, pan: 0.6, waveform: 'sawtooth' as const },
        { id: 'strings', label: 'Strings', frequency: 880, pan: -0.4, waveform: 'sine' as const },
        { id: 'hats', label: 'Hi-hats', frequency: 6000, pan: 0.3, waveform: 'noise' as const },
      ];
      const trackCount = Math.max(4, Math.min(8, Number(exercise.stimulus.trackCount)));
      // Seeded shuffle so each trial draws a different subset of the catalog.
      const shuffleRng = mulberry32(exercise.seed ^ 0x4d1c);
      const pool = [...catalog];
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(shuffleRng() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
      }
      const tracks = pool.slice(0, trackCount);
      const levels = tracks.map(() => -18);
      const testLevels = [...levels];
      const targetTrack = Number(exercise.stimulus.targetTrack) % trackCount;
      testLevels[targetTrack] += Number(exercise.stimulus.changeDb);
      const conflictTrack = (targetTrack + 1) % trackCount;
      const conflictFrequency = Math.sqrt(
        tracks[targetTrack].frequency * tracks[conflictTrack].frequency
      );
      const testTracks = tracks.map((track, index) => {
        if (
          exercise.stimulus.focus !== 'masking' ||
          (index !== targetTrack && index !== conflictTrack)
        ) {
          return { ...track };
        }
        return {
          ...track,
          processing: {
            type: 'peaking' as const,
            frequency: conflictFrequency,
            Q: 1.2,
            gain: index === targetTrack ? -5 : 5,
          },
        };
      });
      return {
        reference: {
          generator: { type: 'mix', tracks, levels, duration: 1.5, seed: exercise.seed },
          processingChain: [],
        },
        test: {
          generator: {
            type: 'mix',
            tracks: testTracks,
            levels: testLevels,
            duration: 1.5,
            seed: exercise.seed,
          },
          processingChain: [],
        },
      };
    }
    default:
      throw new Error('Unsupported diagnostic audio domain');
  }
}

/** Render only the unchanged reference buffer for a domain intro preview. */
export function renderDiagnosticReference(
  context: AudioContext,
  domain: DiagnosticDomain,
  seed = DIAGNOSTIC_EXAMPLE_SEED
): AudioBuffer {
  const exercise = getDomainSpec(domain).generateExercise(0.15, seed);
  const { reference } = diagnosticAudioSpecs(exercise);
  return renderAudioBuffer(context, reference).buffer;
}

/** Render reference/test audio and place it according to the domain's reference mode. */
export function renderDiagnosticExercise(
  context: AudioContext,
  exercise: DiagnosticExercise
): Partial<Record<DiagnosticInterval, AudioBuffer>> {
  const { reference, test } = diagnosticAudioSpecs(exercise);
  const spec = getDomainSpec(exercise.domain);
  if (spec.referenceMode === 'none') {
    return { '1': renderAudioBuffer(context, reference).buffer };
  }
  const rendered = renderExercisePair(context, reference, test);
  if (spec.referenceMode === 'fixed-a') {
    return { A: rendered.reference.buffer, B: rendered.test.buffer };
  }
  const labels = diagnosticIntervals(exercise.interactionMode);
  return Object.fromEntries(
    labels.map((label) => [
      label,
      label === exercise.correctAnswer ? rendered.test.buffer : rendered.reference.buffer,
    ])
  );
}
