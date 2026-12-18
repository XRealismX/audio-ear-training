import { describe, expect, it } from 'vitest';
import { applyProcessingChain, renderAudioBuffer, renderExercisePair } from './exercise-renderer';
import { generateDynamicsExercise } from '@/modules/dynamics';
import type { DynamicsProcessorType } from '@/audio/types';

const SAMPLE_RATE = 48000;

function mockContext(): AudioContext {
  return new (globalThis as { AudioContext: typeof AudioContext }).AudioContext();
}

function peak(samples: Float32Array): number {
  let value = 0;
  for (const sample of samples) value = Math.max(value, Math.abs(sample));
  return value;
}

describe('Dynamics exercise audio rendering', () => {
  it('attenuates a steady above-threshold signal with downward compression', () => {
    const source = new Float32Array(SAMPLE_RATE / 5).fill(0.5);
    const processed = applyProcessingChain(
      source,
      [
        {
          type: 'compressor',
          params: {
            threshold: -20,
            ratio: 4,
            attack: 0.001,
            release: 0.05,
            knee: 0,
            mode: 'compressor',
          },
        },
      ],
      SAMPLE_RATE
    );

    const settled = processed.slice(SAMPLE_RATE / 10);
    expect(peak(settled)).toBeLessThan(0.25);
    expect(peak(settled)).toBeGreaterThan(0.05);
    expect(peak(source)).toBe(0.5);
  });

  it('expands below-threshold signals and attenuates them more strongly with a gate', () => {
    const source = new Float32Array(SAMPLE_RATE / 5).fill(0.01);
    const expander = applyProcessingChain(
      source,
      [
        {
          type: 'compressor',
          params: {
            threshold: -20,
            ratio: 2,
            attack: 0.001,
            release: 0.05,
            knee: 0,
            mode: 'expander',
          },
        },
      ],
      SAMPLE_RATE
    );
    const gate = applyProcessingChain(
      source,
      [
        {
          type: 'compressor',
          params: { threshold: -20, ratio: 8, attack: 0.001, release: 0.05, knee: 0, mode: 'gate' },
        },
      ],
      SAMPLE_RATE
    );

    const expandedPeak = peak(expander.slice(SAMPLE_RATE / 10));
    const gatedPeak = peak(gate.slice(SAMPLE_RATE / 10));
    expect(expandedPeak).toBeLessThan(0.0025);
    expect(gatedPeak).toBeLessThan(expandedPeak * 0.1);
    expect(peak(source)).toBeCloseTo(0.01, 8);
  });

  it('applies stronger limiting and faster attack at the expected signal stages', () => {
    const source = new Float32Array(SAMPLE_RATE / 5).fill(0.5);
    const compressed = applyProcessingChain(
      source,
      [
        {
          type: 'compressor',
          params: {
            threshold: -20,
            ratio: 2,
            attack: 0.001,
            release: 0.05,
            knee: 0,
            mode: 'compressor',
          },
        },
      ],
      SAMPLE_RATE
    );
    const limited = applyProcessingChain(
      source,
      [
        {
          type: 'compressor',
          params: {
            threshold: -20,
            ratio: 20,
            attack: 0.001,
            release: 0.05,
            knee: 0,
            mode: 'limiter',
          },
        },
      ],
      SAMPLE_RATE
    );
    const slowAttack = applyProcessingChain(
      source,
      [
        {
          type: 'compressor',
          params: {
            threshold: -20,
            ratio: 2,
            attack: 0.05,
            release: 0.05,
            knee: 0,
            mode: 'compressor',
          },
        },
      ],
      SAMPLE_RATE
    );

    const settledStart = SAMPLE_RATE / 10;
    expect(peak(limited.slice(settledStart))).toBeLessThan(peak(compressed.slice(settledStart)));
    const early = compressed.slice(SAMPLE_RATE / 500, SAMPLE_RATE / 200);
    const slowEarly = slowAttack.slice(SAMPLE_RATE / 500, SAMPLE_RATE / 200);
    expect(peak(early)).toBeLessThan(peak(slowEarly));
  });

  it('produces finite, non-zero reference/test differences for every generated processor type', () => {
    const covered = new Set<DynamicsProcessorType>();
    for (let seed = 0; seed < 40 && covered.size < 4; seed++) {
      const exercise = generateDynamicsExercise({ level: 1 }, seed);
      const type = exercise.difficulty.type as DynamicsProcessorType;
      if (covered.has(type)) continue;
      covered.add(type);
      const pair = renderExercisePair(mockContext(), exercise.reference, exercise.test);
      expect(Array.from(pair.test.samples)).not.toEqual(Array.from(pair.reference.samples));
      expect(peak(pair.test.samples)).toBeGreaterThan(0);
      expect(pair.test.samples.every((sample) => Number.isFinite(sample))).toBe(true);
    }
    expect(covered).toEqual(new Set(['compressor', 'limiter', 'expander', 'gate']));
  });

  it('renders separated pink-noise bursts with silence between transients', () => {
    const rendered = renderAudioBuffer(mockContext(), {
      generator: {
        type: 'noise',
        color: 'pink',
        duration: 1,
        seed: 12,
        bursts: { interval: 0.25, duration: 0.1, attack: 0.01, release: 0.02 },
      },
      processingChain: [],
    });

    const active = rendered.samples.slice(0.02 * SAMPLE_RATE, 0.07 * SAMPLE_RATE);
    const silent = rendered.samples.slice(0.15 * SAMPLE_RATE, 0.2 * SAMPLE_RATE);
    expect(peak(active)).toBeGreaterThan(0.05);
    expect(peak(silent)).toBe(0);
  });
});
