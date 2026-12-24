/** Shared 16-stem timbre source catalog and within-category similarity ladders. */

import type { TimbreCategory } from '@/audio/types';

export const TIMBRE_CATEGORIES = [
  'mic-placement',
  'amp-sim',
  'synth-patch',
  'instrument',
] as const satisfies readonly TimbreCategory[];

export interface TimbreSource {
  itemId: string;
  stemId: string;
  label: string;
  category: TimbreCategory;
}

const SOURCE_GROUPS: Record<TimbreCategory, readonly Omit<TimbreSource, 'itemId' | 'category'>[]> =
  {
    'mic-placement': [
      { stemId: 'close-mic', label: 'Close / direct' },
      { stemId: 'off-axis', label: 'Off-axis' },
      { stemId: 'far-room', label: 'Room microphone' },
      { stemId: 'ambient-rear', label: 'Ambient / rear' },
    ],
    'amp-sim': [
      { stemId: 'clean-warm', label: 'Clean tube' },
      { stemId: 'edge-crunch', label: 'Edge-of-breakup crunch' },
      { stemId: 'bright-lead', label: 'High-gain lead' },
      { stemId: 'fuzz-square', label: 'Fuzz' },
    ],
    'synth-patch': [
      { stemId: 'warm-pad', label: 'Warm pad' },
      { stemId: 'soft-pluck', label: 'Pluck' },
      { stemId: 'bright-supersaw', label: 'Supersaw' },
      { stemId: 'bass-square', label: 'Synth bass' },
    ],
    instrument: [
      { stemId: 'instrument-piano', label: 'Piano' },
      { stemId: 'instrument-guitar', label: 'Electric guitar' },
      { stemId: 'instrument-bass', label: 'Bass' },
      { stemId: 'instrument-drums', label: 'Drums' },
    ],
  };

export const TIMBRE_SOURCES: readonly TimbreSource[] = TIMBRE_CATEGORIES.flatMap((category) =>
  SOURCE_GROUPS[category].map((source) => ({
    ...source,
    category,
    itemId: `${category}:${source.stemId}`,
  }))
);

export const TIMBRE_CATEGORY_LABELS: Record<TimbreCategory, string> = {
  'mic-placement': 'microphone placement',
  'amp-sim': 'amplifier model',
  'synth-patch': 'synth patch',
  instrument: 'instrument',
};

/**
 * Per-category within-category similarity ladders ordered from rung 1
 * (most subtle / hardest) to rung 6 (most blatant / easiest).
 */
export const TIMBRE_SIMILARITY_LADDERS: Record<
  TimbreCategory,
  readonly (readonly [string, string])[]
> = {
  'mic-placement': [
    ['close-mic', 'off-axis'],
    ['off-axis', 'far-room'],
    ['far-room', 'ambient-rear'],
    ['close-mic', 'far-room'],
    ['off-axis', 'ambient-rear'],
    ['close-mic', 'ambient-rear'],
  ],
  'amp-sim': [
    ['edge-crunch', 'bright-lead'],
    ['bright-lead', 'fuzz-square'],
    ['edge-crunch', 'fuzz-square'],
    ['clean-warm', 'edge-crunch'],
    ['clean-warm', 'bright-lead'],
    ['clean-warm', 'fuzz-square'],
  ],
  'synth-patch': [
    ['warm-pad', 'soft-pluck'],
    ['warm-pad', 'bright-supersaw'],
    ['soft-pluck', 'bright-supersaw'],
    ['bright-supersaw', 'bass-square'],
    ['warm-pad', 'bass-square'],
    ['soft-pluck', 'bass-square'],
  ],
  instrument: [
    ['instrument-piano', 'instrument-guitar'],
    ['instrument-guitar', 'instrument-bass'],
    ['instrument-piano', 'instrument-bass'],
    ['instrument-guitar', 'instrument-drums'],
    ['instrument-piano', 'instrument-drums'],
    ['instrument-bass', 'instrument-drums'],
  ],
};

export function findTimbreSourceByStem(
  category: TimbreCategory,
  stemId: string
): TimbreSource | undefined {
  return TIMBRE_SOURCES.find((source) => source.category === category && source.stemId === stemId);
}
