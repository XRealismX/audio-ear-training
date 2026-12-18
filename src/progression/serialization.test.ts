import { describe, it, expect } from 'vitest';
import {
  createProgressionEngine,
  deserializeEngine,
  SimulatedObserver,
  type EngineType,
} from './index';
import { runTrials } from './test-utils';
import type { EngineState, ProgressionEngine } from '@/audio/types';

const ENGINE_CASES: Array<{
  type: EngineType;
  observer: () => SimulatedObserver;
  options?: Parameters<typeof createProgressionEngine>[2];
}> = [
  {
    type: 'quest',
    observer: () =>
      new SimulatedObserver({
        threshold: 0.4,
        slope: 12,
        guessRate: 0.5,
        lapseRate: 0.02,
        seed: 101,
      }),
    options: { quest: { guessRate: 0.5, lapseRate: 0.02 } },
  },
  {
    type: 'staircase',
    observer: () =>
      new SimulatedObserver({
        threshold: 0.5,
        slope: 12,
        guessRate: 0,
        lapseRate: 0.02,
        seed: 202,
      }),
  },
  {
    type: 'afc',
    observer: () =>
      new SimulatedObserver({
        threshold: 0.45,
        slope: 12,
        guessRate: 0.5,
        lapseRate: 0.02,
        seed: 303,
      }),
    options: { afc: { nAFC: 2 } },
  },
  {
    type: 'fsrs',
    observer: () =>
      new SimulatedObserver({
        threshold: 0.5,
        slope: 12,
        guessRate: 0.5,
        lapseRate: 0.02,
        seed: 404,
      }),
  },
];

describe('engine factory + serialization', () => {
  for (const { type, observer, options } of ENGINE_CASES) {
    it(`${type}: create -> run -> serialize -> JSON -> deserialize reproduces state`, () => {
      const engineA = createProgressionEngine(type, `module-${type}`, options);
      const historyA = runTrials(engineA, observer(), `module-${type}`, 30);
      const estA = engineA.estimateThreshold(historyA);

      const engineB = createProgressionEngine(type, `module-${type}`, options);
      const observerB = observer(); // same seed -> identical response stream
      const part1 = runTrials(engineB, observerB, `module-${type}`, 15);
      // simulate IndexedDB persistence: JSON round-trip
      const persisted = JSON.stringify(engineB.serialize());
      const restored = deserializeEngine(JSON.parse(persisted) as EngineState);
      const historyB = runTrials(restored, observerB, `module-${type}`, 15, 16, part1);

      expect(restored.moduleId).toBe(`module-${type}`);
      const estB = restored.estimateThreshold(historyB);
      expect(estB.value).toBeCloseTo(estA.value, 10);
      expect(estB.standardError).toBeCloseTo(estA.standardError, 10);
      expect(estB.method).toBe(estA.method);
      expect(JSON.parse(JSON.stringify(restored.serialize()))).toEqual(
        JSON.parse(JSON.stringify(engineA.serialize()))
      );
    });

    it(`${type}: serialize output is JSON-safe and tagged`, () => {
      const engine = createProgressionEngine(type, `module-${type}`, options);
      runTrials(engine, observer(), `module-${type}`, 10);
      const state = engine.serialize();
      expect((state as { engineType: string }).engineType).toBe(type);
      expect((state as { moduleId: string }).moduleId).toBe(`module-${type}`);
      // must survive JSON round-trip without loss
      expect(JSON.parse(JSON.stringify(state))).toEqual(state);
    });
  }

  it('deserializeEngine throws on unknown engine type', () => {
    expect(() => deserializeEngine({ engineType: 'nope', moduleId: 'x' })).toThrow(
      /Unknown engine type/
    );
  });

  it('all engines implement the ProgressionEngine interface', () => {
    for (const { type, options } of ENGINE_CASES) {
      const engine: ProgressionEngine = createProgressionEngine(type, 'm', options);
      expect(typeof engine.nextDifficulty).toBe('function');
      expect(typeof engine.estimateThreshold).toBe('function');
      expect(typeof engine.shouldAdvanceModule).toBe('function');
      expect(typeof engine.serialize).toBe('function');
      expect(typeof engine.deserialize).toBe('function');
    }
  });
});
