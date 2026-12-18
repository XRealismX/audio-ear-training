import { describe, expect, it } from 'vitest';
import type { AudioBufferSpec, DistortionType, TimbreCategory } from '../types';
import { renderAudioBuffer, renderExercisePair } from './exercise-renderer';

const SR = 48000;

function mockCtx(): AudioContext {
  return new (globalThis as { AudioContext: typeof AudioContext }).AudioContext();
}

function energy(samples: Float32Array): number {
  let total = 0;
  for (const sample of samples) total += sample * sample;
  return total;
}

function firstAudibleSample(samples: Float32Array): number {
  return samples.findIndex((sample) => Math.abs(sample) > 1e-6);
}

describe('advanced exercise rendering', () => {
  it('renders a modulated delay with independent stereo spread', () => {
    const reference: AudioBufferSpec = {
      generator: { type: 'impulse', interval: 0.12, count: 1 },
      processingChain: [],
    };
    const test: AudioBufferSpec = {
      generator: { type: 'impulse', interval: 0.12, count: 1 },
      processingChain: [
        {
          type: 'delay',
          params: {
            delayTime: 0.01,
            feedback: 0.2,
            wetLevel: 1,
            dryLevel: 0,
            modulationRate: 0,
            modulationDepth: 0,
            stereoSpread: 0.02,
          },
        },
      ],
    };

    const rendered = renderExercisePair(mockCtx(), reference, test).test.buffer;
    const left = rendered.getChannelData(0);
    const right = rendered.getChannelData(1);
    expect(firstAudibleSample(left)).toBe(Math.round(0.01 * SR));
    expect(firstAudibleSample(right)).toBe(Math.round(0.03 * SR));
    expect(left).not.toEqual(right);
  });

  it.each<DistortionType>(['tube', 'tape', 'fuzz', 'bitcrush'])(
    'renders deterministic, audible %s waveshaping',
    (type) => {
      const reference: AudioBufferSpec = {
        generator: {
          type: 'oscillator',
          params: { type: 'sine', frequency: 220 },
          duration: 0.08,
          seed: 8,
        },
        processingChain: [],
      };
      const test: AudioBufferSpec = {
        ...reference,
        processingChain: [
          {
            type: 'distortion',
            params: { type, drive: 45, tone: 0.65, level: 0.8, mix: 1 },
          },
        ],
      };

      const first = renderExercisePair(mockCtx(), reference, test);
      const second = renderExercisePair(mockCtx(), reference, test);
      expect(first.test.samples).not.toEqual(first.reference.samples);
      expect(first.test.samples).toEqual(second.test.samples);
      expect(energy(first.test.samples)).toBeGreaterThan(0);
      expect(first.test.samples.every(Number.isFinite)).toBe(true);
    }
  );

  it('renders cents deviation and distinct pitched source timbres', () => {
    const context = mockCtx();
    const source = (timbre: 'sine' | 'piano' | 'voice', detune = 0): AudioBufferSpec => ({
      generator: {
        type: 'oscillator',
        params: { type: 'sine', frequency: 440, detune },
        duration: 0.08,
        seed: 12,
        timbre,
      },
      processingChain: [],
    });

    const tuned = renderAudioBuffer(context, source('sine'));
    const sharp = renderAudioBuffer(context, source('sine', 100));
    const piano = renderAudioBuffer(context, source('piano'));
    const voice = renderAudioBuffer(context, source('voice'));
    expect(sharp.samples).not.toEqual(tuned.samples);
    expect(piano.samples).not.toEqual(tuned.samples);
    expect(voice.samples).not.toEqual(piano.samples);
    expect(energy(piano.samples)).toBeGreaterThan(0);
    expect(energy(voice.samples)).toBeGreaterThan(0);
  });

  it.each<TimbreCategory>(['mic-placement', 'amp-sim', 'synth-patch', 'instrument'])(
    'renders deterministic source stems and generative variations for %s',
    (category) => {
      const stem = (stemId: string, variation = 0): AudioBufferSpec => ({
        generator: { type: 'stem', stemId, category, duration: 0.08, seed: 33, variation },
        processingChain: [],
      });
      const context = mockCtx();
      const base = renderAudioBuffer(context, stem('close-mic'));
      const repeated = renderAudioBuffer(context, stem('close-mic'));
      const variation = renderAudioBuffer(context, stem('close-mic', 0.8));
      const other = renderAudioBuffer(context, stem('far-mic'));

      expect(energy(base.samples)).toBeGreaterThan(0);
      expect(base.samples).toEqual(repeated.samples);
      expect(variation.samples).not.toEqual(base.samples);
      expect(other.samples).not.toEqual(base.samples);
    }
  );

  it('sums 4-8 track mixes with relative levels and stereo placement', () => {
    const tracks = [
      { id: 'kick', label: 'Kick', frequency: 70, pan: -0.5, waveform: 'sine' as const },
      { id: 'bass', label: 'Bass', frequency: 110, pan: 0.5, waveform: 'triangle' as const },
      { id: 'keys', label: 'Keys', frequency: 330, pan: -0.2, waveform: 'sawtooth' as const },
      { id: 'voice', label: 'Voice', frequency: 440, pan: 0.2, waveform: 'sine' as const },
    ];
    const mix = (levels: number[]): AudioBufferSpec => ({
      generator: { type: 'mix', tracks, levels, duration: 0.08, seed: 5 },
      processingChain: [],
    });
    const context = mockCtx();
    const balanced = renderAudioBuffer(context, mix([-12, -12, -12, -12]));
    const loudVoice = renderAudioBuffer(context, mix([-12, -12, -12, 0]));

    expect(energy(balanced.samples)).toBeGreaterThan(0);
    expect(loudVoice.samples).not.toEqual(balanced.samples);
    expect(balanced.buffer.getChannelData(0)).not.toEqual(balanced.buffer.getChannelData(1));
    expect(balanced.samples.every(Number.isFinite)).toBe(true);
  });
});
