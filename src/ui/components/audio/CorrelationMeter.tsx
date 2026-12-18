import { clsx } from 'clsx';

export interface CorrelationMeterProps {
  correlation: number | null;
  noAudioMessage?: string;
  className?: string;
}

/** Stereo phase correlation in the range -1 (out of phase) to +1 (in phase). */
export function CorrelationMeter({
  correlation,
  noAudioMessage = 'Play an interval to analyze its stereo field.',
  className,
}: CorrelationMeterProps) {
  const value = correlation !== null && Number.isFinite(correlation) ? correlation : null;
  const markerPosition = ((value ?? 0) + 1) * 50;

  return (
    <div className={clsx('bg-slate-900/50 border border-slate-800 rounded-xl p-4', className)}>
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-sm font-medium text-slate-300">Correlation meter</h2>
        <span className="font-mono text-violet-300" aria-label="Stereo correlation">
          {value !== null ? value.toFixed(2) : '—'}
        </span>
      </div>
      <div
        role="meter"
        aria-label="Phase correlation"
        aria-valuemin={-1}
        aria-valuemax={1}
        aria-valuenow={value ?? undefined}
        aria-valuetext={value !== null ? value.toFixed(2) : 'No audio analyzed'}
        className="relative h-3 rounded-full bg-gradient-to-r from-red-900 via-slate-700 to-emerald-900"
      >
        <span className="absolute inset-y-0 left-1/2 w-px bg-slate-500" />
        {value !== null && (
          <span
            data-testid="correlation-indicator"
            className="absolute top-1/2 h-5 w-1 -translate-x-1/2 -translate-y-1/2 rounded bg-white shadow"
            style={{ left: `${markerPosition}%` }}
          />
        )}
      </div>
      <div className="flex justify-between text-xs text-slate-500 mt-2">
        <span>−1 out of phase</span>
        <span>0</span>
        <span>+1 in phase</span>
      </div>
      {value === null && <p className="text-xs text-slate-500 mt-4">{noAudioMessage}</p>}
    </div>
  );
}
