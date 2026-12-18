/**
 * Offline exercise renderer.
 *
 * Generates deterministic source audio (seeded noise/oscillator) and applies
 * a processing chain in pure JS using the same RBJ biquad formulas as the
 * Rust WASM DSP, so offline-rendered buffers match the realtime worklet path.
 * Buffers are wrapped in AudioBuffer via the app's AudioContext and played
 * through the AudioWorklet (calibration chain + master gain).
 */

import type {
  AudioBufferSpec,
  AudioGeneratorSpec,
  BiquadParams,
  CompressorParams,
  ConvolverParams,
  DelayParams,
  DistortionParams,
  LevelProcessingParams,
  ProcessingNodeSpec,
  ReverbParams,
  SpatialProcessingParams,
} from '../types';
import { applyBiquad, biquadCoeffsRBJ } from '../dsp/typescript/biquad';
import { applyDynamics } from '../dsp/typescript/dynamics';
import { applyDistortion } from '../dsp/typescript/distortion';
import { normalizeLevel } from '../dsp/typescript/loudness';
import { applyConvolver, applyReverb } from '../dsp/typescript/reverb';
import {
  generateMixSource,
  generateOscillatorSource,
  generateStemSource,
} from './source-generators';
import {
  applyCorrelation,
  applyEqualPowerPan,
  applyInterChannelDelay,
  applySpatialWidth,
} from '../dsp/typescript/spatial';
import { mulberry32 } from '@/progression/rng';

export { applyBiquad, biquadCoeffsRBJ } from '../dsp/typescript/biquad';
export type { BiquadCoeffsRBJ } from '../dsp/typescript/biquad';

// ============================================================================
// Seeded source generation
// ============================================================================

/** Seeded pink noise (Paul Kellet filter), peak-normalized to ~0.5. */
export function generatePinkNoise(length: number, seed = 1): Float32Array {
  const rng = mulberry32(seed);
  const out = new Float32Array(length);
  let b0 = 0,
    b1 = 0,
    b2 = 0,
    b3 = 0,
    b4 = 0,
    b5 = 0,
    b6 = 0;
  for (let i = 0; i < length; i++) {
    const white = rng() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.969 * b2 + white * 0.153852;
    b3 = 0.8665 * b3 + white * 0.3104856;
    b4 = 0.55 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.016898;
    out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
    b6 = white * 0.115926;
  }
  // Normalize to peak 0.5 so EQ'd copies don't clip
  let peak = 0;
  for (let i = 0; i < length; i++) peak = Math.max(peak, Math.abs(out[i]));
  if (peak > 0) {
    const scale = 0.5 / peak;
    for (let i = 0; i < length; i++) out[i] *= scale;
  }
  return out;
}

export function generateWhiteNoise(length: number, seed = 1): Float32Array {
  const rng = mulberry32(seed);
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) out[i] = (rng() * 2 - 1) * 0.5;
  return out;
}

export function generateBrownNoise(length: number, seed = 1): Float32Array {
  const rng = mulberry32(seed);
  const out = new Float32Array(length);
  let last = 0;
  for (let i = 0; i < length; i++) {
    last = (last + 0.02 * (rng() * 2 - 1)) / 1.02;
    out[i] = last * 3.5 * 0.5;
  }
  return out;
}

export function generateSine(
  length: number,
  sampleRate: number,
  freq: number,
  seed = 1
): Float32Array {
  const rng = mulberry32(seed);
  const phase0 = rng() * Math.PI * 2;
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    out[i] = Math.sin(2 * Math.PI * freq * (i / sampleRate) + phase0) * 0.5;
  }
  return out;
}

// ============================================================================
// Processing chain
// ============================================================================

/**
 * Offline mono counterpart to Rust DelayLine::process, with fractional reads,
 * feedback, and optional modulation. Used only to pre-render exercise buffers.
 */
export function applyDelay(
  samples: Float32Array,
  params: DelayParams,
  sampleRate: number
): Float32Array {
  const out = new Float32Array(samples.length);
  const delayLine = new Float32Array(samples.length + 1);
  const baseDelay = Math.max(0, params.delayTime * sampleRate);
  const modulationDepth = Math.max(0, (params.modulationDepth ?? 0) * sampleRate);
  const modulationRate = Math.max(0, params.modulationRate ?? 0);

  for (let index = 0; index < samples.length; index++) {
    const modulation =
      modulationRate > 0
        ? Math.sin((2 * Math.PI * modulationRate * index) / sampleRate) * modulationDepth
        : 0;
    const readPosition = index - Math.max(0, baseDelay + modulation);
    let delayed = 0;
    if (readPosition >= 0) {
      const earlierIndex = Math.floor(readPosition);
      const fraction = readPosition - earlierIndex;
      const earlier = delayLine[earlierIndex] ?? 0;
      const later = delayLine[earlierIndex + 1] ?? 0;
      delayed = earlier + (later - earlier) * fraction;
    }
    out[index] = samples[index] * params.dryLevel + delayed * params.wetLevel;
    delayLine[index] = samples[index] + delayed * params.feedback;
  }
  return out;
}

