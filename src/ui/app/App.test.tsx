import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { audioContextManager } from '@/audio/graph/audio-context';
import { repositories } from '@/storage/db';
import App from './App';
import { AudioProvider } from './providers/AudioProvider';
import { CalibrationProvider } from './providers/CalibrationProvider';
import { UserProvider } from './providers/UserProvider';

describe('App startup recovery', () => {
  afterEach(async () => {
    await audioContextManager.close();
    vi.restoreAllMocks();
  });

  it('offers a retry instead of waiting forever when the AudioContext cannot start', async () => {
    const OriginalAudioContext = global.AudioContext;
    class UnavailableAudioContext {
      constructor() {
        throw new Error('Audio hardware unavailable');
      }
    }
    global.AudioContext = UnavailableAudioContext as unknown as typeof AudioContext;

    try {
      render(
        <MemoryRouter>
          <AudioProvider>
            <CalibrationProvider>
              <UserProvider>
                <App />
              </UserProvider>
            </CalibrationProvider>
          </AudioProvider>
        </MemoryRouter>
      );

      expect(await screen.findByRole('heading', { name: 'Audio could not start' })).toBeVisible();
      expect(screen.getByText('Audio hardware unavailable')).toBeVisible();
      expect(screen.getByRole('button', { name: 'Retry audio initialization' })).toBeEnabled();
    } finally {
      global.AudioContext = OriginalAudioContext;
    }
  });

  it('offers a retry when the local user profile cannot be loaded', async () => {
    vi.spyOn(repositories.user, 'get').mockRejectedValue(new Error('IndexedDB is blocked'));

    render(
      <MemoryRouter>
        <AudioProvider>
          <CalibrationProvider>
            <UserProvider>
              <App />
            </UserProvider>
          </CalibrationProvider>
        </AudioProvider>
      </MemoryRouter>
    );

    expect(await screen.findByRole('heading', { name: 'Local data could not load' })).toBeVisible();
    expect(screen.getByText('IndexedDB is blocked')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Retry local data loading' })).toBeEnabled();
  });
});
