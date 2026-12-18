import { act, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { CalibrationProfile } from '@/audio/types';
import { AudioProvider, useAudioContext } from './AudioProvider';
import { CalibrationProvider, useCalibration } from './CalibrationProvider';
import { CalibrationAudioSync } from './CalibrationAudioSync';

let audioState: ReturnType<typeof useAudioContext> | null = null;
let calibrationState: ReturnType<typeof useCalibration> | null = null;

function StateCapture() {
  audioState = useAudioContext();
  calibrationState = useCalibration();
  return <span data-testid="selected-output">{audioState.selectedDeviceId ?? 'none'}</span>;
}

function profile(id: string, deviceId: string): CalibrationProfile {
  return {
    id,
    name: id,
    deviceId,
    compensationCurve: [],
    splOffsetDb: 0,
    measuredAt: 1,
    confidence: 'manual',
  };
}

describe('CalibrationAudioSync', () => {
  beforeEach(() => {
    localStorage.clear();
    audioState = null;
    calibrationState = null;
    localStorage.setItem(
      'calibration-profiles',
      JSON.stringify([
        profile('profile-default', 'default'),
        profile('profile-headphones', 'headphones'),
      ])
    );
    localStorage.setItem('active-calibration-profile', 'profile-default');
    localStorage.setItem(
      'onboarding-draft',
      JSON.stringify({ step: 'complete', deviceId: 'default' })
    );
  });

  it('restores the active profile device and follows later profile activation', async () => {
    await act(async () => {
      render(
        <AudioProvider>
          <CalibrationProvider>
            <CalibrationAudioSync />
            <StateCapture />
          </CalibrationProvider>
        </AudioProvider>
      );
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(screen.getByTestId('selected-output')).toHaveTextContent('default');
    });
    if (!calibrationState) throw new Error('Calibration provider did not initialize');

    await act(async () => {
      calibrationState!.setActiveProfile('profile-headphones');
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(screen.getByTestId('selected-output')).toHaveTextContent('headphones');
    });
  });
});
