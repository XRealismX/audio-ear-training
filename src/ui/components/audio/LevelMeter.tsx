import { clsx } from 'clsx';

export interface LevelMeterProps {
  label: string;
  ariaLabel: string;
  value: number;
  minimum: number;
  maximum: number;
  unit: string;
  testId?: string;
  className?: string;
}

export function normalizedPosition(value: number, minimum: number, maximum: number): number {
  if (!Number.isFinite(value) || maximum <= minimum) return 0;
  return Math.min(100, Math.max(0, ((value - minimum) / (maximum - minimum)) * 100));
}

/** A labelled, accessible meter for level and loudness measurements. */
export function LevelMeter({
  label,
  ariaLabel,
  value,
  minimum,
  maximum,
  unit,
  testId,
  className,
}: LevelMeterProps) {
  const finite = Number.isFinite(value);
  const position = normalizedPosition(value, minimum, maximum);
  const display = `${finite ? value.toFixed(1) : '-∞'} ${unit}`;

  return (
    <div
      role="meter"
      aria-label={ariaLabel}
      aria-valuemin={minimum}
      aria-valuemax={maximum}
      aria-valuenow={finite ? value : minimum}
      aria-valuetext={display}
      className={clsx('bg-slate-950/40 border border-slate-800 rounded-lg p-4', className)}
    >
      <div className="flex items-center justify-between gap-4 text-sm">
        <span className="text-slate-400">{label}</span>
        <span data-testid={testId} className="font-mono text-amber-300">
          {display}
        </span>
      </div>
      <div className="h-2 mt-3 bg-slate-800 rounded-full overflow-hidden">
        <div
          className="h-full bg-gradient-to-r from-sky-500 via-amber-400 to-red-500 transition-[width] duration-150"
          style={{ width: `${position}%` }}
        />
      </div>
    </div>
  );
}