export function applyProcessingChain(
  samples: Float32Array,
  chain: ProcessingNodeSpec[] | undefined,
  sampleRate: number
): Float32Array {
  let out = samples;
  for (const node of chain ?? []) {
    if (node.bypass) continue;
    switch (node.type) {
      case 'biquad': {
        const next = out.slice();
        applyBiquad(next, biquadCoeffsRBJ(node.params as BiquadParams, sampleRate));
        out = next;
        break;
      }
      case 'compressor':
        out = applyDynamics(out, node.params as CompressorParams, sampleRate);
        break;
      case 'gain': {
        const g = (node.params as { gain: number }).gain;
        const next = out.slice();
        for (let i = 0; i < next.length; i++) next[i] *= g;
        out = next;
        break;
      }
      case 'spatial':
        // Stereo nodes are applied after mono source processing in renderAudioBuffer.
        break;
      case 'delay':
        out = applyDelay(out, node.params as DelayParams, sampleRate);
        break;
      case 'reverb':
        out = applyReverb(out, node.params as ReverbParams, sampleRate);
        break;
      case 'convolver':
        out = applyConvolver(out, node.params as ConvolverParams);
        break;
      case 'distortion':
        out = applyDistortion(out, node.params as DistortionParams, sampleRate);
        break;
      case 'level': {
        const params = node.params as LevelProcessingParams;
        const next = out.slice();
        normalizeLevel([next], sampleRate, params.targetLUFS, params.truePeak);
        out = next;
        break;
      }
      default:
        console.warn('exercise-renderer: unsupported processing node');
    }
  }
  return out;
}

// ============================================================================
// Buffer rendering
// ============================================================================

export interface RenderedAudio {
  buffer: AudioBuffer;
  samples: Float32Array; // mono samples after processing (for analysis/tests)
}

function generatorDuration(spec: AudioGeneratorSpec): number {
  switch (spec.type) {
    case 'impulse':
      return spec.interval * spec.count;
    case 'file':
      return spec.duration ?? 2;
    default:
      return spec.duration;
  }
}

function applyBurstEnvelope(
  samples: Float32Array,
  sampleRate: number,
  bursts: { interval: number; duration: number; attack: number; release: number }
): Float32Array {
  for (let i = 0; i < samples.length; i++) {
    const burstTime = (i / sampleRate) % bursts.interval;
    if (burstTime >= bursts.duration) {
      samples[i] = 0;
      continue;
    }
    const attackGain = bursts.attack > 0 ? Math.min(1, burstTime / bursts.attack) : 1;
    const timeRemaining = bursts.duration - burstTime;
    const releaseGain = bursts.release > 0 ? Math.min(1, timeRemaining / bursts.release) : 1;
    samples[i] *= attackGain * releaseGain;
  }
  return samples;
}

function generateSource(spec: AudioGeneratorSpec, sampleRate: number): Float32Array {
  const duration = generatorDuration(spec);
  const length = Math.max(1, Math.round(duration * sampleRate));
  const seed = (spec as { seed?: number }).seed ?? 1;
  switch (spec.type) {
    case 'noise': {
      let samples: Float32Array;
      if (spec.color === 'pink') samples = generatePinkNoise(length, seed);
      else if (spec.color === 'brown') samples = generateBrownNoise(length, seed);
      else samples = generateWhiteNoise(length, seed);
      return spec.bursts ? applyBurstEnvelope(samples, sampleRate, spec.bursts) : samples;
    }
    case 'oscillator':
      return generateOscillatorSource(spec, length, sampleRate);
    case 'stem':
      return generateStemSource(spec, length, sampleRate);
    case 'silence':
      return new Float32Array(length);
    case 'sweep': {
      const out = new Float32Array(length);
      const f0 = spec.startFreq;
      const f1 = spec.endFreq;
      const k = spec.log
        ? Math.pow(f1 / f0, 1 / Math.max(1, duration))
        : (f1 - f0) / Math.max(1e-9, duration);
      let phase = 0;
      let freq = f0;
      for (let i = 0; i < length; i++) {
        phase += (2 * Math.PI * freq) / sampleRate;
        out[i] = Math.sin(phase) * 0.5;
        freq = spec.log ? freq * k : freq + k / sampleRate;
      }
      return out;
    }
    case 'impulse': {
      const out = new Float32Array(length);
      for (let i = 0; i < spec.count && i * spec.interval * sampleRate < length; i++) {
        out[Math.floor(i * spec.interval * sampleRate)] = 1;
      }
      return out;
    }
    default:
      return new Float32Array(length);
  }
}

