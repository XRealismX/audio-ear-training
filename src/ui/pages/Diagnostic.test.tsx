import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../app/App';
import { AudioProvider } from '../app/providers/AudioProvider';
import { CalibrationProvider } from '../app/providers/CalibrationProvider';
import { UserProvider } from '../app/providers/UserProvider';
import { audioContextManager } from '@/audio/graph/audio-context';
import type { CalibrationProfile, Trial, UserProfile } from '@/audio/types';
import { repositories } from '@/storage/db';
import { getDomainSpec } from '@/diagnostic';

const calibrationProfile: CalibrationProfile = {
  id: 'profile-1',
  name: 'Test headphones',
  deviceId: 'default',
  compensationCurve: [],
  splOffsetDb: 0,
  measuredAt: 1,
  confidence: 'spl',
};

type TestUser = ReturnType<typeof userEvent.setup>;

async function click(user: TestUser, element: Element) {
  await act(async () => {
    await user.click(element);
  });
}

async function keyboard(user: TestUser, keys: string) {
  await act(async () => {
    await user.keyboard(keys);
  });
}

async function focus(element: HTMLElement) {
  await act(async () => {
    element.focus();
    await Promise.resolve();
  });
}

function createUser(): UserProfile {
  return {
    id: 'user-1',
    createdAt: 1,
    calibrationProfiles: [calibrationProfile],
    activeProfileId: calibrationProfile.id,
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
}

describe('Diagnostic assessment', () => {
  let storedUser: UserProfile;
  let trials: Trial[];

  beforeEach(() => {
    vi.spyOn(Date, 'now').mockReturnValue(1700000000000);
    localStorage.clear();
    localStorage.setItem('calibration-profiles', JSON.stringify([calibrationProfile]));
    localStorage.setItem('active-calibration-profile', calibrationProfile.id);
    localStorage.setItem(
      'onboarding-draft',
      JSON.stringify({ step: 'complete', deviceId: calibrationProfile.deviceId })
    );

    storedUser = createUser();
    trials = [];
    vi.spyOn(repositories.user, 'get').mockImplementation(() => Promise.resolve(storedUser));
    vi.spyOn(repositories.user, 'put').mockImplementation((user) => {
      storedUser = user;
      return Promise.resolve();
    });
    vi.spyOn(repositories.trials, 'getNextId').mockImplementation(() =>
      Promise.resolve(trials.length + 1)
    );
    vi.spyOn(repositories.trials, 'put').mockImplementation((trial) => {
      trials.push(trial);
      return Promise.resolve();
    });
    vi.spyOn(repositories.moduleProgress, 'get').mockResolvedValue(undefined);
    vi.spyOn(repositories.moduleProgress, 'put').mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function renderDiagnostic() {
    await act(async () => {
      render(
        <MemoryRouter
          initialEntries={['/diagnostic']}
          future={{ v7_startTransition: true, v7_relativeSplatPath: true }}
        >
          <AudioProvider>
            <CalibrationProvider>
              <UserProvider>
                <App />
              </UserProvider>
            </CalibrationProvider>
          </AudioProvider>
        </MemoryRouter>
      );
      await Promise.resolve();
    });
  }

  it('shows pending and current status for the nine-domain battery', async () => {
    const user = userEvent.setup();
    await renderDiagnostic();

    expect(await screen.findAllByText('Pending')).toHaveLength(8);
    expect(screen.getByText('Current')).toBeVisible();
    expect(screen.getByRole('list', { name: 'Diagnostic domains' }).children).toHaveLength(9);
    expect(screen.getByText('Timbre & Source Identification')).toBeVisible();
    expect(screen.getByText('Mix Balance & Masking')).toBeVisible();
    await click(user, screen.getByRole('button', { name: 'Start Assessment' }));
    expect(screen.getByText('0/30 trials')).toBeVisible();
  });

  it('automatically loads the next domain and announces overall progress', async () => {
    const user = userEvent.setup();
    await renderDiagnostic();

    await click(user, await screen.findByRole('button', { name: 'Start Assessment' }));
    for (let trial = 0; trial < 30; trial++) {
      await click(user, screen.getByRole('radio', { name: 'Interval A' }));
      const nextTrial = screen.queryByRole('button', { name: 'Next Trial' });
      if (!nextTrial) break;
      await click(user, nextTrial);
    }

    expect(screen.queryByRole('button', { name: 'Next Domain' })).not.toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Play Interval A' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Level / Loudness' })).toBeVisible();
    expect(screen.getByTestId('lufs-value')).toBeVisible();
    expect(screen.getByRole('progressbar', { name: 'Diagnostic progress' })).toHaveAttribute(
      'aria-valuenow',
      '11'
    );
    expect(screen.getByRole('status')).toHaveTextContent(/Correct!|Incorrect/);
    expect(screen.getByRole('status')).toHaveTextContent(/Frequency Discrimination complete/i);
    expect(screen.getByRole('status')).toHaveTextContent(/Level \/ Loudness started/i);
    expect(screen.getByRole('button', { name: 'Play Interval A' })).toHaveFocus();
    expect(screen.getAllByText('Complete')).toHaveLength(1);
    expect(screen.getAllByText('Pending')).toHaveLength(7);
  }, 15000);

  it('distinguishes the correct answer from an incorrect selected interval', async () => {
    const user = userEvent.setup();
    await renderDiagnostic();

    await click(user, await screen.findByRole('button', { name: 'Start Assessment' }));
    const correctAnswer = getDomainSpec('frequency').generateExercise(0.5, 0).correctAnswer;
    const incorrectAnswer = correctAnswer === 'A' ? 'B' : 'A';
    await click(user, screen.getByRole('radio', { name: `Interval ${incorrectAnswer}` }));

    expect(screen.getByRole('status')).toHaveTextContent(/Incorrect/);
    const correctCard = screen.getByRole('group', { name: `Interval ${correctAnswer}` });
    expect(within(correctCard).getByText('Correct answer')).toBeVisible();
    const selectedCard = screen.getByRole('group', { name: `Interval ${incorrectAnswer}` });
    expect(within(selectedCard).getByText('Your choice')).toBeVisible();
  });

  it('announces progress and feedback and supports Space and Enter controls', async () => {
    const user = userEvent.setup();
    await renderDiagnostic();

    const progress = await screen.findByRole('progressbar', { name: 'Diagnostic progress' });
    expect(progress).toHaveAttribute('aria-valuenow', '0');
    expect(progress).toHaveAttribute('aria-valuetext', '0 of 9 domains complete');
    await click(user, screen.getByRole('button', { name: 'Start Assessment' }));

    await focus(screen.getByRole('button', { name: 'Play Interval A' }));
    await keyboard(user, ' ');
    expect(screen.getByRole('button', { name: 'Playing Interval A' })).toBeVisible();

    await focus(screen.getByRole('radio', { name: 'Interval A' }));
    await keyboard(user, '{Enter}');
    expect(screen.getByRole('button', { name: 'Playing Interval A' })).toBeVisible();

    await keyboard(user, 'a');

    expect(screen.getByRole('status')).toHaveTextContent(/Correct!|Incorrect/);
    expect(screen.getByRole('status')).toHaveTextContent(/correct answer was [AB]/);
    expect(screen.getByText('1/30 trials')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Next Trial' })).toHaveFocus();
  });

  it('plays the selected interval with Enter when no control has focus', async () => {
    const user = userEvent.setup();
    await renderDiagnostic();

    await click(user, await screen.findByRole('button', { name: 'Start Assessment' }));
    await keyboard(user, '{Enter}');

    expect(screen.getByRole('button', { name: 'Playing Interval A' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Next Trial' })).not.toBeInTheDocument();
  });

  it('supports direct letter choices and arrow-key choice navigation', async () => {
    const user = userEvent.setup();
    await renderDiagnostic();

    await click(user, await screen.findByRole('button', { name: 'Start Assessment' }));
    await keyboard(user, '{ArrowRight}');
    expect(screen.getByRole('radio', { name: 'Interval B' })).toHaveFocus();
    expect(screen.queryByRole('button', { name: 'Next Trial' })).not.toBeInTheDocument();

    await keyboard(user, 'b');
    expect(screen.getByRole('status')).toHaveTextContent(/correct answer was [AB]/);

    await click(user, screen.getByRole('button', { name: 'Next Trial' }));
    await keyboard(user, '{ArrowLeft}');
    expect(screen.getByRole('radio', { name: 'Interval A' })).toHaveFocus();
  });

  it('stops the previous audio source when advancing to the next trial', async () => {
    const user = userEvent.setup();
    await renderDiagnostic();

    await click(user, await screen.findByRole('button', { name: 'Start Assessment' }));
    await click(user, screen.getByRole('button', { name: 'Play Interval A' }));
    const context = audioContextManager.getAudioContext();
    const createBufferSource = Reflect.get(context!, 'createBufferSource') as ReturnType<
      typeof vi.fn
    >;
    const source = createBufferSource.mock.results.at(-1)?.value as AudioBufferSourceNode;

    await click(user, screen.getByRole('radio', { name: 'Interval A' }));
    await click(user, screen.getByRole('button', { name: 'Next Trial' }));

    expect(Reflect.get(source, 'stop')).toHaveBeenCalledOnce();
    expect(Reflect.get(source, 'disconnect')).toHaveBeenCalled();
  });

  it('does not play when no calibrated playback output is available', async () => {
    const user = userEvent.setup();
    vi.spyOn(audioContextManager, 'getPlaybackNode').mockReturnValue(null);
    await renderDiagnostic();

    await click(user, await screen.findByRole('button', { name: 'Start Assessment' }));
    await click(user, screen.getByRole('button', { name: 'Play Interval A' }));

    expect(screen.queryByRole('button', { name: 'Playing Interval A' })).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(/audio output is unavailable/i);
  });

  it('plays each interval without revealing the changed stimulus before feedback', async () => {
    const user = userEvent.setup();
    await renderDiagnostic();

    await click(user, await screen.findByRole('button', { name: 'Start Assessment' }));

    expect(screen.getByRole('radiogroup', { name: 'Which interval changed?' })).toBeVisible();
    expect(screen.getByRole('group', { name: 'Playback' })).toBeVisible();
    expect(screen.getByRole('region', { name: 'Real-time audio analysis' })).toBeVisible();

    const playA = screen.getByRole('button', { name: 'Play Interval A' });
    expect(screen.getByRole('button', { name: 'Play Interval B' })).toBeVisible();
    expect(screen.queryByText(/Flat response \(no EQ\)/)).not.toBeInTheDocument();
    expect(screen.queryByText(/dB at .* Hz/)).not.toBeInTheDocument();

    const context = audioContextManager.getAudioContext();
    expect(context).not.toBeNull();
    const createBufferSource = Reflect.get(context!, 'createBufferSource') as ReturnType<
      typeof vi.fn
    >;
    await click(user, playA);

    const source = createBufferSource.mock.results.at(-1)?.value as AudioBufferSourceNode;
    expect(source.buffer).not.toBeNull();
    expect(Reflect.get(source, 'start')).toHaveBeenCalledOnce();
  });

  it('renders DAW-style visual feedback alongside the response control', async () => {
    const user = userEvent.setup();
    await renderDiagnostic();

    await click(user, await screen.findByRole('button', { name: 'Start Assessment' }));

    expect(screen.getByRole('region', { name: 'Real-time audio analysis' })).toBeVisible();
    expect(screen.getByRole('radiogroup', { name: 'Which interval changed?' })).toBeVisible();
    expect(screen.getAllByRole('radio')).toHaveLength(2);
  });
});
