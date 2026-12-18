import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { ModuleTraining } from './ModuleTraining';
import { AudioProvider } from '../app/providers/AudioProvider';
import { UserProvider } from '../app/providers/UserProvider';
import { audioContextManager } from '@/audio/graph/audio-context';
import { repositories } from '@/storage/db';
import type { ModuleProgress, TrainingSession, Trial, UserProfile } from '@/audio/types';
import { timbreModule } from '@/modules/timbre';
import { mixBalanceModule } from '@/modules/mix-balance';

const userProfile: UserProfile = {
  id: 'user-1',
  createdAt: 1,
  calibrationProfiles: [],
  activeProfileId: '',
  goals: [],
  preferences: {
    theme: 'dark',
    defaultSampleRate: 48000,
    sessionLengthMinutes: 20,
    audioLatencyHint: 'interactive',
    showPerceptualDescriptions: true,
    reducedMotion: false,
    highContrast: false,
  },
};

async function renderTraining(moduleId = 'eq') {
  await act(async () => {
    render(
      <MemoryRouter
        initialEntries={[`/module/${moduleId}`]}
        future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
      >
        <AudioProvider>
          <UserProvider>
            <a href="/">Training navigation</a>
            <Routes>
              <Route path="/module/:moduleId" element={<ModuleTraining />} />
            </Routes>
          </UserProvider>
        </AudioProvider>
      </MemoryRouter>
    );
    await Promise.resolve();
  });
}

