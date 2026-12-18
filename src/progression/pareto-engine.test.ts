import { describe, expect, it } from 'vitest';
import type { EngineState, Trial } from '@/audio/types';
import { ParetoFrontierEngine } from './pareto-engine';

function trial(engine: ParetoFrontierEngine, history: Trial[], correct: boolean): Trial {
  const difficulty = engine.nextDifficulty(history);
  return {
    id: history.length + 1,
    timestamp: history.length + 1,
    moduleId: 'mix-balance',
    seed: history.length + 1,
    difficulty,
    response: { type: 'forced-choice', interval: 1 },
    correct,
    reactionTime: 500,
    difficultyLevel: Number(difficulty.level),
  };
}

describe('ParetoFrontierEngine', () => {
  it('selects non-dominated balance/masking challenges and covers both objectives', () => {
    const engine = new ParetoFrontierEngine();
    const history: Trial[] = [];
    const initial = engine.nextDifficulty(history);
    expect(initial.balanceLevel).toEqual(expect.any(Number));
    expect(initial.maskingLevel).toEqual(expect.any(Number));
    expect(initial.frontierSize).toBeGreaterThan(0);

    const focuses = new Set<string>();
    for (let index = 0; index < 24; index++) {
      const difficulty = engine.nextDifficulty(history);
      focuses.add(String(difficulty.focus));
      history.push(trial(engine, history, index % 4 !== 0));
    }
    expect(focuses).toEqual(new Set(['balance', 'masking']));
    expect(engine.estimateThreshold(history)).toMatchObject({ method: 'custom', trials: 24 });
    expect(engine.serialize()).toMatchObject({
      engineType: 'custom',
      moduleId: 'mix-balance',
      strategy: 'pareto-frontier',
      processedTrials: 24,
    });
  });

  it('records outcomes only against the exercised objective', () => {
    const engine = new ParetoFrontierEngine();
    const history: Trial[] = [
      {
        id: 1,
        timestamp: 1,
        moduleId: 'mix-balance',
        seed: 1,
        difficulty: { level: 0.5, balanceLevel: 0.2, maskingLevel: 0.8, focus: 'masking' },
        response: { type: 'forced-choice', interval: 1 },
        correct: false,
        reactionTime: 500,
        difficultyLevel: 0.5,
      },
    ];
    engine.estimateThreshold(history);
    expect(engine.serialize()).toMatchObject({
      observations: {
        balance: [],
        masking: [{ level: 0.8, correct: false }],
      },
      focusCounts: { balance: 0, masking: 1 },
    });
  });

  it('restores JSON state and continues the same adaptive trajectory', () => {
    const engine = new ParetoFrontierEngine();
    const history: Trial[] = [];
    for (let index = 0; index < 8; index++) history.push(trial(engine, history, index % 3 !== 0));
    const restored = new ParetoFrontierEngine().deserialize(
      JSON.parse(JSON.stringify(engine.serialize())) as EngineState
    );
    expect(restored.nextDifficulty(history)).toEqual(engine.nextDifficulty(history));
    expect(restored.estimateThreshold(history)).toEqual(engine.estimateThreshold(history));
    expect(restored.serialize()).toEqual(engine.serialize());
  });
});
