import type { DistortionParams } from '../../types';

function shapeSample(sample: number, params: DistortionParams): number {
  const driven = sample * (1 + Math.max(0, params.drive) / 8);
  switch (params.type) {
    case 'tube': {
      const bias = 0.12;
      return Math.tanh(driven * 1.2 + bias) - Math.tanh(bias);
    }
    case 'tape':
      return Math.tanh(driven * 0.85) * 0.9;
    case 'fuzz':
      return Math.sign(driven) * Math.pow(1 - Math.exp(-Math.abs(driven)), 0.6);
    case 'bitcrush': {
      const steps = Math.max(8, Math.round(256 - Math.min(100, Math.max(0, params.drive)) * 2.4));
      return Math.round(Math.max(-2, Math.min(2, driven)) * steps) / steps;
    }
    case 'hard-clip':
      return Math.max(-0.7, Math.min(0.7, driven));
    case 'foldback': {
      const normalized = (((driven + 1) % 4) + 4) % 4;
      return normalized < 2 ? 1 - normalized : normalized - 3;
    }
    case 'soft-clip':
    default:
      return Math.tanh(driven);
  }
}

/** Offline waveshaper with tone filtering and parallel dry/wet mix. */
export function applyDistortion(
  samples: Float32Array,
  params: DistortionParams,
  sampleRate: number
): Float32Array {
  const output = new Float32Array(samples.length);
  const tone = Math.min(1, Math.max(0, params.tone));
  const cutoff = 350 + tone * tone * 13500;
  const smoothing = 1 - Math.exp((-2 * Math.PI * cutoff) / sampleRate);
  const mix = Math.min(1, Math.max(0, params.mix));
  let filtered = 0;
  let tapeMemory = 0;

  for (let index = 0; index < samples.length; index++) {
    let shaped = shapeSample(samples[index], params);
    if (params.type === 'tape') {
      tapeMemory = 0.82 * tapeMemory + 0.18 * shaped;
      shaped = Math.tanh(shaped * 0.65 + tapeMemory * 0.7);
    }
    filtered += smoothing * (shaped - filtered);
    const wet = filtered * Math.min(1, Math.max(0, params.level));
    output[index] = samples[index] * (1 - mix) + wet * mix;
  }
  return output;
}