function applySpatialNode(
  left: Float32Array,
  right: Float32Array,
  params: SpatialProcessingParams,
  sampleRate: number
) {
  const mid = new Float32Array(left.length);
  const existingSide = new Float32Array(left.length);
  let sideEnergy = 0;
  for (let index = 0; index < left.length; index++) {
    mid[index] = (left[index] + right[index]) / 2;
    existingSide[index] = (left[index] - right[index]) / 2;
    sideEnergy += existingSide[index] * existingSide[index];
  }
  const independentSide = mid.slice();
  applyBiquad(
    independentSide,
    biquadCoeffsRBJ({ type: 'allpass', frequency: 900, Q: 0.707, gain: 0 }, sampleRate)
  );
  const side = sideEnergy > 0 ? existingSide : independentSide;
  const wide = applySpatialWidth(mid, side, params.width);
  const phaseAdjusted = applyCorrelation(wide, independentSide, params.correlation);
  const panned = applyEqualPowerPan(phaseAdjusted, params.pan);
  return applyInterChannelDelay(panned, params.delayTime, sampleRate, params.delayChannel);
}

/** Render an AudioBufferSpec through its serialized mono/stereo processing chain. */
export function renderAudioBuffer(ctx: AudioContext, spec: AudioBufferSpec): RenderedAudio {
  const sampleRate = ctx.sampleRate;
  const mixSource =
    spec.generator.type === 'mix'
      ? generateMixSource(
          spec.generator,
          Math.max(1, Math.round(spec.generator.duration * sampleRate)),
          sampleRate
        )
      : null;
  const source = mixSource ? null : generateSource(spec.generator, sampleRate);
  let left: Float32Array = mixSource ? mixSource.left : source!.slice();
  let right: Float32Array = mixSource ? mixSource.right : source!.slice();

  for (const node of spec.processingChain ?? []) {
    if (node.bypass) continue;
    if (node.type === 'spatial') {
      const stereo = applySpatialNode(
        left,
        right,
        node.params as SpatialProcessingParams,
        sampleRate
      );
      left = stereo.left;
      right = stereo.right;
    } else if (node.type === 'delay') {
      const params = node.params as DelayParams;
      left = applyDelay(left, params, sampleRate);
      right = applyDelay(
        right,
        { ...params, delayTime: Math.max(0, params.delayTime + (params.stereoSpread ?? 0)) },
        sampleRate
      );
    } else if (node.type === 'level') {
      const params = node.params as LevelProcessingParams;
      normalizeLevel([left, right], sampleRate, params.targetLUFS, params.truePeak);
    } else {
      left = applyProcessingChain(left, [node], sampleRate);
      right = applyProcessingChain(right, [node], sampleRate);
    }
  }

  const samples = new Float32Array(left.length);
  for (let index = 0; index < samples.length; index++) {
    samples[index] = (left[index] + right[index]) / 2;
  }
  const buffer = ctx.createBuffer(2, left.length, sampleRate);
  buffer.getChannelData(0).set(left as Float32Array<ArrayBuffer>);
  buffer.getChannelData(1).set(right as Float32Array<ArrayBuffer>);
  return { buffer, samples };
}

/**
 * Render the reference/test pair for an exercise. Both share the same source
 * seed so the ONLY audible difference is the processing chain on the test.
 */
export function renderExercisePair(
  ctx: AudioContext,
  reference: AudioBufferSpec,
  test: AudioBufferSpec
): { reference: RenderedAudio; test: RenderedAudio } {
  // Force identical source: copy the reference generator seed into the test
  const refGen = reference.generator as { seed?: number };
  const testGen = test.generator as { seed?: number };
  const sharedSeed = refGen.seed ?? testGen.seed ?? 1;
  const ref = renderAudioBuffer(ctx, {
    ...reference,
    generator: { ...reference.generator, seed: sharedSeed } as AudioGeneratorSpec,
  });
  const tst = renderAudioBuffer(ctx, {
    ...test,
    generator: { ...test.generator, seed: sharedSeed } as AudioGeneratorSpec,
  });
  return { reference: ref, test: tst };
}
