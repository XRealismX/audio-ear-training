import type {
  AudioGeneratorSpec,
  EverydaySourceCategory,
  MixTrackSpec,
  OscillatorType,
  TimbreCategory,
} from '../types';
import { applyBiquad, biquadCoeffsRBJ } from '../dsp/typescript/biquad';
import { mulberry32 } from '@/progression/rng';
import { getPrerecordedStem, type PrerecordedStem } from './stem-library';

function hashString(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index++) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function envelope(time: number, duration: number, attack: number, release: number): number {
  const attackGain = attack > 0 ? Math.min(1, time / attack) : 1;
  const releaseGain = release > 0 ? Math.min(1, Math.max(0, (duration - time) / release)) : 1;
  return attackGain * releaseGain;
}

function waveformSample(type: OscillatorType, phase: number, noise: number): number {
  const cycle = phase / (2 * Math.PI);
  switch (type) {
    case 'square':
      return Math.sin(phase) >= 0 ? 1 : -1;
    case 'sawtooth':
      return 2 * (cycle - Math.floor(cycle + 0.5));
    case 'triangle':
      return (2 / Math.PI) * Math.asin(Math.sin(phase));
    case 'noise':
      return noise;
    case 'sine':
    default:
      return Math.sin(phase);
  }
}

/** Generate a tuned oscillator, including the pitched source models used in training. */
export function generateOscillatorSource(
  spec: Extract<AudioGeneratorSpec, { type: 'oscillator' }>,
  length: number,
  sampleRate: number
): Float32Array {
  const output = new Float32Array(length);
  const rng = mulberry32(spec.seed ?? 1);
  const initialPhase = rng() * Math.PI * 2;
  const frequency = spec.params.frequency * Math.pow(2, (spec.params.detune ?? 0) / 1200);
  const gain = spec.params.gain ?? 0.5;
  const timbre = spec.timbre ?? 'sine';
  let phase = initialPhase;

  for (let index = 0; index < length; index++) {
    const time = index / sampleRate;
    const duration = length / sampleRate;
    let sample: number;
    if (timbre === 'piano') {
      sample = 0;
      for (let harmonic = 1; harmonic <= 8; harmonic++) {
        sample +=
          (Math.sin(phase * harmonic + harmonic * 0.08) / Math.pow(harmonic, 1.35)) *
          Math.exp(-time * (1.4 + harmonic * 0.35));
      }
      sample *= envelope(time, duration, 0.004, 0.08) * 0.8;
    } else if (timbre === 'voice') {
      const vibratoPhase = phase + Math.sin(2 * Math.PI * 5 * time) * 0.012;
      sample = 0;
      for (let harmonic = 1; harmonic <= 12; harmonic++) {
        const harmonicFrequency = frequency * harmonic;
        const formants =
          1.6 * Math.exp(-Math.pow((harmonicFrequency - 700) / 320, 2)) +
          1.2 * Math.exp(-Math.pow((harmonicFrequency - 1220) / 420, 2)) +
          0.7 * Math.exp(-Math.pow((harmonicFrequency - 2600) / 650, 2));
        sample +=
          Math.sin(vibratoPhase * harmonic) * (0.15 + formants) * Math.exp(-harmonic * 0.22);
      }
      sample *= envelope(time, duration, 0.025, 0.06) * 0.45;
    } else {
      sample = waveformSample(spec.params.type, phase, rng() * 2 - 1);
      if (spec.params.type !== 'noise') {
        sample *= envelope(time, duration, 0.003, 0.015);
      }
    }
    output[index] = sample * gain;
    phase += (2 * Math.PI * frequency) / sampleRate;
  }
  return output;
}

function stemFundamental(
  stemId: string,
  category: TimbreCategory | EverydaySourceCategory
): number {
  if (
    category === 'household' ||
    category === 'animal' ||
    category === 'vehicle' ||
    category === 'environment'
  ) {
    return 110 + (hashString(stemId) % 330);
  }
  if (category === 'instrument') {
    if (stemId.includes('bass')) return 82.41;
    if (stemId.includes('drum')) return 65;
    if (stemId.includes('piano')) return 261.63;
    if (stemId.includes('voice')) return 196;
  }
  if (category === 'synth-patch') return stemId.includes('bass') ? 110 : 220;
  return 146.83;
}

