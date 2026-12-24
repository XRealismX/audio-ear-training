import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Dashboard } from './Dashboard';
import { UserProvider } from '../app/providers/UserProvider';
import { repositories } from '@/storage/db';
import type { ModuleProgress, TrainingSession, UserProfile } from '@/audio/types';

const NOW = new Date(2026, 11, 15, 12).getTime();

function progress(moduleId: string, totalTrials: number, correctTrials: number): ModuleProgress {
  return {
    moduleId,
    domain: moduleId === 'eq' ? 'frequency' : 'dynamics',
    currentDifficulty: { level: 0.5 },
    thresholdHistory: [],
    totalTrials,
    correctTrials,
    lastTrained: NOW,
    streakDays: 1,
    bestThreshold: null,
    engineState: {},
  };
}

function session(id: string, completedAt: number): TrainingSession {
  return {
    id,
    moduleId: 'eq',
    mode: 'ab',
    startedAt: completedAt - 60_000,
    completedAt,
    totalTrials: 10,
    correctTrials: 8,
  };
}

describe('Dashboard', () => {
  beforeEach(() => {
    vi.spyOn(Date, 'now').mockReturnValue(NOW);
    const user: UserProfile = {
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
      diagnosticResult: {
        userId: 'user-1',
        completedAt: NOW,
        calibrationProfileId: 'profile-1',
        thresholds: {},
        estimatedSessionTime: 15,
        recommendedModules: [
          {
            moduleId: 'eq',
            priority: 2,
            reason: 'Maintain frequency discrimination.',
            estimatedSessionsToImprove: 2,
          },
          {
            moduleId: 'spatial',
            priority: 1,
            reason: 'Your stereo imaging threshold has the most room to improve.',
            estimatedSessionsToImprove: 4,
          },
        ],
      },
    };
    vi.spyOn(repositories.user, 'get').mockResolvedValue(user);
    vi.spyOn(repositories.moduleProgress, 'getAll').mockResolvedValue([
      progress('eq', 10, 8),
      progress('dynamics', 20, 10),
    ]);
    vi.spyOn(repositories.sessions, 'getAll').mockResolvedValue([
      session('session-1', NOW - 24 * 60 * 60 * 1000),
      session('session-2', NOW),
      session('session-3', NOW),
    ]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows persisted stats and the highest-priority diagnostic recommendation', async () => {
    render(
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <UserProvider>
          <Dashboard />
        </UserProvider>
      </MemoryRouter>
    );

    expect(within(await screen.findByLabelText('Total Sessions')).getByText('3')).toBeVisible();
    expect(within(screen.getByLabelText('Current Streak')).getByText('2 days')).toBeVisible();
    expect(within(screen.getByLabelText('Modules Active')).getByText('2')).toBeVisible();
    expect(within(screen.getByLabelText('Avg. Accuracy')).getByText('60%')).toBeVisible();

    const recommendation = screen.getByRole('region', { name: 'Recommended module' });
    expect(within(recommendation).getByRole('heading', { name: 'Spatial Imaging' })).toBeVisible();
    expect(
      within(recommendation).getByText(
        'Your stereo imaging threshold has the most room to improve.'
      )
    ).toBeVisible();
    expect(
      within(recommendation).getByRole('link', { name: 'Start Spatial Imaging' })
    ).toHaveAttribute('href', '/module/spatial');
    expect(screen.queryByText('140')).not.toBeInTheDocument();
  });

  it('shows playable cards for all six advanced modules', async () => {
    render(
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <UserProvider>
          <Dashboard />
        </UserProvider>
      </MemoryRouter>
    );

    expect(await screen.findByText('10 available')).toBeVisible();
    const advancedModules = [
      ['reverb', 'Reverb & Space Trainer'],
      ['delay', 'Delay & Modulation Trainer'],
      ['distortion', 'Distortion & Saturation Trainer'],
      ['pitch', 'Pitch & Tuning Trainer'],
      ['timbre', 'Timbre & Source ID Trainer'],
      ['mix-balance', 'Mix Balance Trainer'],
    ] as const;
    for (const [id, name] of advancedModules) {
      expect(screen.getByRole('heading', { name })).toBeVisible();
      expect(screen.getByRole('link', { name: `Start ${name}` })).toHaveAttribute(
        'href',
        `/module/${id}`
      );
    }
    expect(screen.queryByRole('heading', { name: 'Coming soon' })).not.toBeInTheDocument();
  });

  it('keeps fixed spacing between module card stats and the Start/Continue CTA', async () => {
    render(
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <UserProvider>
          <Dashboard />
        </UserProvider>
      </MemoryRouter>
    );

    const modulesSection = await screen.findByRole('region', { name: 'Training modules' });
    const cards = within(modulesSection).getAllByRole('article');
    expect(cards.length).toBe(10);

    for (const card of cards) {
      const cta = within(card).getByRole('link', { name: /^(Start|Continue) / });
      const statsRow = within(card).getByText(/\d+ trials/).parentElement;
      expect(statsRow).not.toBeNull();

      expect(cta).toHaveClass('mt-5');
      expect(cta).not.toHaveClass('mt-auto');

      const footer = cta.parentElement;
      expect(footer).not.toBeNull();
      expect(footer).toHaveClass('mt-auto', 'pt-5');
      expect(footer).toContainElement(statsRow);
    }
  });
});
