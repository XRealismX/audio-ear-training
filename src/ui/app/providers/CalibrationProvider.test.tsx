import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_AUTOEQ_INDEX } from '@/calibration/autoeq-database';
import { CalibrationProvider, useCalibration } from './CalibrationProvider';

function wrapper({ children }: { children: ReactNode }) {
  return <CalibrationProvider>{children}</CalibrationProvider>;
}

describe('CalibrationProvider onboarding persistence', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('restores the in-progress wizard after a refresh', () => {
    const firstVisit = renderHook(() => useCalibration(), { wrapper });

    act(() => {
      firstVisit.result.current.updateOnboarding({
        step: 'autoeq-match',
        deviceId: 'sony-headphones',
        deviceLabel: 'Sony MDR-7506',
        splMeasurement: '81.5',
      });
    });

    firstVisit.unmount();

    const refreshedVisit = renderHook(() => useCalibration(), { wrapper });
    expect(refreshedVisit.result.current.onboarding).toMatchObject({
      step: 'autoeq-match',
      deviceId: 'sony-headphones',
      deviceLabel: 'Sony MDR-7506',
      splMeasurement: '81.5',
    });
    expect(refreshedVisit.result.current.calibrationStep).toBe('autoeq-match');
  });

  it('creates an active calibrated profile and restores it after a refresh', async () => {
    const firstVisit = renderHook(() => useCalibration(), { wrapper });
    let profileId = '';

    await act(async () => {
      const profile = await firstVisit.result.current.createProfile(
        'Studio headphones',
        'sony-headphones'
      );
      profileId = profile.id;
      firstVisit.result.current.applyAutoEQ(profile.id, DEFAULT_AUTOEQ_INDEX[0]);
      firstVisit.result.current.updateSPLOffset(profile.id, 2.5);
    });

    await waitFor(() => {
      expect(firstVisit.result.current.activeProfile).toMatchObject({
        id: profileId,
        deviceId: 'sony-headphones',
        headphoneModel: 'Sennheiser HD 600',
        splOffsetDb: 2.5,
        confidence: 'spl',
      });
    });
    expect(firstVisit.result.current.activeProfile?.compensationCurve).toHaveLength(4);
    firstVisit.unmount();

    const refreshedVisit = renderHook(() => useCalibration(), { wrapper });
    expect(refreshedVisit.result.current.activeProfile).toMatchObject({
      id: profileId,
      name: 'Studio headphones',
      deviceId: 'sony-headphones',
      headphoneModel: 'Sennheiser HD 600',
      splOffsetDb: 2.5,
    });
  });
});
