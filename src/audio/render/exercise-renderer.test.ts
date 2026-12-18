import { describe, it, expect } from 'vitest';
import {
  generatePinkNoise,
  generateWhiteNoise,
  generateSine,
  biquadCoeffsRBJ,
  applyBiquad,
  applyProcessingChain,
  renderExercisePair,
} from './exercise-renderer';

const SR = 48000;

function rms(samples: Float32Array, skip = 2000): number {
  let sum = 0;
  const n = samples.length - skip;
  for (let i = skip; i < samples.length; i++) sum += samples[i] * samples[i];
  return Math.sqrt(sum / Math.max(1, n));
}

describe('exercise-renderer — source generation', () => {
  it('pink noise is deterministic per seed and peak-normalized', () => {
    const a = generatePinkNoise(4800, 42);
    const b = generatePinkNoise(4800, 42);
    const c = generatePinkNoise(4800, 43);
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
    let peak = 0;
    for (let i = 0; i < a.length; i++) peak = Math.max(peak, Math.abs(a[i]));
    expect(peak).toBeLessThanOrEqual(0.5 + 1e-6);
    expect(peak).toBeGreaterThan(0.3);
  });

  it('white noise is deterministic per seed', () => {
    expect(generateWhiteNoise(1000, 7)).toEqual(generateWhiteNoise(1000, 7));
  });

  it('sine has the requested frequency', () => {
    const n = SR * 1;
    const s = generateSine(n, SR, 1000, 1);
    // count zero crossings -> ~2 per period
    let crossings = 0;
    for (let i = 1; i < n; i++) {
      if (s[i - 1] <= 0 && s[i] > 0) crossings++;
    }
    expect(crossings).toBeGreaterThanOrEqual(990);
    expect(crossings).toBeLessThanOrEqual(1010);
  });
});

describe('exercise-renderer — biquad DSP (matches WASM RBJ formulas)', () => {
  it('peaking +6 dB at 1 kHz boosts a 1 kHz sine by ~6 dB', () => {
    const sine = generateSine(SR, SR, 1000, 5);
    const out = sine.slice();
    applyBiquad(out, biquadCoeffsRBJ({ type: 'peaking', frequency: 1000, Q: 1, gain: 6 }, SR));
    const ratio = rms(out) / rms(sine);
    const db = 20 * Math.log10(ratio);
    expect(db).toBeGreaterThan(5);
    expect(db).toBeLessThan(7);
  });

  it('peaking cut -6 dB at 1 kHz attenuates a 1 kHz sine by ~6 dB', () => {
    const sine = generateSine(SR, SR, 1000, 5);
    const out = sine.slice();
    applyBiquad(out, biquadCoeffsRBJ({ type: 'peaking', frequency: 1000, Q: 1, gain: -6 }, SR));
    const db = 20 * Math.log10(rms(out) / rms(sine));
    expect(db).toBeGreaterThan(-7);
    expect(db).toBeLessThan(-5);
  });

  it('peaking at 1 kHz leaves a 100 Hz sine nearly unchanged', () => {
    const sine = generateSine(SR, SR, 100, 5);
    const out = sine.slice();
    applyBiquad(out, biquadCoeffsRBJ({ type: 'peaking', frequency: 1000, Q: 4, gain: 6 }, SR));
    const db = 20 * Math.log10(rms(out) / rms(sine));
    expect(Math.abs(db)).toBeLessThan(1.5);
  });

  it('lowpass at 1 kHz strongly attenuates 10 kHz', () => {
    const sine = generateSine(SR, SR, 10000, 5);
    const out = sine.slice();
    applyBiquad(out, biquadCoeffsRBJ({ type: 'lowpass', frequency: 1000, Q: 0.707, gain: 0 }, SR));
    const db = 20 * Math.log10(rms(out) / rms(sine));
    expect(db).toBeLessThan(-25);
  });

  it('lowshelf boost affects low frequencies, not high', () => {
    const low = generateSine(SR, SR, 100, 5);
    const lowOut = low.slice();
    applyBiquad(
      lowOut,
      biquadCoeffsRBJ({ type: 'lowshelf', frequency: 500, Q: 0.707, gain: 6 }, SR)
    );
    const lowDb = 20 * Math.log10(rms(lowOut) / rms(low));
    expect(lowDb).toBeGreaterThan(4);

    const high = generateSine(SR, SR, 8000, 5);
    const highOut = high.slice();
    applyBiquad(
      highOut,
      biquadCoeffsRBJ({ type: 'lowshelf', frequency: 500, Q: 0.707, gain: 6 }, SR)
    );
    const highDb = 20 * Math.log10(rms(highOut) / rms(high));
    expect(Math.abs(highDb)).toBeLessThan(1);
  });

  it('gain node scales samples linearly', () => {
    const x = new Float32Array([0.1, -0.2, 0.3]);
    const out = applyProcessingChain(x, [{ type: 'gain', params: { gain: 0.5 } }], SR);
    expect(Array.from(out)).toEqual([0.05, -0.1, 0.15].map((v) => Math.fround(v)));
  });

  it('bypassed nodes are skipped', () => {
    const x = new Float32Array([0.1, 0.2]);
    const out = applyProcessingChain(
      x,
      [{ type: 'gain', params: { gain: 0.5 }, bypass: true }],
      SR
    );
    expect(out[0]).toBeCloseTo(0.1, 6);
  });
});

