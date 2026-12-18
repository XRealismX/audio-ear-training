import { useMemo } from 'react';
import { analyzeLoudness } from '@/audio/dsp/typescript/loudness';
import { LevelMeter, normalizedPosition } from './LevelMeter';

export function LevelMeters({
  buffer,
  gainDb = 0,
}: {
  buffer: AudioBuffer | null;
  gainDb?: number;
}) {
  const measurement = useMemo(() => {
    if (!buffer) return null;
    // Integrated LUFS needs gated 400 ms blocks; the real-time analyser's
    // short FFT frame cannot provide the same measurement.

    const channels = Array.from({ length: buffer.numberOfChannels }, (_, channel) =>
      buffer.getChannelData(channel)
    );
    const analyzed = analyzeLoudness(channels, buffer.sampleRate);
    return {
      integratedLUFS: analyzed.integratedLUFS + gainDb,
      truePeak: analyzed.truePeak + gainDb,
      crestFactor: analyzed.crestFactor,
    };
  }, [buffer, gainDb]);
  const loudness = measurement?.integratedLUFS ?? Number.NEGATIVE_INFINITY;
  const truePeak = measurement?.truePeak ?? Number.NEGATIVE_INFINITY;
  const crestFactor = measurement?.crestFactor ?? 0;
  const kPosition = normalizedPosition(loudness, -40, 0);

  return (
    <div className="space-y-4" aria-label="Level and loudness analysis">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <LevelMeter
          label="Integrated loudness"
          ariaLabel="LUFS meter"
          value={loudness}
          minimum={-40}
          maximum={0}
          unit="LUFS"
          testId="lufs-value"
        />
        <LevelMeter
          label="True peak"
          ariaLabel="True peak meter"
          value={truePeak}
          minimum={-12}
          maximum={0}
          unit="dBTP"
          testId="true-peak-value"
        />
      </div>
      <div className="bg-slate-950/40 border border-slate-800 rounded-lg p-4">
        <div className="flex justify-between text-xs text-slate-500 mb-2">
          <span>K-system scale</span>
          <span className="font-mono text-slate-300">Crest {crestFactor.toFixed(1)} dB</span>
        </div>
        <div
          role="img"
          aria-label="K-system scale"
          className="relative h-3 rounded-full bg-gradient-to-r from-sky-800 via-emerald-600 to-red-600"
        >
          <div
            data-testid="level-indicator"
            className="absolute top-1/2 h-5 w-1 -translate-x-1/2 -translate-y-1/2 bg-white shadow"
            style={{ left: `${kPosition}%` }}
          />
        </div>
        <div className="flex justify-between mt-2 text-[10px] font-mono text-slate-500">
          <span>-40</span>
          <span>K-24</span>
          <span>K-18</span>
          <span>K-12</span>
          <span>-6</span>
          <span>0</span>
        </div>
      </div>
    </div>
  );
}
