import { useEffect, useState } from 'react';
import { Volume2 } from 'lucide-react';
import type { AudioBufferSpec, ExerciseInstance, UserResponse } from '@/audio/types';
import { renderAudioBuffer } from '@/audio/render/exercise-renderer';
import { reverbProcessingParams, type ReverbDifficultyParams } from '@/modules/reverb';
import { delayProcessingParams, type DelayDifficultyParams } from '@/modules/delay';
import {
  DISTORTION_TYPES,
  distortionProcessingParams,
  type DistortionDifficultyParams,
} from '@/modules/distortion';

export const ADVANCED_ADJUST_MODULES = new Set([
  'reverb',
  'delay',
  'distortion',
  'pitch',
  'mix-balance',
]);

interface Control {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  unit: string;
  initial: number;
  options?: readonly string[];
}

interface AdvancedAdjustMatchPanelProps {
  exercise: ExerciseInstance;
  audioContext: AudioContext | null;
  playBuffer: (label: 'A' | 'B', override?: AudioBuffer) => void;
  isPlaying: 'A' | 'B' | 'C' | null;
  feedback: { correct: boolean } | null;
  onResponse: (response: UserResponse) => void;
}

function controlsFor(exercise: ExerciseInstance): Control[] {
  switch (exercise.moduleId) {
    case 'reverb':
      return [
        {
          key: 'decayTime',
          label: 'Decay Time',
          min: 0.5,
          max: 5,
          step: 0.01,
          unit: ' s',
          initial: 2,
        },
        {
          key: 'preDelay',
          label: 'Pre-delay',
          min: 0,
          max: 120,
          step: 0.1,
          unit: ' ms',
          initial: 30,
        },
        { key: 'roomSize', label: 'Room Size', min: 0, max: 1, step: 0.01, unit: '', initial: 0.5 },
        { key: 'damping', label: 'Damping', min: 0, max: 1, step: 0.01, unit: '', initial: 0.5 },
        {
          key: 'earlyReflectionLevel',
          label: 'Early Reflections',
          min: 0,
          max: 1,
          step: 0.01,
          unit: '',
          initial: 0.5,
        },
      ];
    case 'delay':
      return [
        {
          key: 'delayTime',
          label: 'Delay Time',
          min: 20,
          max: 650,
          step: 0.1,
          unit: ' ms',
          initial: 250,
        },
        {
          key: 'feedback',
          label: 'Feedback',
          min: 0,
          max: 0.85,
          step: 0.01,
          unit: '',
          initial: 0.35,
        },
        {
          key: 'modulationRate',
          label: 'Modulation Rate',
          min: 0,
          max: 12,
          step: 0.01,
          unit: ' Hz',
          initial: 2,
        },
        {
          key: 'modulationDepth',
          label: 'Modulation Depth',
          min: 0,
          max: 50,
          step: 0.1,
          unit: ' ms',
          initial: 10,
        },
        {
          key: 'stereoSpread',
          label: 'Stereo Spread',
          min: 0,
          max: 80,
          step: 0.1,
          unit: ' ms',
          initial: 20,
        },
      ];
    case 'distortion':
      return [
        { key: 'drive', label: 'Drive', min: 0, max: 100, step: 0.1, unit: '', initial: 40 },
        {
          key: 'typeIndex',
          label: 'Distortion Type',
          min: 0,
          max: 3,
          step: 1,
          unit: '',
          initial: 0,
          options: DISTORTION_TYPES,
        },
        { key: 'tone', label: 'Tone', min: 0, max: 1, step: 0.01, unit: '', initial: 0.5 },
        { key: 'mix', label: 'Wet Mix', min: 0, max: 1, step: 0.01, unit: '', initial: 0.7 },
      ];
    case 'pitch':
      return [
        {
          key: 'centsDeviation',
          label: 'Cents Deviation',
          min: -60,
          max: 60,
          step: 0.1,
          unit: ' cents',
          initial: 0,
        },
      ];
    case 'mix-balance': {
      const labels = (exercise.metadata.trackLabels as string[] | undefined) ?? [];
      const levels = (exercise.metadata.baseLevels as number[] | undefined) ?? [];
      return labels.map((label, index) => ({
        key: `track${index}`,
        label: `${label} Level`,
        min: -48,
        max: 6,
        step: 0.1,
        unit: ' dB',
        initial: levels[index] ?? -18,
      }));
    }
    default:
      return [];
  }
}