describe('exercise-renderer — exercise pair rendering', () => {
  // Use the mocked AudioContext from src/test/setup.ts
  function mockCtx(): AudioContext {
    return new (globalThis as { AudioContext: typeof AudioContext }).AudioContext();
  }

  it('reference and test share the same source when the test chain is empty', () => {
    const ctx = mockCtx();
    const ref = {
      generator: { type: 'noise' as const, color: 'pink' as const, duration: 0.1, seed: 9 },
      processingChain: [],
    };
    const tst = {
      generator: { type: 'noise' as const, color: 'pink' as const, duration: 0.1, seed: 999 },
      processingChain: [],
    };
    const pair = renderExercisePair(ctx, ref, tst);
    expect(Array.from(pair.reference.samples)).toEqual(Array.from(pair.test.samples));
  });

  it('test differs from reference when a biquad is in the chain', () => {
    const ctx = mockCtx();
    const ref = {
      generator: { type: 'noise' as const, color: 'pink' as const, duration: 0.1, seed: 9 },
      processingChain: [],
    };
    const tst = {
      generator: { type: 'noise' as const, color: 'pink' as const, duration: 0.1 },
      processingChain: [
        {
          type: 'biquad' as const,
          params: { type: 'peaking' as const, frequency: 1000, Q: 2, gain: 6 },
        },
      ],
    };
    const pair = renderExercisePair(ctx, ref, tst as never);
    expect(Array.from(pair.reference.samples)).not.toEqual(Array.from(pair.test.samples));
    // test has more energy near 1k than reference -> overall RMS differs
    expect(rms(pair.test.samples, 100)).not.toBeCloseTo(rms(pair.reference.samples, 100), 6);
  });

  it('is deterministic for the same seeds', () => {
    const ctx = mockCtx();
    const ref = {
      generator: { type: 'noise' as const, color: 'pink' as const, duration: 0.1, seed: 3 },
      processingChain: [],
    };
    const tst = {
      generator: { type: 'noise' as const, color: 'pink' as const, duration: 0.1, seed: 3 },
      processingChain: [
        {
          type: 'biquad' as const,
          params: { type: 'peaking' as const, frequency: 4000, Q: 1, gain: -4 },
        },
      ],
    };
    const p1 = renderExercisePair(ctx, ref, tst as never);
    const p2 = renderExercisePair(ctx, ref, tst as never);
    expect(Array.from(p1.test.samples)).toEqual(Array.from(p2.test.samples));
  });

  it('renders a deterministic IR-based reverb with pre-delay and an audible tail', () => {
    const ctx = mockCtx();
    const reference = {
      generator: { type: 'impulse' as const, interval: 0.08, count: 1 },
      processingChain: [],
    };
    const test = {
      generator: { type: 'impulse' as const, interval: 0.08, count: 1 },
      processingChain: [
        {
          type: 'reverb' as const,
          params: {
            decayTime: 0.03,
            preDelay: 0.01,
            roomSize: 0.4,
            damping: 0.3,
            earlyReflectionLevel: 0.8,
            wetLevel: 1,
            dryLevel: 0,
            seed: 17,
          },
        },
      ],
    };

    const first = renderExercisePair(ctx, reference, test);
    const second = renderExercisePair(ctx, reference, test);
    const preDelaySamples = Math.round(0.01 * SR);
    expect(first.test.samples.slice(0, preDelaySamples).every((sample) => sample === 0)).toBe(true);
    expect(rms(first.test.samples.slice(preDelaySamples), 0)).toBeGreaterThan(0);
    expect(first.test.samples).toEqual(second.test.samples);
  });
});
