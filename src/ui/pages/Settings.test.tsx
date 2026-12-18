import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CalibrationProfile, UserProfile } from '@/audio/types';
import { clearAllData as clearStoredData, repositories } from '@/storage/db';
import { AudioProvider, useAudioContext } from '../app/providers/AudioProvider';
import { CalibrationProvider, useCalibration } from '../app/providers/CalibrationProvider';
import { UserProvider, useUser } from '../app/providers/UserProvider';
import { Settings } from './Settings';

const calibrationProfile: CalibrationProfile = {
  id: 'profile-1',
  name: 'Studio Headphones',
  deviceId: 'headphones',
  headphoneModel: 'Sennheiser HD 600',
  compensationCurve: [],
  splOffsetDb: 0,
  measuredAt: 1,
  confidence: 'auto',
};

function createUser(): UserProfile {
  return {
    id: 'user-1',
    createdAt: 1,
    calibrationProfiles: [calibrationProfile],
    activeProfileId: calibrationProfile.id,
    goals: [],
    preferences: {
      theme: 'system',
      defaultSampleRate: 48000,
      sessionLengthMinutes: 20,
      audioLatencyHint: 'interactive',
      showPerceptualDescriptions: true,
      reducedMotion: false,
      highContrast: false,
    },
  };
}

function InitializedSettings() {
  const { user, isLoading, initializeUser } = useUser();
  const { isReady } = useAudioContext();
  const { isLoadingProfiles } = useCalibration();

  React.useEffect(() => {
    void initializeUser();
  }, [initializeUser]);

  if (isLoading || !user || !isReady || isLoadingProfiles) return null;
  return <Settings />;
}

function renderSettings() {
  return render(
    <AudioProvider>
      <CalibrationProvider>
        <UserProvider>
          <InitializedSettings />
        </UserProvider>
      </CalibrationProvider>
    </AudioProvider>
  );
}

