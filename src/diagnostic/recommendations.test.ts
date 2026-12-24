import { describe, it, expect } from 'vitest';
import {
  recommendModules,
  describeThreshold,
  DOMAIN_TO_MODULE,
  TARGET_SKILL_LEVEL,
  MAX_RECOMMENDATIONS,
} from './recommendations';
import type { ThresholdEstimate } from '@/audio/types';

function est(value: number, se = 0.05, confidence = 0.8): ThresholdEstimate {
  return { value, standardError: se, trials: 25, confidence, method: 'quest' };
}

describe('recommendModules', () => {
  it('ranks the weakest domain first (priority 1)', () => {
    const thresholds = {
      frequency: est(0.3), // weakest -> eq
      dynamics: est(0.5),
      spatial: est(0.6),
      level: est(0.8),
    };
    const recs = recommendModules(thresholds);
    expect(recs[0].moduleId).toBe('eq');
    expect(recs[0].priority).toBe(1);
    expect(recs.map((r) => r.priority)).toEqual([1, 2, 3, 4]);
    // priorities ascend with weakness
    const scores = recs.map((recommendation) => {
      const domain = (Object.keys(thresholds) as Array<keyof typeof thresholds>).find(
        (key) => DOMAIN_TO_MODULE[key] === recommendation.moduleId
      );
      return domain ? thresholds[domain].value : Number.POSITIVE_INFINITY;
    });
    for (let i = 1; i < scores.length; i++) {
      expect(scores[i]).toBeGreaterThanOrEqual(scores[i - 1]);
    }
  });

  it('estimates sessions to improve from the gap to target', () => {
    const thresholds = { frequency: est(0.3) };
    const recs = recommendModules(thresholds);
    // (0.75 - 0.3) / 0.08 = 5.625 -> 6 sessions
    expect(recs[0].estimatedSessionsToImprove).toBe(6);
    expect(recs[0].reason).toContain('dB');
    expect(recs[0].reason).toContain('Frequency');
  });

  it('marks modules already at/above target as maintenance', () => {
    const thresholds = { level: est(0.9) };
    const recs = recommendModules(thresholds);
    expect(recs[0].estimatedSessionsToImprove).toBe(1);
    expect(recs[0].reason).toContain('maintenance');
  });

  it('aggregates multiple domains per module (weakest link wins)', () => {
    const thresholds = {
      frequency: est(0.7),
      spectral: est(0.4), // both map to eq -> eq score = 0.4
      pitch: est(0.6),
    };
    const recs = recommendModules(thresholds);
    expect(recs[0].moduleId).toBe('eq');
    expect(recs[0].reason).toContain('Spectral');
  });

  it('caps recommendations at the MVP module count', () => {
    const thresholds = {
      frequency: est(0.2),
      spectral: est(0.3),
      pitch: est(0.4),
      dynamics: est(0.5),
      temporal: est(0.55),
      spatial: est(0.6),
      level: est(0.65),
    };
    const recs = recommendModules(thresholds);
    expect(recs.length).toBeLessThanOrEqual(MAX_RECOMMENDATIONS);
  });

  it('recommends advanced modules, aggregates split timbre domains, and ignores legacy timbre keys', () => {
    const recs = recommendModules(
      {
        temporal: est(0.35),
        'timbre-discrimination': est(0.55),
        'source-identification': est(0.25),
        mix: est(0.4),
      },
      { maxRecommendations: 6 }
    );
    expect(recs.map((recommendation) => recommendation.moduleId)).toEqual([
      'timbre',
      'delay',
      'reverb',
      'mix-balance',
    ]);
    // Weakest link across timbre-discrimination (0.55) and source-identification (0.25) wins.
    expect(recs.find((recommendation) => recommendation.moduleId === 'timbre')?.reason).toContain(
      'Source Identification'
    );

    const legacyRecs = recommendModules({ timbre: est(0.3), mix: est(0.4) });
    expect(legacyRecs.map((recommendation) => recommendation.moduleId)).toEqual(['mix-balance']);
    expect(describeThreshold('timbre', est(0.3))).toBe('timbre: 0.30');
  });

  it('uses target level default', () => {
    expect(TARGET_SKILL_LEVEL).toBe(0.75);
  });
});

describe('describeThreshold', () => {
  it('formats a threshold in physical units with CI', () => {
    const s = describeThreshold('pitch', est(0.5, 0.05));
    expect(s).toContain('cents');
    expect(s).toContain('Pitch');
    expect(s).toContain('25 trials');
  });
});
