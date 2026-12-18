import { describe, expect, it } from 'vitest';
import type { AudioBufferSpec, SpatialProcessingParams } from '@/audio/types';
import { generateSpatialExercise, type SpatialExerciseType } from '@/modules/spatial';
import { renderAudioBuffer, renderExercisePair } from './exercise-renderer';

const SHORT_DURATION = 0.04;

const REFERENCE_SPATIAL: SpatialProcessingParams = {
  pan: 0,
  width: 1,
  correlation: 1,
  delayTime: 0,
  delayChannel: 'right',
};

function mockContext(): AudioContext {
  return new (globalThis as { AudioContext: typeof AudioContext }).AudioContext();
}

function spatialSpec(overrides: Partial<SpatialProcessingParams> = {}): AudioBufferSpec {
  return {
    generator: { type: 'noise', color: 'pink', duration: SHORT_DURATION, seed: 17 },
    processingChain: [
      {
        type: 'spatial',
        params: { ...REFERENCE_SPATIAL, ...overrides },
      },
    ],
  };
}

function rms(samples: Float32Array): number {
  let sum = 0;
  for (const sample of samples) sum += sample * sample;
  return Math.sqrt(sum / Math.max(1, samples.length));
}

function correlation(buffer: AudioBuffer): number {
  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);
  let cross = 0;
  let leftEnergy = 0;
  let rightEnergy = 0;
  for (let index = 0; index < left.length; index++) {
    cross += left[index] * right[index];
    leftEnergy += left[index] * left[index];
    rightEnergy += right[index] * right[index];
  }
  return cross / Math.sqrt(leftEnergy * rightEnergy);
}

function side(buffer: AudioBuffer): Float32Array {
  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);
  const out = new Float32Array(left.length);
  for (let i = 0; i < out.length; i++) out[i] = (left[i] - right[i]) / 2;
  return out;
}

describe('Spatial exercise audio rendering', () => {
  it('renders audible side content for a centered full-width reference', () => {
    const rendered = renderAudioBuffer(mockContext(), spatialSpec());
    const left = rendered.buffer.getChannelData(0);

    expect(rms(left)).toBeGreaterThan(0.01);
    expect(rms(side(rendered.buffer))).toBeGreaterThan(rms(left) * 0.05);
    expect(correlation(rendered.buffer)).toBeGreaterThan(0.2);
  });

  it('pans with equal-power channel gains in the requested direction', () => {
    const rightPanned = renderAudioBuffer(
      mockContext(),
      spatialSpec({ pan: 0.65, width: 0 })
    ).buffer;
    const leftPanned = renderAudioBuffer(
      mockContext(),
      spatialSpec({ pan: -0.65, width: 0 })
    ).buffer;

    expect(rms(rightPanned.getChannelData(1))).toBeGreaterThan(
      rms(rightPanned.getChannelData(0)) * 1.5
    );
    expect(rms(leftPanned.getChannelData(0))).toBeGreaterThan(
      rms(leftPanned.getChannelData(1)) * 1.5
    );
  });

  it('reduces stereo correlation without muting either channel', () => {
    const correlated = renderAudioBuffer(
      mockContext(),
      spatialSpec({ width: 0, correlation: 1 })
    ).buffer;
    const decorrelated = renderAudioBuffer(
      mockContext(),
      spatialSpec({ width: 0, correlation: 0.2 })
    ).buffer;

    expect(correlation(correlated)).toBeCloseTo(1, 5);
    expect(correlation(decorrelated)).toBeLessThan(0.9);
    expect(rms(decorrelated.getChannelData(0))).toBeGreaterThan(0.01);
    expect(rms(decorrelated.getChannelData(1))).toBeGreaterThan(0.001);
  });

  it('delays only the selected channel by the requested sample offset', () => {
    const delaySamples = 48;
    const rightDelayed = renderAudioBuffer(
      mockContext(),
      spatialSpec({ width: 0, delayTime: 0.001, delayChannel: 'right' })
    ).buffer;
    const leftDelayed = renderAudioBuffer(
      mockContext(),
      spatialSpec({ width: 0, delayTime: 0.001, delayChannel: 'left' })
    ).buffer;

    expect(Array.from(rightDelayed.getChannelData(1).slice(0, delaySamples))).toEqual(
      new Array(delaySamples).fill(0)
    );
    expect(rightDelayed.getChannelData(1)[delaySamples]).toBeCloseTo(
      rightDelayed.getChannelData(0)[0],
      6
    );
    expect(rightDelayed.getChannelData(0)[0]).not.toBe(0);
    expect(Array.from(leftDelayed.getChannelData(0).slice(0, delaySamples))).toEqual(
      new Array(delaySamples).fill(0)
    );
    expect(leftDelayed.getChannelData(0)[delaySamples]).toBeCloseTo(
      leftDelayed.getChannelData(1)[0],
      6
    );
    expect(leftDelayed.getChannelData(1)[0]).not.toBe(0);
  });

  it('applies multiple spatial nodes in serialized chain order', () => {
    const spec = spatialSpec();
    const collapsed = renderAudioBuffer(mockContext(), {
      ...spec,
      processingChain: [
        { type: 'spatial', params: { ...REFERENCE_SPATIAL } },
        { type: 'spatial', params: { ...REFERENCE_SPATIAL, width: 0 } },
      ],
    }).buffer;

    expect(rms(side(collapsed))).toBe(0);
  });

  it('renders deterministic, finite, audible differences for every generated exercise type', () => {
    const covered = new Set<SpatialExerciseType>();
    for (let seed = 0; seed < 100 && covered.size < 5; seed++) {
      const exercise = generateSpatialExercise({ level: 0.5 }, seed);
      const type = exercise.difficulty.type as SpatialExerciseType;
      if (covered.has(type)) continue;
      covered.add(type);
      const reference = exercise.reference;
      const test = exercise.test;
      const shortReference = {
        ...reference,
        generator: { ...reference.generator, duration: SHORT_DURATION },
      } as AudioBufferSpec;
      const shortTest = {
        ...test,
        generator: { ...test.generator, duration: SHORT_DURATION },
      } as AudioBufferSpec;
      const pair = renderExercisePair(mockContext(), shortReference, shortTest);
      const repeated = renderExercisePair(mockContext(), shortReference, shortTest);
      const testLeft = pair.test.buffer.getChannelData(0);
      const testRight = pair.test.buffer.getChannelData(1);
      const referenceLeft = pair.reference.buffer.getChannelData(0);
      const referenceRight = pair.reference.buffer.getChannelData(1);

      expect(testLeft.every((sample) => Number.isFinite(sample))).toBe(true);
      expect(testRight.every((sample) => Number.isFinite(sample))).toBe(true);
      expect(rms(testLeft) + rms(testRight)).toBeGreaterThan(0.01);
      expect(
        testLeft.some((sample, index) => sample !== referenceLeft[index]) ||
          testRight.some((sample, index) => sample !== referenceRight[index])
      ).toBe(true);
      expect(Array.from(testLeft)).toEqual(Array.from(repeated.test.buffer.getChannelData(0)));
      expect(Array.from(testRight)).toEqual(Array.from(repeated.test.buffer.getChannelData(1)));
      if (type === 'width') {
        expect(rms(side(pair.test.buffer))).toBeLessThan(rms(side(pair.reference.buffer)));
      }
    }
    expect(covered).toEqual(new Set(['pan', 'width', 'phase', 'delay', 'mid-side']));
  });
});
