import type React from 'react';
import { createContext, useContext, useEffect, useState, useCallback } from 'react';
import { audioContextManager } from '@/audio/graph/audio-context';
import type { AudioContextLatencyCategory } from '@/audio/types';
import { repositories } from '@/storage/db';
import { preloadPrerecordedStems } from '@/audio/render/stem-library';

interface AudioContextState {
  audioContext: AudioContext | null;
  backend: 'worklet' | 'main-thread' | 'unavailable';
  isReady: boolean;
  isInitializing: boolean;
  error: Error | null;
  sampleRate: number;
  latencyHint: AudioContextLatencyCategory;
  masterVolume: number;
  availableOutputDevices: MediaDeviceInfo[];
  selectedDeviceId: string | null;
  initialize: (options?: {
    sampleRate?: number;
    latencyHint?: AudioContextLatencyCategory;
    deviceId?: string;
  }) => Promise<void>;
  setOutputDevice: (deviceId: string) => Promise<void>;
  setMasterVolume: (volume: number) => void;
  suspend: () => Promise<void>;
  resume: () => Promise<void>;
  refreshDevices: () => Promise<void>;
}

const AudioContextContext = createContext<AudioContextState | null>(null);

export function AudioProvider({
  children,
  autoInitialize = true,
}: {
  children: React.ReactNode;
  autoInitialize?: boolean;
}) {
  const [state, setState] = useState<AudioContextState>({
    audioContext: null,
    backend: 'unavailable',
    isReady: false,
    isInitializing: false,
    error: null,
    sampleRate: 48000,
    latencyHint: 'interactive',
    masterVolume: 0.2,
    availableOutputDevices: [],
    selectedDeviceId: null,
    initialize: async () => {},
    setOutputDevice: async () => {},
    setMasterVolume: () => {},
    suspend: async () => {},
    resume: async () => {},
    refreshDevices: async () => {},
  });

  const refreshDevices = useCallback(async () => {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const outputDevices = devices.filter((d) => d.kind === 'audiooutput');
      setState((prev) => ({ ...prev, availableOutputDevices: outputDevices }));

      // If devices have no labels, request permission to unlock them
      const hasUnlabeledDevices = outputDevices.some((d) => !d.label);
      if (hasUnlabeledDevices) {
        await requestDevicePermission();
        // Re-enumerate after permission grant
        const updatedDevices = await navigator.mediaDevices.enumerateDevices();
        const updatedOutputDevices = updatedDevices.filter((d) => d.kind === 'audiooutput');
        setState((prev) => ({ ...prev, availableOutputDevices: updatedOutputDevices }));
      }
    } catch (error) {
      console.warn('Failed to enumerate devices:', error);
    }
  }, []);

  const requestDevicePermission = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((track) => track.stop());
    } catch (error) {
      // Permission denied or not available - device labels will remain unavailable
      console.debug('Could not request device permission:', error);
    }
  }, []);

  const initialize = useCallback(
    async (
      options: {
        sampleRate?: number;
        latencyHint?: AudioContextLatencyCategory;
        deviceId?: string;
      } = {}
    ) => {
      setState((prev) => ({ ...prev, isInitializing: true, error: null }));
      try {
        let resolvedOptions = options;
        if (options.sampleRate === undefined || options.latencyHint === undefined) {
          const profile = await repositories.user.get();
          resolvedOptions = {
            ...options,
            sampleRate: options.sampleRate ?? profile?.preferences.defaultSampleRate ?? 48000,
            latencyHint:
              options.latencyHint ?? profile?.preferences.audioLatencyHint ?? 'interactive',
          };
        }
        await audioContextManager.initialize(resolvedOptions);
        const ctx = audioContextManager.getAudioContext();
        if (ctx) await preloadPrerecordedStems(ctx);
        setState((prev) => ({
          ...prev,
          audioContext: ctx,
          backend: audioContextManager.isWorkletReady() ? 'worklet' : 'main-thread',
          isReady: true,
          isInitializing: false,
          sampleRate: audioContextManager.getSampleRate(),
          latencyHint: resolvedOptions.latencyHint ?? 'interactive',
          masterVolume: audioContextManager.getMasterVolume(),
          selectedDeviceId: audioContextManager.getSelectedDeviceId(),
        }));
        await refreshDevices();
      } catch (error) {
        setState((prev) => ({
          ...prev,
          backend: 'unavailable',
          isInitializing: false,
          error: error instanceof Error ? error : new Error(String(error)),
        }));
        throw error;
      }
    },
    [refreshDevices]
  );

  const setOutputDevice = useCallback(async (deviceId: string) => {
    try {
      await audioContextManager.setOutputDevice(deviceId);
      setState((prev) => ({ ...prev, selectedDeviceId: deviceId }));
    } catch (error) {
      console.error('Failed to set output device:', error);
      throw error;
    }
  }, []);

  const setMasterVolume = useCallback((volume: number) => {
    audioContextManager.setMasterVolume(volume);
    setState((prev) => ({ ...prev, masterVolume: volume }));
  }, []);

  const suspend = useCallback(async () => {
    await audioContextManager.suspend();
  }, []);

  const resume = useCallback(async () => {
    await audioContextManager.resume();
  }, []);

  // Tests and embedded consumers can opt into eager initialization. The routed
  // app disables it so a first-time Landing visit does not fetch audio assets.
  useEffect(() => {
    if (autoInitialize) initialize().catch(console.error);
    return () => {
      audioContextManager.close().catch(console.error);
    };
  }, [autoInitialize, initialize]);

  // Listen for device changes
  useEffect(() => {
    const handleChange = () => {
      void refreshDevices();
    };
    navigator.mediaDevices.addEventListener('devicechange', handleChange);
    return () => navigator.mediaDevices.removeEventListener('devicechange', handleChange);
  }, [refreshDevices]);

  const value: AudioContextState = {
    ...state,
    initialize,
    setOutputDevice,
    setMasterVolume,
    suspend,
    resume,
    refreshDevices,
  };

  return <AudioContextContext.Provider value={value}>{children}</AudioContextContext.Provider>;
}

export function useAudioContext(): AudioContextState {
  const context = useContext(AudioContextContext);
  if (!context) {
    throw new Error('useAudioContext must be used within AudioProvider');
  }
  return context;
}
