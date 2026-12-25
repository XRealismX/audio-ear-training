import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderAudioBuffer } from './exercise-renderer';
import { EVERYDAY_STEM_IDS, PRERECORDED_STEM_IDS, preloadPrerecordedStems } from './stem-library';

function energy(samples: Float32Array): number {
  return samples.reduce((total, sample) => total + sample * sample, 0);
}

describe('pre-recorded stem rendering', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('uses decoded local recordings through the public exercise renderer', async () => {
    const samples = new Float32Array(4800);
    for (let index = 0; index < samples.length; index++) {
      samples[index] = Math.sin((2 * Math.PI * 220 * index) / 48000) * 0.4;
    }
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)) })
      )
    );
    const decodeAudioData = vi.fn(() =>
      Promise.resolve({
        sampleRate: 48000,
        getChannelData: () => samples,
      })
    );
    const context = new AudioContext();
    Object.assign(context, { decodeAudioData });

    await preloadPrerecordedStems(context);
    const rendered = renderAudioBuffer(context, {
      generator: {
        type: 'stem',
        stemId: 'close-mic',
        category: 'mic-placement',
        duration: 0.05,
        seed: 4,
        variation: 0.2,
      },
      processingChain: [],
    });
    const renderedEveryday = renderAudioBuffer(context, {
      generator: {
        type: 'stem',
        stemId: 'everyday/doorbell',
        category: 'household',
        duration: 0.05,
        seed: 4,
        variation: 0,
      },
      processingChain: [],
    });

    expect(fetch).toHaveBeenCalledWith('/stems/close-mic.wav');
    expect(fetch).toHaveBeenCalledWith('/stems/everyday/doorbell.wav');
    expect(decodeAudioData).toHaveBeenCalledTimes(
      PRERECORDED_STEM_IDS.length + EVERYDAY_STEM_IDS.length
    );
    expect(energy(rendered.samples)).toBeGreaterThan(0);
    expect(energy(renderedEveryday.samples)).toBeGreaterThan(0);
  });
});
