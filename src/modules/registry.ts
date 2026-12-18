/**
 * Module registry — maps route moduleId to the TrainingModule implementation.
 */

import type { TrainingModule } from '@/audio/types';
import { eqModule } from './eq';
import { dynamicsModule } from './dynamics';
import { spatialModule } from './spatial';
import { levelModule } from './level';
import { reverbModule } from './reverb';
import { delayModule } from './delay';
import { distortionModule } from './distortion';
import { pitchModule } from './pitch';
import { timbreModule } from './timbre';
import { mixBalanceModule } from './mix-balance';

const MODULES: Record<string, TrainingModule> = {
  eq: eqModule,
  dynamics: dynamicsModule,
  spatial: spatialModule,
  level: levelModule,
  reverb: reverbModule,
  delay: delayModule,
  distortion: distortionModule,
  pitch: pitchModule,
  timbre: timbreModule,
  'mix-balance': mixBalanceModule,
};

export function getModule(moduleId: string): TrainingModule | undefined {
  return MODULES[moduleId];
}

export function listModules(): TrainingModule[] {
  return Object.values(MODULES);
}
