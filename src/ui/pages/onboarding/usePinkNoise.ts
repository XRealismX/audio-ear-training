import { useCallback, useEffect, useRef, useState } from 'react';
import { generatePinkNoiseBuffer } from '@/calibration/spl-calibration';
import { startAudioBufferSource } from '@/audio/graph/audio-context';

function disposeSource(source: AudioBufferSourceNode) {
  try {
    source.stop();
  } catch {
    // The source may already have ended or never started.
  }
  source.disconnect();
}

export function usePinkNoise(audioContext: AudioContext | null) {
  const sourceRef = useRef<AudioBufferSourceNode | null>(null);
  const [isPlayingPinkNoise, setIsPlayingPinkNoise] = useState(false);
  const [pinkNoiseError, setPinkNoiseError] = useState<string | null>(null);

  const stopPinkNoise = useCallback(() => {
    const source = sourceRef.current;
    sourceRef.current = null;
    if (source) disposeSource(source);
    setIsPlayingPinkNoise(false);
  }, []);

  useEffect(() => {
    return () => {
      const source = sourceRef.current;
      sourceRef.current = null;
      if (source) disposeSource(source);
    };
  }, []);

  const playPinkNoise = useCallback(() => {
    setPinkNoiseError(null);
    if (!audioContext) {
      setPinkNoiseError('Audio is not ready yet. Wait for initialization and try again.');
      return;
    }

    stopPinkNoise();
    try {
      const source = audioContext.createBufferSource();
      source.buffer = generatePinkNoiseBuffer(audioContext, 10, -20);
      source.connect(audioContext.destination);
      source.onended = () => {
        if (sourceRef.current === source) {
          sourceRef.current = null;
          setIsPlayingPinkNoise(false);
        }
      };
      sourceRef.current = source;
      setIsPlayingPinkNoise(true);
      void startAudioBufferSource(audioContext, source).catch((error: unknown) => {
        sourceRef.current = null;
        setIsPlayingPinkNoise(false);
        disposeSource(source);
        setPinkNoiseError(
          error instanceof Error ? error.message : 'Could not play the pink noise.'
        );
      });
    } catch (error) {
      sourceRef.current = null;
      setIsPlayingPinkNoise(false);
      setPinkNoiseError(error instanceof Error ? error.message : 'Could not play the pink noise.');
    }
  }, [audioContext, stopPinkNoise]);

  return {
    isPlayingPinkNoise,
    pinkNoiseError,
    playPinkNoise,
    stopPinkNoise,
  };
}