describe('Settings', () => {
  let storedUser: UserProfile;

  beforeEach(async () => {
    localStorage.clear();
    await clearStoredData();
    localStorage.setItem('calibration-profiles', JSON.stringify([calibrationProfile]));
    localStorage.setItem('active-calibration-profile', calibrationProfile.id);
    storedUser = createUser();
    vi.spyOn(repositories.user, 'get').mockImplementation(() => Promise.resolve(storedUser));
    vi.spyOn(repositories.user, 'put').mockImplementation((user) => {
      storedUser = user;
      return Promise.resolve();
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    Reflect.deleteProperty(URL, 'createObjectURL');
    Reflect.deleteProperty(URL, 'revokeObjectURL');
    Reflect.deleteProperty(navigator, 'clipboard');
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.removeAttribute('data-reduced-motion');
    document.documentElement.removeAttribute('data-high-contrast');
  });

  it('supports arrow, Home, and End keys across labelled settings tabs', async () => {
    const user = userEvent.setup();
    renderSettings();

    const audioTab = await screen.findByRole('tab', { name: 'Audio' });
    await user.click(audioTab);
    expect(screen.getByRole('tabpanel', { name: 'Audio' })).toBeVisible();

    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'Calibration' })).toHaveFocus();
    expect(screen.getByRole('tab', { name: 'Calibration' })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    expect(screen.getByRole('tabpanel', { name: 'Calibration' })).toBeVisible();

    await user.keyboard('{End}');
    expect(screen.getByRole('tab', { name: 'Preferences' })).toHaveFocus();
    expect(screen.getByRole('tabpanel', { name: 'Preferences' })).toBeVisible();

    await user.keyboard('{Home}');
    expect(screen.getByRole('tab', { name: 'Audio' })).toHaveFocus();
    expect(screen.getByRole('tabpanel', { name: 'Audio' })).toBeVisible();
  });

  it('applies preferences immediately and restores them after a reload', async () => {
    const user = userEvent.setup();
    const firstRender = renderSettings();

    await user.click(await screen.findByRole('tab', { name: 'Preferences' }));
    await user.selectOptions(screen.getByLabelText('Theme'), 'light');
    await user.selectOptions(screen.getByLabelText('Default Session Length'), '30');
    await user.click(screen.getByLabelText('Reduced motion'));

    expect(document.documentElement).toHaveAttribute('data-theme', 'light');
    expect(document.documentElement).toHaveAttribute('data-reduced-motion', 'true');

    firstRender.unmount();
    renderSettings();

    await user.click(await screen.findByRole('tab', { name: 'Preferences' }));
    expect(screen.getByLabelText('Theme')).toHaveValue('light');
    expect(screen.getByLabelText('Default Session Length')).toHaveValue('30');
    expect(screen.getByLabelText('Reduced motion')).toBeChecked();
    expect(document.documentElement).toHaveAttribute('data-theme', 'light');
    expect(document.documentElement).toHaveAttribute('data-reduced-motion', 'true');
  });

  it('uses persisted audio preferences and exposes live output controls', async () => {
    storedUser.preferences.defaultSampleRate = 96000;
    storedUser.preferences.audioLatencyHint = 'playback';
    const user = userEvent.setup();
    renderSettings();

    const status = await screen.findByRole('status', { name: 'Audio Engine Status' });
    expect(within(status).getByText('96 kHz')).toBeVisible();
    expect(within(status).getByText('Playback')).toBeVisible();
    expect(within(status).getByText('AudioWorklet + WASM')).toBeVisible();

    const volume = screen.getByLabelText('Master Volume');
    fireEvent.change(volume, { target: { value: '0.35' } });
    expect(screen.getByText('35%')).toBeVisible();

    await user.click(screen.getByRole('radio', { name: /Headphones/ }));
    expect(screen.getByRole('radio', { name: /Headphones/ })).toBeChecked();
  });

  it('persists output device changes in the active calibration profile', async () => {
    localStorage.setItem(
      'calibration-profiles',
      JSON.stringify([{ ...calibrationProfile, deviceId: 'default' }])
    );
    const user = userEvent.setup();
    renderSettings();

    const outputRadio = await screen.findByRole('radio', { name: /Headphones/ });
    await user.click(outputRadio);
    await waitFor(() => {
      const profiles = JSON.parse(localStorage.getItem('calibration-profiles') ?? '[]') as {
        deviceId: string;
      }[];
      expect(profiles[0]?.deviceId).toBe('headphones');
    });
  });

  it('reports the native backend honestly when AudioWorklet loading fails', async () => {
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
      const rendered = renderSettings();
      const status = await screen.findByRole('status', { name: 'Audio Engine Status' });
      expect(within(status).getByText('Compatibility Audio Ready')).toBeVisible();
      expect(within(status).getByText('Web Audio (main-thread)')).toBeVisible();
      expect(
        screen.getByText(/Main-thread playback and native calibration filters are active/i)
      ).toBeVisible();
      rendered.unmount();
    } finally {
      global.AudioContext = OriginalAudioContext;
    }
  });

  it('creates, activates, displays, and deletes persisted calibration profiles', async () => {
    const user = userEvent.setup();
    renderSettings();

    await user.click(await screen.findByRole('tab', { name: 'Calibration' }));
    expect(await screen.findByText('Studio Headphones')).toBeVisible();
    expect(screen.getByText('AutoEQ: Sennheiser HD 600 (95%)')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Add Profile' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add Calibration Profile' });
    await user.type(within(dialog).getByLabelText('Profile Name'), 'Mobile Studio');
    await user.click(within(dialog).getByRole('button', { name: 'Create Profile' }));

    expect(await screen.findByText('Mobile Studio')).toBeVisible();
    const activeRadio = screen.getByRole('radio', { name: 'Use Mobile Studio profile' });
    expect(activeRadio).toBeChecked();
    expect(await repositories.calibrationProfiles.getAll()).toEqual(
      expect.arrayContaining([expect.objectContaining({ name: 'Mobile Studio' })])
    );

    await user.click(screen.getByRole('button', { name: 'Delete Mobile Studio' }));
    await waitFor(() => expect(screen.queryByText('Mobile Studio')).not.toBeInTheDocument());
    expect(await repositories.calibrationProfiles.getAll()).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ name: 'Mobile Studio' })])
    );
  });

  it('closes a profile dialog with Escape and restores focus to its trigger', async () => {
    const user = userEvent.setup();
    renderSettings();

    await user.click(await screen.findByRole('tab', { name: 'Calibration' }));
    const trigger = screen.getByRole('button', { name: 'Add Profile' });
    await user.click(trigger);
    expect(await screen.findByRole('dialog', { name: 'Add Calibration Profile' })).toBeVisible();
    expect(screen.getByLabelText('Profile Name')).toHaveFocus();

    await user.keyboard('{Escape}');
    expect(
      screen.queryByRole('dialog', { name: 'Add Calibration Profile' })
    ).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it('plays the reference noise and persists a validated SPL offset', async () => {
    const user = userEvent.setup();
    renderSettings();

    await user.click(await screen.findByRole('tab', { name: 'Calibration' }));
    await user.click(screen.getByRole('button', { name: 'Play -20 dBFS Pink Noise' }));
    expect(screen.getByRole('button', { name: 'Stop Pink Noise' })).toBeVisible();

    await user.type(screen.getByLabelText('Measured dB SPL'), '83');
    await user.click(screen.getByRole('button', { name: 'Apply Offset' }));

    expect(await screen.findByText('+4.0 dB')).toBeVisible();
    expect(screen.getByText('spl')).toBeVisible();
    expect(await repositories.calibrationProfiles.get(calibrationProfile.id)).toMatchObject({
      splOffsetDb: 4,
      confidence: 'spl',
    });
  });

  it('saves an eight-band manual EQ editor into the active profile', async () => {
    const user = userEvent.setup();
    renderSettings();

    await user.click(await screen.findByRole('tab', { name: 'Calibration' }));
    await user.click(screen.getByRole('button', { name: 'Open EQ Editor' }));
    const dialog = await screen.findByRole('dialog', { name: 'Manual EQ Editor' });
    expect(within(dialog).getAllByText(/^Band \d$/)).toHaveLength(8);

    await user.click(within(dialog).getByLabelText('Band 1 Enabled'));
    fireEvent.change(within(dialog).getByLabelText('Band 1 Frequency'), {
      target: { value: '2400' },
    });
    fireEvent.change(within(dialog).getByLabelText('Band 1 Gain'), {
      target: { value: '-4.5' },
    });
    fireEvent.change(within(dialog).getByLabelText('Band 1 Q'), {
      target: { value: '2.2' },
    });
    await user.click(within(dialog).getByRole('button', { name: 'Save & Apply' }));

    expect(await screen.findByText('manual')).toBeVisible();
    expect(await repositories.calibrationProfiles.get(calibrationProfile.id)).toMatchObject({
      confidence: 'manual',
      compensationCurve: [{ type: 'peaking', frequency: 2400, gain: -4.5, Q: 2.2 }],
    });
  });

  it('previews and applies a REW measurement as a persisted calibration curve', async () => {
    const user = userEvent.setup();
    const measurement = [
      '20 80 0',
      '50 79 0',
      '100 82 0',
      '200 78 0',
      '500 79 0',
      '1000 88 0',
      '2000 78 0',
      '4000 79 0',
      '6000 80 0',
      '10000 80 0',
      '20000 80 0',
    ].join('\n');
    renderSettings();

    await user.click(await screen.findByRole('tab', { name: 'Calibration' }));
    await user.click(screen.getByRole('button', { name: 'Import REW' }));
    const dialog = await screen.findByRole('dialog', { name: 'Import REW Measurement' });
    await user.upload(
      within(dialog).getByLabelText('REW Measurement File'),
      new File([measurement], 'studio.frd', { type: 'text/plain' })
    );

    expect(await within(dialog).findByText(/11 measurement points/)).toBeVisible();
    await user.selectOptions(
      within(dialog).getByLabelText('Apply to Profile'),
      calibrationProfile.id
    );
    await user.click(within(dialog).getByRole('button', { name: 'Apply Compensation Curve' }));

    expect(await screen.findByText('rew')).toBeVisible();
    const saved = await repositories.calibrationProfiles.get(calibrationProfile.id);
    expect(saved).toMatchObject({ confidence: 'rew' });
    expect(saved?.compensationCurve).toEqual(
      expect.arrayContaining([expect.objectContaining({ frequency: 1000, gain: -8 })])
    );
  });

  it('imports pasted or uploaded JSON with merge feedback and refreshed profiles', async () => {
    const user = userEvent.setup();
    const importedProfile = {
      ...calibrationProfile,
      name: 'Imported Studio',
      measuredAt: calibrationProfile.measuredAt + 100,
      confidence: 'rew' as const,
    };
    const backup = JSON.stringify({
      version: 1,
      exportedAt: 200,
      user: null,
      modules: [],
      trials: [],
      sessions: [],
      exerciseSeeds: [],
      calibrationProfiles: [importedProfile],
    });
    renderSettings();

    await user.click(await screen.findByRole('tab', { name: 'Data' }));
    await user.click(screen.getByRole('button', { name: 'Import Data' }));
    const dialog = await screen.findByRole('dialog', { name: 'Import Data' });
    const jsonInput = within(dialog).getByLabelText('JSON Backup');
    await user.type(jsonInput, 'not json');
    await user.click(within(dialog).getByRole('button', { name: 'Import Backup' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Invalid JSON format');
    expect(await screen.findByText('Import failed: Invalid JSON format')).toBeVisible();

    await user.clear(jsonInput);
    await user.upload(
      within(dialog).getByLabelText('JSON Backup File'),
      new File([backup], 'backup.json', { type: 'application/json' })
    );
    expect(jsonInput).toHaveValue(backup);
    await user.click(within(dialog).getByRole('button', { name: 'Import Backup' }));

    expect(await screen.findByText('Data imported successfully.')).toBeVisible();
    await user.click(screen.getByRole('tab', { name: 'Calibration' }));
    expect(await screen.findByText('Imported Studio')).toBeVisible();
    expect(await repositories.calibrationProfiles.get(calibrationProfile.id)).toMatchObject({
      name: 'Imported Studio',
      confidence: 'rew',
    });
  });

  it('requires confirmation before clearing every persisted data store', async () => {
    const user = userEvent.setup();
    localStorage.setItem('onboarding-draft', JSON.stringify({ step: 'spl' }));
    renderSettings();

    await user.click(await screen.findByRole('tab', { name: 'Data' }));
    await user.click(screen.getByRole('button', { name: 'Clear All Data' }));
    let dialog = await screen.findByRole('dialog', { name: 'Clear All Data' });
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    expect(await repositories.calibrationProfiles.get(calibrationProfile.id)).toEqual(
      calibrationProfile
    );
    expect(localStorage.getItem('calibration-profiles')).not.toBeNull();

    await user.click(screen.getByRole('button', { name: 'Clear All Data' }));
    dialog = await screen.findByRole('dialog', { name: 'Clear All Data' });
    await user.click(within(dialog).getByRole('button', { name: 'Clear All Data' }));

    await waitFor(async () => {
      expect(await repositories.calibrationProfiles.get(calibrationProfile.id)).toBeUndefined();
    });
    expect(localStorage.getItem('calibration-profiles')).toBeNull();
    expect(localStorage.getItem('active-calibration-profile')).toBeNull();
    expect(localStorage.getItem('onboarding-draft')).toBeNull();
  });

  it('exports, downloads, and copies calibration profiles with the complete JSON backup', async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    const createObjectURL = vi.fn(() => 'blob:settings-backup');
    const revokeObjectURL = vi.fn();
    const anchorClick = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    Object.defineProperty(URL, 'createObjectURL', { value: createObjectURL, configurable: true });
    Object.defineProperty(URL, 'revokeObjectURL', { value: revokeObjectURL, configurable: true });
    renderSettings();

    await user.click(await screen.findByRole('tab', { name: 'Data' }));
    await user.click(screen.getByRole('button', { name: 'Export Data (JSON)' }));

    const dialog = await screen.findByRole('dialog', { name: 'Export Data' });
    const exported = screen.getByLabelText<HTMLTextAreaElement>('Exported JSON');
    const bundle = JSON.parse(exported.value) as { calibrationProfiles: CalibrationProfile[] };
    expect(bundle.calibrationProfiles).toEqual([calibrationProfile]);
    expect(dialog).toBeVisible();

    await user.click(within(dialog).getByRole('button', { name: 'Download JSON' }));
    expect(anchorClick).toHaveBeenCalledTimes(1);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:settings-backup');

    await user.click(within(dialog).getByRole('button', { name: 'Copy to Clipboard' }));
    expect(writeText).toHaveBeenCalledWith(exported.value);
    expect(await screen.findByText('Copied to clipboard.')).toBeVisible();
  });
});