describe('ModuleTraining', () => {
  let trials: Trial[];
  let putSession: MockInstance<[session: TrainingSession], Promise<void>>;

  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    trials = [];
    vi.spyOn(repositories.user, 'get').mockResolvedValue(userProfile);
    vi.spyOn(repositories.trials, 'getByModule').mockResolvedValue([]);
    vi.spyOn(repositories.trials, 'getNextId').mockImplementation(() =>
      Promise.resolve(trials.length + 1)
    );
    vi.spyOn(repositories.trials, 'put').mockImplementation((trial) => {
      trials.push(trial);
      return Promise.resolve();
    });
    vi.spyOn(repositories.moduleProgress, 'get').mockResolvedValue(undefined);
    vi.spyOn(repositories.moduleProgress, 'put').mockResolvedValue(undefined);
    putSession = vi.spyOn(repositories.sessions, 'put').mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('supports playback, answer, and advance keyboard shortcuts with explicit feedback', async () => {
    const user = userEvent.setup();
    await renderTraining();
    await act(async () => {
      await user.click(await screen.findByRole('button', { name: 'Start Session' }));
    });

    const context = audioContextManager.getAudioContext();
    expect(context).not.toBeNull();
    const createBufferSource = Reflect.get(context!, 'createBufferSource') as ReturnType<
      typeof vi.fn
    >;
    createBufferSource.mockClear();

    await act(async () => {
      await user.keyboard(' ');
    });
    expect(createBufferSource).toHaveBeenCalledOnce();

    await act(async () => {
      await user.keyboard('b');
    });
    const feedback = await screen.findByRole('status');
    expect(feedback).toHaveTextContent(/Your response: B/);
    expect(feedback).toHaveTextContent(/Target: [AB]/);
    expect(screen.getByRole('progressbar', { name: 'Session progress' })).toHaveAttribute(
      'aria-valuenow',
      '1'
    );

    const next = screen.getByRole('button', { name: 'Next Trial' });
    expect(next).toHaveFocus();
    await act(async () => {
      await user.keyboard('{Enter}');
    });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Choose A' })).toBeVisible();
  });

  it('persists one completed session after ten adaptive trials', async () => {
    const user = userEvent.setup();
    await renderTraining();
    await act(async () => {
      await user.click(await screen.findByRole('button', { name: 'Start Session' }));
    });

    for (let trial = 0; trial < 10; trial++) {
      await act(async () => {
        await user.click(screen.getByRole('button', { name: 'Choose A' }));
      });
      const next = await screen.findByRole('button', {
        name: trial === 9 ? 'Finish Session' : 'Next Trial',
      });
      await act(async () => {
        await user.click(next);
      });
    }

    expect(await screen.findByRole('heading', { name: 'Session Complete' })).toBeVisible();
    expect(screen.getByText(/10 trials ·/)).toBeVisible();
    expect(putSession).toHaveBeenCalledOnce();
    const savedSession = putSession.mock.calls[0][0];
    expect(savedSession).toMatchObject({
      moduleId: 'eq',
      mode: 'ab',
      totalTrials: 10,
      correctTrials: trials.filter((trial) => trial.correct).length,
    });
    expect(typeof savedSession.startedAt).toBe('number');
    expect(typeof savedSession.completedAt).toBe('number');
    expect(trials).toHaveLength(10);
  }, 15000);

  it.each(['spatial', 'level'])(
    'shows the real-time spectrum and waveform for %s',
    async (moduleId) => {
      const user = userEvent.setup();
      await renderTraining(moduleId);
      await act(async () => {
        await user.click(await screen.findByRole('button', { name: 'Start Session' }));
      });

      expect(screen.getByLabelText('Real-time frequency spectrum')).toBeVisible();
      expect(screen.getByLabelText('Real-time waveform')).toBeVisible();
    }
  );

  it.each([
    ['reverb', 'Decay Time'],
    ['delay', 'Modulation Rate'],
    ['distortion', 'Distortion Type'],
    ['pitch', 'Cents Deviation'],
  ])(
    'renders and submits the %s advanced controls',
    async (moduleId, controlLabel) => {
      const user = userEvent.setup();
      await renderTraining(moduleId);
      if (moduleId !== 'delay') {
        await act(async () => {
          await user.click(screen.getByRole('button', { name: /Adjust & Match/ }));
        });
      }
      await act(async () => {
        await user.click(await screen.findByRole('button', { name: 'Start Session' }));
      });

      expect(screen.getByLabelText(controlLabel)).toBeVisible();
      await act(async () => {
        await user.click(screen.getByRole('button', { name: 'Play Your Match' }));
      });
      await act(async () => {
        await user.click(screen.getByRole('button', { name: 'Submit Match' }));
      });
      expect(await screen.findByText(/^(Correct!|Incorrect)$/)).toBeVisible();
      expect(trials[0].response).toMatchObject({ type: 'adjust-match' });
    },
    20000
  );

  it('renders 4-8 multi-track faders and submits every relative level', async () => {
    const user = userEvent.setup();
    await renderTraining('mix-balance');
    await act(async () => {
      await user.click(await screen.findByRole('button', { name: 'Start Session' }));
    });

    const faders = screen.getAllByLabelText(/ Level$/);
    expect(faders.length).toBeGreaterThanOrEqual(4);
    expect(faders.length).toBeLessThanOrEqual(8);
    await act(async () => {
      await user.click(screen.getByRole('button', { name: 'Play Your Match' }));
      await user.click(screen.getByRole('button', { name: 'Submit Match' }));
    });
    expect(await screen.findByText(/^(Correct!|Incorrect)$/)).toBeVisible();
    expect(trials[0].response).toMatchObject({ type: 'adjust-match' });
    if (trials[0].response.type === 'adjust-match') {
      expect(Object.keys(trials[0].response.params)).toHaveLength(faders.length);
    }
  }, 20000);

  it('reproduces the exact target audio, including masking EQ, at matched fader levels', async () => {
    const fixedExercise = mixBalanceModule.generateExercise(
      { level: 0.5, balanceLevel: 0.4, maskingLevel: 0.7, focus: 'masking' },
      23
    );
    vi.spyOn(mixBalanceModule, 'generateExercise').mockReturnValue(fixedExercise);
    const user = userEvent.setup();
    await renderTraining('mix-balance');
    await act(async () => {
      await user.click(await screen.findByRole('button', { name: 'Start Session' }));
    });

    const context = audioContextManager.getAudioContext();
    const createBufferSource = Reflect.get(context!, 'createBufferSource') as ReturnType<
      typeof vi.fn
    >;
    createBufferSource.mockClear();
    await act(async () => {
      await user.click(screen.getByRole('button', { name: 'Play Target' }));
    });
    const targetSource = createBufferSource.mock.results.at(-1)?.value as AudioBufferSourceNode;
    const targetBuffer = targetSource.buffer;
    await act(async () => {
      targetSource.onended?.(new Event('ended'));
      await Promise.resolve();
    });

    const targetLevels = fixedExercise.metadata.targetLevels as number[];
    const faders = screen.getAllByLabelText(/ Level$/);
    await act(async () => {
      faders.forEach((fader, index) => {
        fireEvent.change(fader, { target: { value: String(targetLevels[index]) } });
      });
      await user.click(screen.getByRole('button', { name: 'Play Your Match' }));
    });
    const previewSource = createBufferSource.mock.results.at(-1)?.value as AudioBufferSourceNode;
    expect(previewSource.buffer?.getChannelData(0)).toEqual(targetBuffer?.getChannelData(0));
    expect(previewSource.buffer?.getChannelData(1)).toEqual(targetBuffer?.getChannelData(1));
  }, 20000);

  it('submits the altered interval, affected track, and issue in Mix 2AFC', async () => {
    const user = userEvent.setup();
    await renderTraining('mix-balance');
    await act(async () => {
      await user.click(screen.getByRole('button', { name: /2AFC/ }));
      await user.click(await screen.findByRole('button', { name: 'Start Session' }));
    });

    expect(screen.getByLabelText('Affected Track')).toBeVisible();
    expect(screen.getByLabelText('Mix Issue')).toBeVisible();
    await act(async () => {
      await user.selectOptions(screen.getByLabelText('Affected Track'), '1');
      await user.selectOptions(screen.getByLabelText('Mix Issue'), 'masked');
      await user.click(screen.getByRole('button', { name: 'Choose Interval 1' }));
    });
    expect(await screen.findByText(/^(Correct!|Incorrect)$/)).toBeVisible();
    expect(trials[0].response).toEqual({
      type: 'mix-identification',
      interval: 1,
      trackIndex: 1,
      assessment: 'masked',
    });
  }, 20000);

  it('supports four-option timbre identification with the D shortcut', async () => {
    const user = userEvent.setup();
    await renderTraining('timbre');
    await act(async () => {
      await user.click(await screen.findByRole('button', { name: 'Start Session' }));
    });

    expect(screen.getAllByRole('button', { name: /^Option [1-4]:/ })).toHaveLength(4);
    expect(screen.getByRole('button', { name: 'Play Source' })).toBeVisible();
    await act(async () => {
      await user.keyboard('d');
    });
    expect(await screen.findByText(/^(Correct!|Incorrect)$/)).toBeVisible();
    expect(trials[0].response).toEqual({ type: 'multiple-choice', index: 3 });
  }, 20000);

  it('uses the restored FSRS schedule on the first trial of a resumed session', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1700000000000);
    const previousHistory: Trial[] = [
      {
        id: 1,
        timestamp: 1700000000000,
        moduleId: 'timbre',
        seed: 10,
        difficulty: {
          level: 0.5,
          category: 'instrument',
          itemId: 'instrument:instrument-bass',
        },
        response: { type: 'multiple-choice', index: 2 },
        correct: true,
        reactionTime: 500,
        difficultyLevel: 0.5,
      },
    ];
    const engine = timbreModule.createProgressionEngine();
    engine.estimateThreshold(previousHistory);
    const expectedDifficulty = engine.nextDifficulty(previousHistory);
    const previousProgress: ModuleProgress = {
      moduleId: 'timbre',
      domain: 'timbre',
      currentDifficulty: expectedDifficulty,
      thresholdHistory: [],
      totalTrials: 1,
      correctTrials: 1,
      lastTrained: 1700000000000,
      streakDays: 1,
      bestThreshold: null,
      engineState: engine.serialize(),
    };
    vi.spyOn(repositories.trials, 'getByModule').mockResolvedValue(previousHistory);
    vi.spyOn(repositories.moduleProgress, 'get').mockResolvedValue(previousProgress);

    const user = userEvent.setup();
    await renderTraining('timbre');
    await act(async () => {
      await user.click(await screen.findByRole('button', { name: 'Start Session' }));
    });
    await screen.findByRole('button', { name: 'Play Source' });
    await act(async () => {
      await user.click(screen.getByRole('button', { name: /^Option 1:/ }));
    });

    expect(await screen.findByText(/^(Correct!|Incorrect)$/)).toBeVisible();
    expect(trials[0].difficulty.itemId).toBe(expectedDifficulty.itemId);
  }, 20000);

  it('does not override Enter on a focused navigation link', async () => {
    const user = userEvent.setup();
    await renderTraining();
    await act(async () => {
      await user.click(await screen.findByRole('button', { name: 'Start Session' }));
    });

    const link = screen.getByRole('link', { name: 'Training navigation' });
    link.focus();
    const notPrevented = fireEvent.keyDown(link, { key: 'Enter' });

    expect(notPrevented).toBe(true);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(trials).toHaveLength(0);
  });
});
