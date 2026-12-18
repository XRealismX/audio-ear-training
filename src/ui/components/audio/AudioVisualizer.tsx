import { useEffect, useRef, useState } from 'react';
import { clsx } from 'clsx';
import { audioContextManager } from '@/audio/graph/audio-context';

export interface AudioVisualizerProps {
  /** Supply an analyser explicitly, or omit it to use the shared audio engine. */
  analyser?: AnalyserNode | null;
  /** Playback label/generation used to refresh reduced-motion snapshots. */
  playbackKey?: string | null;
  className?: string;
}

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia(REDUCED_MOTION_QUERY).matches
  );
}

function useReducedMotion(): boolean {
  const [reducedMotion, setReducedMotion] = useState(prefersReducedMotion);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;

    const mediaQuery = window.matchMedia(REDUCED_MOTION_QUERY);
    const updatePreference = () => setReducedMotion(mediaQuery.matches);
    updatePreference();

    if (typeof mediaQuery.addEventListener === 'function') {
      mediaQuery.addEventListener('change', updatePreference);
      return () => mediaQuery.removeEventListener('change', updatePreference);
    }

    mediaQuery.addListener(updatePreference);
    return () => mediaQuery.removeListener(updatePreference);
  }, []);

  return reducedMotion;
}

/** Real-time frequency spectrum and time-domain waveform from one analyser. */
export function AudioVisualizer({
  analyser: suppliedAnalyser,
  playbackKey = null,
  className,
}: AudioVisualizerProps = {}) {
  const spectrumCanvasRef = useRef<HTMLCanvasElement>(null);
  const waveformCanvasRef = useRef<HTMLCanvasElement>(null);
  const reducedMotion = useReducedMotion();
  const analyser =
    suppliedAnalyser === undefined ? audioContextManager.getAnalyserNode() : suppliedAnalyser;

  useEffect(() => {
    const spectrumCanvas = spectrumCanvasRef.current;
    const waveformCanvas = waveformCanvasRef.current;
    if (!analyser || !spectrumCanvas || !waveformCanvas) return;

    const spectrumContext = spectrumCanvas.getContext('2d');
    const waveformContext = waveformCanvas.getContext('2d');
    if (!spectrumContext && !waveformContext) return;

    const frequencyData = new Uint8Array(analyser.frequencyBinCount);
    const waveformData = new Uint8Array(analyser.fftSize);
    let animationFrame: number | null = null;

    const draw = () => {
      analyser.getByteFrequencyData(frequencyData);
      analyser.getByteTimeDomainData(waveformData);

      if (spectrumContext) {
        const { width, height } = spectrumCanvas;
        spectrumContext.clearRect(0, 0, width, height);
        const barWidth = width / Math.max(1, frequencyData.length);

        for (let index = 0; index < frequencyData.length; index++) {
          const barHeight = (frequencyData[index] / 255) * height;
          spectrumContext.fillStyle = `hsl(${200 + (index / frequencyData.length) * 60}, 70%, 50%)`;
          spectrumContext.fillRect(
            index * barWidth,
            height - barHeight,
            Math.max(1, barWidth - 1),
            Math.max(1, barHeight)
          );
        }
      }

      if (waveformContext) {
        const { width, height } = waveformCanvas;
        waveformContext.clearRect(0, 0, width, height);
        waveformContext.strokeStyle = '#a78bfa';
        waveformContext.lineWidth = 1.5;
        waveformContext.beginPath();

        const xStep = width / Math.max(1, waveformData.length - 1);
        for (let index = 0; index < waveformData.length; index++) {
          const x = index * xStep;
          const y = (waveformData[index] / 255) * height;
          if (index === 0) waveformContext.moveTo(x, y);
          else waveformContext.lineTo(x, y);
        }
        waveformContext.stroke();
      }

      // Reduced-motion users get a static snapshot instead of a perpetual RAF loop.
      if (!reducedMotion) animationFrame = requestAnimationFrame(draw);
    };

    draw();
    // Reduced-motion mode still needs a fresh analyser frame after playback
    // starts or changes intervals; it just must not animate continuously.
    if (reducedMotion && playbackKey) {
      animationFrame = requestAnimationFrame(draw);
    }
    return () => {
      if (animationFrame !== null) cancelAnimationFrame(animationFrame);
    };
  }, [analyser, playbackKey, reducedMotion]);

  return (
    <section
      aria-label="Real-time audio analysis"
      className={clsx('grid grid-cols-1 md:grid-cols-2 gap-4', className)}
    >
      <div>
        <h3 className="text-xs font-medium text-slate-400 mb-2">Spectrum</h3>
        <canvas
          ref={spectrumCanvasRef}
          className="w-full h-24 bg-slate-900 rounded-lg border border-slate-800"
          width={800}
          height={96}
          role="img"
          aria-label="Real-time frequency spectrum"
        >
          Real-time frequency spectrum
        </canvas>
      </div>
      <div>
        <h3 className="text-xs font-medium text-slate-400 mb-2">Waveform</h3>
        <canvas
          ref={waveformCanvasRef}
          className="w-full h-24 bg-slate-900 rounded-lg border border-slate-800"
          width={800}
          height={96}
          role="img"
          aria-label="Real-time waveform"
        >
          Real-time waveform
        </canvas>
      </div>
      {!analyser && (
        <p role="status" className="md:col-span-2 text-xs text-slate-500">
          No audio is available. Start playback to see the real-time spectrum and waveform.
        </p>
      )}
      {analyser && reducedMotion && (
        <p role="status" className="md:col-span-2 text-xs text-slate-500">
          Reduced motion is enabled. Showing a static spectrum and waveform snapshot.
        </p>
      )}
    </section>
  );
}
