import { useEffect, useRef } from 'react';
import { useAudioContext } from './AudioProvider';
import { useCalibration } from './CalibrationProvider';

/** Restores calibration and keeps the output device aligned with the active profile. */
export function CalibrationAudioSync() {
  const { isReady, selectedDeviceId, setOutputDevice } = useAudioContext();
  const { activeProfile, applyProfileToAudioEngine } = useCalibration();
  const synchronizedDeviceRef = useRef<string | null>(null);
  const profileDeviceId = activeProfile?.deviceId;

  useEffect(() => {
    if (isReady && activeProfile) {
      applyProfileToAudioEngine(activeProfile);
    }
  }, [activeProfile, applyProfileToAudioEngine, isReady]);

  useEffect(() => {
    if (!isReady || !profileDeviceId || synchronizedDeviceRef.current === profileDeviceId) {
      return;
    }
    if (selectedDeviceId === profileDeviceId) {
      synchronizedDeviceRef.current = profileDeviceId;
      return;
    }

    let current = true;
    setOutputDevice(profileDeviceId)
      .then(() => {
        if (current) synchronizedDeviceRef.current = profileDeviceId;
      })
      .catch((error: unknown) => {
        console.error('Failed to restore the calibrated audio output:', error);
      });
    return () => {
      current = false;
    };
  }, [isReady, profileDeviceId, selectedDeviceId, setOutputDevice]);

  return null;
}
