import { useId } from 'react';
import { clsx } from 'clsx';

export interface ParameterKnobProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  onChange: (value: number) => void;
  disabled?: boolean;
  log?: boolean;
  id?: string;
  className?: string;
}

/** An accessible range input with a rotary-knob position indicator. */
export function ParameterKnob({
  label,
  value,
  min,
  max,
  step,
  unit,
  onChange,
  disabled = false,
  log = false,
  id,
  className,
}: ParameterKnobProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  // A logarithmic scale is only defined for positive bounds. Fall back to the
  // linear scale rather than putting NaN values on the accessible input.
  const logarithmic = log && min > 0 && max > 0;
  const inputMin = logarithmic ? Math.log(min) : min;
  const inputMax = logarithmic ? Math.log(max) : max;
  const boundedValue = Math.min(max, Math.max(min, value));
  const inputValue = logarithmic ? Math.log(Math.max(min, boundedValue)) : value;
  const inputRange = inputMax - inputMin;
  const normalizedValue =
    inputRange > 0 ? Math.min(1, Math.max(0, (inputValue - inputMin) / inputRange)) : 0;
  const rotation = -135 + normalizedValue * 270;
  const displayValue = log ? Math.round(value) : value;
  const valueText = `${displayValue}${unit}`;

  return (
    <div className={clsx('text-center', className)}>
      <label htmlFor={inputId} className="block text-xs text-slate-500 mb-2">
        {label}
      </label>
      <div
        aria-hidden="true"
        className="relative mx-auto h-16 w-16 rounded-full border-4 border-slate-700 bg-gradient-to-br from-slate-600 to-slate-900 shadow-inner"
      >
        <div className="absolute inset-0" style={{ transform: `rotate(${rotation}deg)` }}>
          <span className="absolute left-1/2 top-1 h-4 w-0.5 -translate-x-1/2 rounded-full bg-sky-400" />
        </div>
        <span className="absolute inset-3 rounded-full border border-slate-700 bg-slate-800/70" />
      </div>
      <input
        id={inputId}
        type="range"
        aria-label={label}
        aria-valuetext={valueText}
        min={inputMin}
        max={inputMax}
        step={logarithmic ? 0.01 : step}
        value={inputValue}
        disabled={disabled}
        onChange={(event) => {
          const nextValue = Number.parseFloat(event.currentTarget.value);
          onChange(logarithmic ? Math.exp(nextValue) : nextValue);
        }}
        className="mt-3 w-full h-2 bg-slate-700 rounded-lg appearance-none accent-sky-500 disabled:opacity-50"
      />
      <output
        htmlFor={inputId}
        className="block text-sm font-mono text-slate-300 mt-1"
        aria-live="off"
      >
        {valueText}
      </output>
    </div>
  );
}
