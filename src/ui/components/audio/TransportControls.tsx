import type { Ref } from 'react';
import { Play, Square } from 'lucide-react';
import { clsx } from 'clsx';

export interface TransportControlsProps {
  isPlaying: boolean;
  onPlay: () => void;
  onStop: () => void;
  disabled?: boolean;
  playLabel?: string;
  stopLabel?: string;
  className?: string;
  playButtonRef?: Ref<HTMLButtonElement>;
}

/** Play and stop actions with explicit accessible names and disabled states. */
export function TransportControls({
  isPlaying,
  onPlay,
  onStop,
  disabled = false,
  playLabel = 'Play audio',
  stopLabel = 'Stop audio',
  className,
  playButtonRef,
}: TransportControlsProps) {
  return (
    <div role="group" aria-label="Audio transport" className={clsx('flex gap-3', className)}>
      <button
        ref={playButtonRef}
        type="button"
        onClick={onPlay}
        disabled={disabled || isPlaying}
        aria-label={playLabel}
        className="px-5 py-2.5 bg-sky-500 hover:bg-sky-600 text-slate-950 font-semibold rounded-lg transition-colors flex items-center justify-center gap-2 disabled:opacity-50 disabled:hover:bg-sky-500"
      >
        <Play aria-hidden="true" className="h-4 w-4" />
        {isPlaying ? 'Playing…' : 'Play'}
      </button>
      <button
        type="button"
        onClick={onStop}
        disabled={disabled || !isPlaying}
        aria-label={stopLabel}
        className="px-5 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-100 font-medium rounded-lg transition-colors flex items-center justify-center gap-2 disabled:opacity-50 disabled:hover:bg-slate-800"
      >
        <Square aria-hidden="true" className="h-4 w-4" />
        Stop
      </button>
    </div>
  );
}