function generateRecordedStemSource(
  recording: PrerecordedStem,
  spec: Extract<AudioGeneratorSpec, { type: 'stem' }>,
  length: number,
  sampleRate: number
): Float32Array {
  const output = new Float32Array(length);
  const duration = length / sampleRate;

  // Everyday recordings (Source Identification) play back cleanly without
  // timbre-stem lowpass dulling or modulo looping.
  if (spec.stemId.startsWith('everyday/')) {
    const srcLen = recording.samples.length;
    for (let index = 0; index < length; index++) {
      const time = index / sampleRate;
      const position = time * recording.sampleRate;
      if (position >= srcLen - 1) break;
      const earlier = Math.floor(position);
      const fraction = position - earlier;
      const sample =
        recording.samples[earlier] +
        (recording.samples[earlier + 1] - recording.samples[earlier]) * fraction;
      output[index] = sample * envelope(time, duration, 0.004, 0.04);
    }
    return output;
  }

  const rng = mulberry32((spec.seed ?? 1) ^ hashString(spec.stemId));
  const variation = Math.min(1, Math.max(0, spec.variation ?? 0));
  const playbackRate = 1 + variation * 0.025;
  const modulationPhase = rng() * Math.PI * 2;
  let filtered = 0;
  const tone = /far|ambient|warm|soft/.test(spec.stemId) ? 0.35 : 0.75;

  for (let index = 0; index < length; index++) {
    const time = index / sampleRate;
    const position = time * recording.sampleRate * playbackRate;
    const wrapped = position % recording.samples.length;
    const earlier = Math.floor(wrapped);
    const fraction = wrapped - earlier;
    const later = (earlier + 1) % recording.samples.length;
    const sample =
      recording.samples[earlier] +
      (recording.samples[later] - recording.samples[earlier]) * fraction;
    filtered += tone * (sample - filtered);
    const modulation = 1 + variation * 0.08 * Math.sin(2 * Math.PI * 3 * time + modulationPhase);
    output[index] =
      filtered * modulation * envelope(time, duration, 0.004, 0.06) * (0.9 - variation * 0.1);
  }
  return output;
}

/** Render a pre-recorded source stem when loaded, or its deterministic offline model. */
export function generateStemSource(
  spec: Extract<AudioGeneratorSpec, { type: 'stem' }>,
  length: number,
  sampleRate: number
): Float32Array {
  const recording = getPrerecordedStem(spec.stemId);
  if (recording) return generateRecordedStemSource(recording, spec, length, sampleRate);

  const output = new Float32Array(length);
  const sourceHash = hashString(`${spec.category}:${spec.stemId}`);
  const rng = mulberry32((spec.seed ?? 1) ^ sourceHash);
  const variation = Math.min(1, Math.max(0, spec.variation ?? 0));
  const variationPhase = rng() * Math.PI * 2;
  const fundamental = stemFundamental(spec.stemId, spec.category) * (1 + variation * 0.025);
  const isDistant = /far|room|ambient|rear/.test(spec.stemId);
  const isBright = /bright|edge|fuzz|lead|square/.test(spec.stemId);
  const isSoft = /warm|soft|clean|ribbon/.test(spec.stemId);
  const tone = isBright ? 1.6 : isSoft ? 0.55 : isDistant ? 0.45 : 1;
  let filteredNoise = 0;
  let phase = rng() * Math.PI * 2;

  for (let index = 0; index < length; index++) {
    const time = index / sampleRate;
    const duration = length / sampleRate;
    let sample = 0;
    const harmonicCount = spec.category === 'instrument' ? 9 : 12;
    for (let harmonic = 1; harmonic <= harmonicCount; harmonic++) {
      let weight = 1 / Math.pow(harmonic, spec.category === 'synth-patch' ? 0.85 : 1.25);
      if (spec.category === 'amp-sim' && harmonic % 2 === 0) weight *= 0.45;
      if (spec.category === 'mic-placement' && isDistant && harmonic > 3) weight *= 0.35;
      sample += Math.sin(phase * harmonic + harmonic * 0.03) * weight;
    }
    const transient = spec.stemId.includes('drum') ? Math.exp(-time * 22) * (rng() * 2 - 1) * 2 : 0;
    filteredNoise += 0.015 * (rng() * 2 - 1 - filteredNoise);
    const sourceEnvelope =
      spec.category === 'amp-sim' || spec.category === 'synth-patch'
        ? envelope(time, duration, 0.008, 0.05)
        : envelope(time, duration, 0.003, 0.08) * Math.exp(-time * 1.1);
    const modulation = 1 + variation * 0.16 * Math.sin(2 * Math.PI * 3.5 * time + variationPhase);
    output[index] =
      (Math.tanh(sample * tone * 0.45) * modulation + transient + filteredNoise * variation) *
      sourceEnvelope *
      0.42;
    phase += (2 * Math.PI * fundamental) / sampleRate;
  }
  return output;
}

/** Sum a serialized multitrack source using per-track gains and equal-power pans. */
export function generateMixSource(
  spec: Extract<AudioGeneratorSpec, { type: 'mix' }>,
  length: number,
  sampleRate: number
): { left: Float32Array; right: Float32Array } {
  const left = new Float32Array(length);
  const right = new Float32Array(length);
  const normalization = 1 / Math.sqrt(Math.max(1, spec.tracks.length));

  spec.tracks.forEach((track: MixTrackSpec, trackIndex: number) => {
    const source = generateOscillatorSource(
      {
        type: 'oscillator',
        params: {
          type: track.waveform ?? 'sine',
          frequency: track.frequency,
        },
        duration: spec.duration,
        seed: (spec.seed ?? 1) ^ hashString(track.id) ^ trackIndex,
      },
      length,
      sampleRate
    );
    if (track.processing) {
      applyBiquad(source, biquadCoeffsRBJ(track.processing, sampleRate));
    }
    const gain = Math.pow(10, (spec.levels[trackIndex] ?? -120) / 20) * normalization;
    const pan = Math.min(1, Math.max(-1, track.pan));
    const leftGain = Math.cos(((pan + 1) * Math.PI) / 4);
    const rightGain = Math.sin(((pan + 1) * Math.PI) / 4);
    for (let index = 0; index < length; index++) {
      left[index] += source[index] * gain * leftGain;
      right[index] += source[index] * gain * rightGain;
    }
  });
  return { left, right };
}
