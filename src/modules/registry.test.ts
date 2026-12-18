import { describe, expect, it } from 'vitest';
import { deserializeEngine } from '@/progression';
import { getModule, listModules } from './registry';

describe('advanced module registry', () => {
  it('registers all ten playable modules with unique ids and domains', () => {
    const modules = listModules();
    expect(modules.map((module) => module.id)).toEqual([
      'eq',
      'dynamics',
      'spatial',
      'level',
      'reverb',
      'delay',
      'distortion',
      'pitch',
      'timbre',
      'mix-balance',
    ]);
    expect(new Set(modules.map((module) => module.id)).size).toBe(10);
    for (const module of modules) {
      expect(getModule(module.id)).toBe(module);
      expect(module.getInteractionModes().length).toBeGreaterThan(0);
      const state = module.createProgressionEngine().serialize();
      expect(deserializeEngine(state).moduleId).toBe(module.id);
    }
  });
});
