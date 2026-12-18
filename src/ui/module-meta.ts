import {
  Activity,
  AudioWaveform,
  Gauge,
  Headphones,
  Layers,
  Mic2,
  Music2,
  Radio,
  SlidersHorizontal,
  Waves,
  type LucideIcon,
} from 'lucide-react';

export type ModuleId =
  | 'eq'
  | 'dynamics'
  | 'spatial'
  | 'level'
  | 'reverb'
  | 'delay'
  | 'distortion'
  | 'pitch'
  | 'timbre'
  | 'mix-balance';
export type ModuleColor = 'sky' | 'emerald' | 'violet' | 'amber' | 'rose' | 'cyan';

export interface ModulePresentation {
  id: ModuleId;
  name: string;
  shortName: string;
  domain: string;
  description: string;
  icon: LucideIcon;
  color: ModuleColor;
  badgeClass: string;
  barClass: string;
}

export const MODULE_META: Record<ModuleId, ModulePresentation> = {
  eq: {
    id: 'eq',
    name: 'EQ Trainer',
    shortName: 'EQ Trainer',
    domain: 'Frequency',
    description: 'Identify and match parametric EQ frequency, gain, and Q.',
    icon: SlidersHorizontal,
    color: 'sky',
    badgeClass: 'bg-sky-900/30 text-sky-400',
    barClass: 'bg-sky-500',
  },
  dynamics: {
    id: 'dynamics',
    name: 'Dynamics Trainer',
    shortName: 'Dynamics',
    domain: 'Dynamics',
    description: 'Hear compression, limiting, expansion, and gate settings.',
    icon: Activity,
    color: 'emerald',
    badgeClass: 'bg-emerald-900/30 text-emerald-400',
    barClass: 'bg-emerald-500',
  },
  spatial: {
    id: 'spatial',
    name: 'Spatial Imaging',
    shortName: 'Spatial',
    domain: 'Spatial',
    description: 'Place panning, width, phase, and delay in the stereo field.',
    icon: Headphones,
    color: 'violet',
    badgeClass: 'bg-violet-900/30 text-violet-400',
    barClass: 'bg-violet-500',
  },
  level: {
    id: 'level',
    name: 'Level & Loudness',
    shortName: 'Level/Loudness',
    domain: 'Level',
    description: 'Match LUFS, gain-stage accurately, and detect true peaks.',
    icon: Gauge,
    color: 'amber',
    badgeClass: 'bg-amber-900/30 text-amber-400',
    barClass: 'bg-amber-500',
  },
  reverb: {
    id: 'reverb',
    name: 'Reverb & Space Trainer',
    shortName: 'Reverb & Space',
    domain: 'Temporal',
    description: 'Hear decay, pre-delay, room size, damping, and early reflections.',
    icon: Waves,
    color: 'cyan',
    badgeClass: 'bg-cyan-900/30 text-cyan-400',
    barClass: 'bg-cyan-500',
  },
  delay: {
    id: 'delay',
    name: 'Delay & Modulation Trainer',
    shortName: 'Delay & Modulation',
    domain: 'Temporal',
    description: 'Match delay time, feedback, modulation, and stereo spread.',
    icon: Radio,
    color: 'violet',
    badgeClass: 'bg-violet-900/30 text-violet-400',
    barClass: 'bg-violet-500',
  },
  distortion: {
    id: 'distortion',
    name: 'Distortion & Saturation Trainer',
    shortName: 'Distortion',
    domain: 'Spectral',
    description: 'Discriminate tube, tape, fuzz, and bitcrush harmonics.',
    icon: AudioWaveform,
    color: 'rose',
    badgeClass: 'bg-rose-900/30 text-rose-400',
    barClass: 'bg-rose-500',
  },
  pitch: {
    id: 'pitch',
    name: 'Pitch & Tuning Trainer',
    shortName: 'Pitch & Tuning',
    domain: 'Pitch',
    description: 'Match cents deviation with sine, piano, and voice sources.',
    icon: Music2,
    color: 'emerald',
    badgeClass: 'bg-emerald-900/30 text-emerald-400',
    barClass: 'bg-emerald-500',
  },
  timbre: {
    id: 'timbre',
    name: 'Timbre & Source ID Trainer',
    shortName: 'Timbre & Source ID',
    domain: 'Timbre',
    description: 'Identify mic placement, amp models, synths, and instruments.',
    icon: Mic2,
    color: 'sky',
    badgeClass: 'bg-sky-900/30 text-sky-400',
    barClass: 'bg-sky-500',
  },
  'mix-balance': {
    id: 'mix-balance',
    name: 'Mix Balance Trainer',
    shortName: 'Mix Balance',
    domain: 'Custom',
    description: 'Balance 4-8 tracks and resolve level and frequency conflicts.',
    icon: Layers,
    color: 'amber',
    badgeClass: 'bg-amber-900/30 text-amber-400',
    barClass: 'bg-amber-500',
  },
};

export const TRAINING_MODULES = Object.values(MODULE_META);
/** @deprecated Use TRAINING_MODULES; retained for callers from the four-module release. */
export const MVP_MODULES = TRAINING_MODULES;

export function getModulePresentation(moduleId: string): ModulePresentation | undefined {
  return Object.prototype.hasOwnProperty.call(MODULE_META, moduleId)
    ? MODULE_META[moduleId as ModuleId]
    : undefined;
}

export const MODULE_COLOR_CLASSES: Record<
  ModuleColor,
  { icon: string; text: string; bar: string; badge: string }
> = {
  sky: {
    icon: 'bg-sky-500/10 text-sky-300 ring-sky-400/20',
    text: 'text-sky-300',
    bar: 'bg-sky-400',
    badge: 'bg-sky-500/10 text-sky-300',
  },
  emerald: {
    icon: 'bg-emerald-500/10 text-emerald-300 ring-emerald-400/20',
    text: 'text-emerald-300',
    bar: 'bg-emerald-400',
    badge: 'bg-emerald-500/10 text-emerald-300',
  },
  violet: {
    icon: 'bg-violet-500/10 text-violet-300 ring-violet-400/20',
    text: 'text-violet-300',
    bar: 'bg-violet-400',
    badge: 'bg-violet-500/10 text-violet-300',
  },
  amber: {
    icon: 'bg-amber-500/10 text-amber-300 ring-amber-400/20',
    text: 'text-amber-300',
    bar: 'bg-amber-400',
    badge: 'bg-amber-500/10 text-amber-300',
  },
  rose: {
    icon: 'bg-rose-500/10 text-rose-300 ring-rose-400/20',
    text: 'text-rose-300',
    bar: 'bg-rose-400',
    badge: 'bg-rose-500/10 text-rose-300',
  },
  cyan: {
    icon: 'bg-cyan-500/10 text-cyan-300 ring-cyan-400/20',
    text: 'text-cyan-300',
    bar: 'bg-cyan-400',
    badge: 'bg-cyan-500/10 text-cyan-300',
  },
};
