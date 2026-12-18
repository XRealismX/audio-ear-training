import type { CompressorParams } from '../../types';

/**
 * Offline, deterministic dynamics processor used by exercise rendering.
 * Attack/release are seconds; gain computer and detector use dB internally.
 */
export function applyDynamics(
  samples: Float32Array,
  params: CompressorParams,
  sampleRate: number
): Float32Array {
  const out = samples.slice();
  const attack = Math.exp(-1 / Math.max(1, params.attack * sampleRate));
  const release = Math.exp(-1 / Math.max(1, params.release * sampleRate));
  const ratio = Math.max(1, params.ratio);
  const knee = Math.max(0, params.knee);
  const mode = params.mode ?? 'compressor';
  let envelope = 0;

  for (let i = 0; i < out.length; i++) {
    const power = out[i] * out[i];
    const smoothing = power > envelope ? attack : release;
    envelope = smoothing * envelope + (1 - smoothing) * power;
    const level = 10 * Math.log10(envelope + 1e-12);
    let gainDb = 0;

    if (mode === 'compressor' || mode === 'limiter') {
      const over = level - params.threshold;
      if (over > knee / 2) {
        gainDb = -(1 - 1 / ratio) * over;
      } else if (knee > 0 && over > -knee / 2) {
        gainDb = (-(1 - 1 / ratio) * (over + knee / 2) ** 2) / (2 * knee);
      }
    } else {
      const under = params.threshold - level;
      if (under > knee / 2) {
        gainDb = -(ratio - 1) * under;
      } else if (knee > 0 && under > -knee / 2) {
        gainDb = (-(ratio - 1) * (under + knee / 2) ** 2) / (2 * knee);
      }
    }

    out[i] *= 10 ** (Math.max(-80, gainDb) / 20);
  }
  return out;
}
