import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { audioContextManager } from '@/audio/graph/audio-context';
import { AudioProvider, useAudioContext } from './AudioProvider';

function AudioStatus() {
  const { audioContext, backend, error, isReady } = useAudioContext();
  return (
    <div>
      <p>{isReady ? 'Audio ready' : 'Audio unavailable'}</p>
      <p>{backend}</p>
      <p>{audioContext ? 'Playback graph available' : 'No playback graph'}</p>
      <p>{error?.message ?? 'No fatal error'}</p>
    </div>
  );
}

describe('AudioProvider graceful degradation', () => {
  afterEach(async () => {
    await audioContextManager.close();
    vi.restoreAllMocks();
  });

  it('keeps a main-thread playback graph available when AudioWorklet loading fails', async () => {
    const OriginalAudioContext = global.AudioContext;
    class WorkletFailureAudioContext extends OriginalAudioContext {
      constructor(options?: AudioContextOptions) {
        super(options);
        Object.defineProperty(this, 'audioWorklet', {
          value: { addModule: vi.fn().mockRejectedValue(new Error('Worklet blocked')) },
        });
      }
    }
    global.AudioContext = WorkletFailureAudioContext;

    try {
      render(
        <AudioProvider>
          <AudioStatus />
        </AudioProvider>
      );

      expect(await screen.findByText('Audio ready')).toBeVisible();
      expect(screen.getByText('main-thread')).toBeVisible();
      expect(screen.getByText('Playback graph available')).toBeVisible();
      expect(screen.getByText('No fatal error')).toBeVisible();
    } finally {
      global.AudioContext = OriginalAudioContext;
    }
  });
});
