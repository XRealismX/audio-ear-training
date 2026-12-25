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
import {
  DiagnosticBattery,
  EVERYDAY_SOURCES,
  getDomainSpec,
  getReferenceInterval,
} from '@/diagnostic';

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

  /** Starts the battery and bypasses the per-domain intro screen (issue #21). */
  async function startScoredTrials(user: TestUser) {
    await click(user, await screen.findByRole('button', { name: 'Start Assessment' }));
    await click(user, await screen.findByRole('button', { name: 'Skip to scored trials' }));
  }

  it('shows pending and current status for the ten-domain battery', async () => {
    const user = userEvent.setup();
    await renderDiagnostic();

    expect(await screen.findAllByText('Pending')).toHaveLength(9);
    expect(screen.getByText('Current')).toBeVisible();
    expect(screen.getByRole('list', { name: 'Diagnostic domains' }).children).toHaveLength(10);
    expect(screen.getByText('Timbre Discrimination')).toBeVisible();
    expect(screen.getByText('Source Identification')).toBeVisible();
    expect(screen.getByText('Mix Balance & Masking')).toBeVisible();
    await click(user, screen.getByRole('button', { name: 'Start Assessment' }));
    expect(screen.getByText('0/30 trials')).toBeVisible();
  });

  it('automatically loads the next domain and announces overall progress', async () => {
    const user = userEvent.setup();
    await renderDiagnostic();

    await startScoredTrials(user);
    for (let trial = 0; trial < 30; trial++) {
      await click(user, screen.getByRole('radio', { name: 'Interval A' }));
      const nextTrial = screen.queryByRole('button', { name: 'Next Trial' });
      if (!nextTrial) {
        expect(
          screen.getByRole('heading', { name: 'Frequency Discrimination complete' })
        ).toBeVisible();
        expect(screen.queryByText(/difficulty \d+%/i)).not.toBeInTheDocument();
        break;
      }
      await click(user, nextTrial);
    }

    expect(screen.queryByRole('button', { name: 'Next Domain' })).not.toBeInTheDocument();
    // The domain completion auto-advances after 350 ms; wait for the intro.
    expect(
      await screen.findByRole('heading', { name: 'Before you start: how this test works' })
    ).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Level / Loudness' })).toBeVisible();
    expect(screen.getByRole('progressbar', { name: 'Diagnostic progress' })).toHaveAttribute(
      'aria-valuenow',
      '10'
    );
    expect(screen.getByRole('status')).toHaveTextContent(/Correct!|Incorrect/);
    expect(screen.getByRole('status')).toHaveTextContent(/Frequency Discrimination complete/i);
    expect(screen.getByRole('status')).toHaveTextContent(/Up next: Level \/ Loudness/i);
    expect(
      screen.getByRole('heading', { name: 'Before you start: how this test works' })
    ).toHaveFocus();
    expect(screen.getAllByText('Complete')).toHaveLength(1);
    expect(screen.getAllByText('Pending')).toHaveLength(8);

    await click(user, screen.getByRole('button', { name: 'Skip to scored trials' }));
    expect(screen.getByRole('button', { name: 'Play Interval A' })).toBeVisible();
    // Visualizer hidden during trial (issue #27 fix)
    expect(screen.queryByTestId('lufs-value')).not.toBeInTheDocument();
  }, 15000);

  it('distinguishes the correct answer from an incorrect selected interval', async () => {
    const user = userEvent.setup();
    await renderDiagnostic();

    await startScoredTrials(user);
    const correctAnswer = getDomainSpec('frequency').generateExercise(0.5, 0).correctAnswer;
    const incorrectAnswer = correctAnswer === 'A' ? 'B' : 'A';
    await click(user, screen.getByRole('radio', { name: `Interval ${incorrectAnswer}` }));

    expect(screen.getByRole('status')).toHaveTextContent(/Incorrect/);
    expect(screen.getByRole('status')).not.toHaveTextContent(/difficulty/i);
    expect(screen.getByText(`The changed interval was ${correctAnswer}`)).toBeVisible();
    expect(screen.queryByText(/difficulty \d+%/i)).not.toBeInTheDocument();
    expect(trials).toHaveLength(1);
    expect(trials[0].difficultyLevel).toBeCloseTo(0.5, 5);
    expect(trials[0].difficulty).toBeDefined();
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
    expect(progress).toHaveAttribute('aria-valuetext', '0 of 10 domains complete');
    await startScoredTrials(user);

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

    await startScoredTrials(user);
    await keyboard(user, '{Enter}');

    expect(screen.getByRole('button', { name: 'Playing Interval A' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Next Trial' })).not.toBeInTheDocument();
  });

  it('supports direct letter choices and arrow-key choice navigation', async () => {
    const user = userEvent.setup();
    await renderDiagnostic();

    await startScoredTrials(user);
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

    await startScoredTrials(user);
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

    await startScoredTrials(user);
    await click(user, screen.getByRole('button', { name: 'Play Interval A' }));

    expect(screen.queryByRole('button', { name: 'Playing Interval A' })).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(/audio output is unavailable/i);
  });

  it('plays each interval without revealing the changed stimulus before feedback', async () => {
    const user = userEvent.setup();
    await renderDiagnostic();

    await startScoredTrials(user);

    expect(screen.getByRole('radiogroup', { name: 'Which interval changed?' })).toBeVisible();
    expect(screen.getByRole('group', { name: 'Playback' })).toBeVisible();
    // Visualizer hidden during playback (issue #27 fix)
    expect(
      screen.queryByRole('region', { name: 'Real-time audio analysis' })
    ).not.toBeInTheDocument();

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

  it('never renders the real-time audio analysis visualizer in any diagnostic phase', async () => {
    const user = userEvent.setup();
    await renderDiagnostic();

    // Idle
    expect(
      screen.queryByRole('region', { name: 'Real-time audio analysis' })
    ).not.toBeInTheDocument();

    // Intro
    await click(user, await screen.findByRole('button', { name: 'Start Assessment' }));
    expect(
      screen.queryByRole('region', { name: 'Real-time audio analysis' })
    ).not.toBeInTheDocument();

    // Example trial (before and after answer)
    await click(user, screen.getByRole('button', { name: 'Try an example' }));
    expect(
      screen.queryByRole('region', { name: 'Real-time audio analysis' })
    ).not.toBeInTheDocument();
    await click(user, screen.getByRole('radio', { name: 'Interval A' }));
    expect(
      screen.queryByRole('region', { name: 'Real-time audio analysis' })
    ).not.toBeInTheDocument();

    // Scored trial (before and after answer)
    await click(user, screen.getByRole('button', { name: 'Start scored trials' }));
    expect(
      screen.queryByRole('region', { name: 'Real-time audio analysis' })
    ).not.toBeInTheDocument();
    await click(user, screen.getByRole('radio', { name: 'Interval A' }));
    expect(
      screen.queryByRole('region', { name: 'Real-time audio analysis' })
    ).not.toBeInTheDocument();

    // Next trial
    await click(user, screen.getByRole('button', { name: 'Next Trial' }));
    expect(
      screen.queryByRole('region', { name: 'Real-time audio analysis' })
    ).not.toBeInTheDocument();
  });

  it('explains each domain and offers an unscored example trial before scored trials', async () => {
    const user = userEvent.setup();
    await renderDiagnostic();

    await click(user, await screen.findByRole('button', { name: 'Start Assessment' }));

    expect(
      screen.getByRole('heading', { name: 'Before you start: how this test works' })
    ).toBeVisible();
    expect(screen.getByText('What you hear')).toBeVisible();
    expect(screen.getByText('What changes')).toBeVisible();
    expect(screen.getByText('What to listen for')).toBeVisible();
    expect(screen.getByText('How to answer')).toBeVisible();
    expect(
      screen.queryByRole('radiogroup', { name: 'Which interval changed?' })
    ).not.toBeInTheDocument();

    const exampleButton = screen.getByRole('button', { name: 'Try an example' });
    const skipButton = screen.getByRole('button', { name: 'Skip to scored trials' });
    expect(exampleButton).toBeVisible();
    expect(exampleButton).toHaveClass('whitespace-nowrap');
    expect(skipButton).toBeVisible();
    expect(skipButton).toHaveClass('whitespace-nowrap');

    await click(user, exampleButton);

    expect(screen.getByRole('radiogroup', { name: 'Which interval changed?' })).toBeVisible();
    expect(screen.getByText(/Example — not scored/)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Play Reference' })).not.toBeInTheDocument();
    expect(screen.getByText('0/30 trials')).toBeVisible();

    await click(user, screen.getByRole('radio', { name: 'Interval A' }));
    expect(screen.getByRole('status')).toHaveTextContent(/not scored/i);
    expect(screen.getByRole('status')).not.toHaveTextContent(/difficulty \d+ percent/i);
    expect(screen.queryByText(/difficulty \d+%/i)).not.toBeInTheDocument();
    expect(trials).toHaveLength(0);

    await click(user, screen.getByRole('button', { name: 'Start scored trials' }));
    expect(screen.getByRole('radiogroup', { name: 'Which interval changed?' })).toBeVisible();
    expect(screen.queryByText(/Example — not scored/)).not.toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Before you start: how this test works' })
    ).not.toBeInTheDocument();
    expect(trials).toHaveLength(0);
  });

  it('plays a cached reference preview on the domain intro and stops it when starting trials', async () => {
    const user = userEvent.setup();
    await renderDiagnostic();

    await click(user, await screen.findByRole('button', { name: 'Start Assessment' }));

    const previewRegion = screen.getByRole('region', { name: 'Reference sound preview' });
    expect(
      within(previewRegion).getByText(getDomainSpec('frequency').intro.referenceSound)
    ).toBeVisible();

    const playPreview = within(previewRegion).getByRole('button', { name: 'Play Reference Sound' });
    await click(user, playPreview);

    expect(within(previewRegion).getByRole('button', { name: 'Playing Reference' })).toBeVisible();
    const context = audioContextManager.getAudioContext();
    const createBufferSource = Reflect.get(context!, 'createBufferSource') as ReturnType<
      typeof vi.fn
    >;
    const previewSource = createBufferSource.mock.results.at(-1)?.value as AudioBufferSourceNode;
    expect(previewSource.buffer).not.toBeNull();
    expect(Reflect.get(previewSource, 'start')).toHaveBeenCalledOnce();

    await click(user, screen.getByRole('button', { name: 'Skip to scored trials' }));
    expect(Reflect.get(previewSource, 'stop')).toHaveBeenCalledOnce();
  });

  it('shows non-spoiler reference context without in-trial reference playback and badges the reference after feedback', async () => {
    const user = userEvent.setup();
    await renderDiagnostic();

    await startScoredTrials(user);

    const spec = getDomainSpec('frequency');
    const exercise = spec.generateExercise(0.5, 0);
    const refLabel = getReferenceInterval(exercise);

    // Non-spoiler reference context is shown during the trial without leaking
    // which interval is the reference or claiming the reference can be replayed.
    const refContext = screen.getByLabelText('Reference sound context');
    expect(refContext).toBeVisible();
    expect(within(refContext).getByText(`Reference: ${spec.intro.referenceSound}`)).toBeVisible();
    expect(refContext).not.toHaveTextContent(/Reference Interval [AB]/);
    expect(refContext).not.toHaveTextContent(/Replay the reference/i);
    expect(screen.queryByText(/Flat response \(no EQ\)/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Play Reference' })).not.toBeInTheDocument();
    expect(
      screen.getByText(
        'Keyboard: Space or Enter plays the selected interval. Use A/B to choose and arrow keys to move between choices.'
      )
    ).toBeVisible();

    const context = audioContextManager.getAudioContext();
    const createBufferSource = Reflect.get(context!, 'createBufferSource') as ReturnType<
      typeof vi.fn
    >;

    // Play the changed interval, then verify R does not start trial-reference playback.
    await click(
      user,
      screen.getByRole('button', { name: `Play Interval ${exercise.correctAnswer}` })
    );
    const changedSource = createBufferSource.mock.results.at(-1)?.value as AudioBufferSourceNode;
    await act(async () => {
      changedSource.onended?.(new Event('ended'));
      await Promise.resolve();
    });
    const callCountBeforeR = createBufferSource.mock.calls.length;

    await keyboard(user, 'r');
    expect(createBufferSource.mock.calls.length).toBe(callCountBeforeR);
    expect(screen.queryByRole('button', { name: 'Playing Reference' })).not.toBeInTheDocument();

    // Before answering, neither interval card reveals the Reference badge.
    const refCard = screen.getByRole('group', { name: `Interval ${refLabel}` });
    const changedCard = screen.getByRole('group', { name: `Interval ${exercise.correctAnswer}` });
    expect(within(refCard).queryByText('Reference')).not.toBeInTheDocument();
    expect(within(changedCard).queryByText('Reference')).not.toBeInTheDocument();

    // After answering, the unchanged interval card displays the Reference badge.
    await click(user, screen.getByRole('radio', { name: `Interval ${refLabel}` }));
    expect(within(refCard).getByText('Reference')).toBeVisible();
    expect(within(changedCard).queryByText('Reference')).not.toBeInTheDocument();
  });

  it('renders fixed-A timbre-discrimination UI with no Play Reference button and R mapped to A', async () => {
    vi.spyOn(DiagnosticBattery.prototype, 'nextDomain').mockReturnValue('timbre-discrimination');
    const user = userEvent.setup();
    await renderDiagnostic();

    await startScoredTrials(user);

    expect(
      screen.getByRole('radiogroup', { name: 'Was the timbre the same or different?' })
    ).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Play Reference' })).not.toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'A — Same timbre' })).toBeVisible();
    expect(screen.getByRole('radio', { name: 'B — Different timbre' })).toBeVisible();

    const cardA = screen.getByRole('group', { name: 'Interval A' });
    const cardB = screen.getByRole('group', { name: 'Interval B' });
    expect(within(cardA).getByText('Reference')).toBeVisible();
    expect(within(cardB).queryByText('Reference')).not.toBeInTheDocument();
    expect(
      screen.getByText(
        'Keyboard: R plays Interval A (reference), Space or Enter plays the selected interval. Use A/B to choose and arrow keys to move between choices.'
      )
    ).toBeVisible();

    await keyboard(user, 'r');
    expect(screen.getByRole('button', { name: 'Playing Interval A' })).toBeVisible();
  });

  it('renders 4AFC source-identification UI, plays source with R, and records multiple-choice trials', async () => {
    vi.spyOn(DiagnosticBattery.prototype, 'nextDomain').mockReturnValue('source-identification');
    const user = userEvent.setup();
    await renderDiagnostic();

    await click(user, await screen.findByRole('button', { name: 'Start Assessment' }));
    expect(screen.getByRole('region', { name: 'Example source preview' })).toBeVisible();
    expect(screen.getByText(/everyday sound families/i)).toBeVisible();
    expect(screen.queryByText(/mic(?:rophone)? placement/i)).not.toBeInTheDocument();
    await click(user, screen.getByRole('button', { name: 'Skip to scored trials' }));

    expect(screen.getByRole('radiogroup', { name: 'Which source was played?' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Play Source' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Play Reference' })).not.toBeInTheDocument();
    const radios = screen.getAllByRole('radio');
    expect(radios).toHaveLength(4);
    const everydayLabels = new Set(EVERYDAY_SOURCES.map((source) => source.label));
    for (const radio of radios) {
      const labelText = radio.closest('label')?.textContent?.replace(/^[1-4]\s*—\s*/, '') ?? '';
      expect(everydayLabels.has(labelText)).toBe(true);
    }

    await keyboard(user, 'r');
    expect(screen.getByRole('button', { name: 'Playing Source' })).toBeVisible();

    await keyboard(user, '2');
    expect(screen.getByRole('status')).toHaveTextContent(/Correct!|Incorrect/);
    expect(trials).toHaveLength(1);
    expect(trials[0].moduleId).toBe('source-identification');
    expect(trials[0].response).toEqual({ type: 'multiple-choice', index: 1 });
  });

  it('renders legacy stored thresholds.timbre results without throwing', async () => {
    storedUser = {
      ...createUser(),
      diagnosticResult: {
        userId: 'user-1',
        completedAt: 1700000000000,
        calibrationProfileId: calibrationProfile.id,
        thresholds: {
          timbre: {
            value: 0.65,
            standardError: 0.1,
            trials: 12,
            confidence: 0.7,
            method: 'fsrs',
          },
        },
        recommendedModules: [],
        estimatedSessionTime: 10,
      },
    };
    await renderDiagnostic();

    expect(await screen.findByRole('heading', { name: 'Diagnostic Complete' })).toBeVisible();
    expect(screen.getByText('Timbre & Source Identification (legacy)')).toBeVisible();
    expect(screen.getByText(/retake diagnostic to update/i)).toBeVisible();
  });
});