function previewSpec(exercise: ExerciseInstance, values: Record<string, number>): AudioBufferSpec {
  const reference = exercise.reference;
  switch (exercise.moduleId) {
    case 'reverb':
      return {
        generator: reference.generator,
        processingChain: [
          {
            type: 'reverb',
            params: reverbProcessingParams(values as ReverbDifficultyParams, exercise.seed),
          },
        ],
      };
    case 'delay':
      return {
        generator: reference.generator,
        processingChain: [
          { type: 'delay', params: delayProcessingParams(values as DelayDifficultyParams) },
        ],
      };
    case 'distortion': {
      const params: DistortionDifficultyParams = {
        drive: values.drive,
        type: DISTORTION_TYPES[values.typeIndex] ?? 'tube',
        tone: values.tone,
        mix: values.mix,
      };
      return {
        generator: reference.generator,
        processingChain: [{ type: 'distortion', params: distortionProcessingParams(params) }],
      };
    }
    case 'pitch':
      if (reference.generator.type !== 'oscillator') return reference;
      return {
        generator: {
          ...reference.generator,
          params: { ...reference.generator.params, detune: values.centsDeviation },
        },
        processingChain: [],
      };
    case 'mix-balance': {
      // Preserve the target's fixed conflicting-band EQ while the user matches levels.
      const target = exercise.test;
      if (target.generator.type !== 'mix') return target;
      return {
        generator: {
          ...target.generator,
          levels: target.generator.tracks.map((_, index) => values[`track${index}`]),
        },
        processingChain: [],
      };
    }
    default:
      return reference;
  }
}

/** Shared native controls for advanced modules, including 4-8 track faders. */
export function AdvancedAdjustMatchPanel({
  exercise,
  audioContext,
  playBuffer,
  isPlaying,
  feedback,
  onResponse,
}: AdvancedAdjustMatchPanelProps) {
  const [controls, setControls] = useState<Control[]>(() => controlsFor(exercise));
  const [values, setValues] = useState<Record<string, number>>(() =>
    Object.fromEntries(controlsFor(exercise).map((control) => [control.key, control.initial]))
  );

  useEffect(() => {
    const nextControls = controlsFor(exercise);
    setControls(nextControls);
    setValues(Object.fromEntries(nextControls.map((control) => [control.key, control.initial])));
  }, [exercise]);

  const playUserMatch = () => {
    if (!audioContext) return;
    playBuffer('A', renderAudioBuffer(audioContext, previewSpec(exercise, values)).buffer);
  };

  return (
    <div className="space-y-6">
      <p className="text-slate-400 text-center text-sm">
        Play the target, adjust{' '}
        {exercise.moduleId === 'mix-balance' ? 'the track faders' : 'the processing controls'}, then
        audition and submit your match.
      </p>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {controls.map((control) => (
          <div key={control.key} className="rounded-lg border border-slate-800 bg-slate-950/40 p-4">
            <label
              htmlFor={`advanced-${control.key}`}
              className="mb-2 block text-sm text-slate-300"
            >
              {control.label}
            </label>
            {control.options ? (
              <select
                id={`advanced-${control.key}`}
                aria-label={control.label}
                value={values[control.key]}
                disabled={!!feedback}
                onChange={(event) =>
                  setValues((previous) => ({
                    ...previous,
                    [control.key]: Number(event.target.value),
                  }))
                }
                className="w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-2 text-slate-100"
              >
                {control.options.map((option, index) => (
                  <option key={option} value={index}>
                    {option[0].toUpperCase() + option.slice(1)}
                  </option>
                ))}
              </select>
            ) : (
              <div className="flex items-center gap-3">
                <input
                  id={`advanced-${control.key}`}
                  type="range"
                  aria-label={control.label}
                  min={control.min}
                  max={control.max}
                  step={control.step}
                  value={values[control.key]}
                  disabled={!!feedback}
                  onChange={(event) =>
                    setValues((previous) => ({
                      ...previous,
                      [control.key]: Number(event.target.value),
                    }))
                  }
                  className="h-2 flex-1 appearance-none rounded-lg bg-slate-700 accent-sky-500"
                />
                <output
                  htmlFor={`advanced-${control.key}`}
                  className="w-24 text-right font-mono text-sm text-slate-300"
                >
                  {Number(values[control.key]).toFixed(control.step < 1 ? 2 : 0)}
                  {control.unit}
                </output>
              </div>
            )}
          </div>
        ))}
      </div>
      <div className="flex flex-wrap justify-center gap-4">
        <button
          type="button"
          onClick={playUserMatch}
          disabled={isPlaying !== null || !audioContext}
          className="flex items-center gap-2 rounded-lg bg-slate-800 px-6 py-3 font-medium hover:bg-slate-700 disabled:opacity-50"
        >
          <Volume2 className="h-4 w-4" /> {isPlaying === 'A' ? 'Playing…' : 'Play Your Match'}
        </button>
        <button
          type="button"
          onClick={() => playBuffer('B')}
          disabled={isPlaying !== null}
          className="flex items-center gap-2 rounded-lg bg-slate-800 px-6 py-3 font-medium hover:bg-slate-700 disabled:opacity-50"
        >
          <Volume2 className="h-4 w-4" /> {isPlaying === 'B' ? 'Playing…' : 'Play Target'}
        </button>
        <button
          type="button"
          data-session-submit
          onClick={() => onResponse({ type: 'adjust-match', params: { ...values } })}
          disabled={!!feedback}
          className="rounded-lg bg-sky-500 px-6 py-3 font-semibold text-slate-950 hover:bg-sky-600 disabled:opacity-50"
        >
          Submit Match
        </button>
      </div>
    </div>
  );
}
