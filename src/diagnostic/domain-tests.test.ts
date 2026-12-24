import { describe, it, expect } from 'vitest';
import {
  DOMAIN_TESTS,
  DOMAIN_SPEC,
  getDomainSpec,
  getReferenceInterval,
  type DiagnosticExercise,
} from './domain-tests';

describe('domain test specifications', () => {
  it('defines the original seven domains plus Timbre and Mix Balance', () => {
    const domains = DOMAIN_TESTS.map((s) => s.domain).sort();
    expect(domains).toEqual(
      [
        'dynamics',
        'frequency',
        'level',
        'mix',
        'pitch',
        'spatial',
        'spectral',
        'temporal',
        'timbre',
      ].sort()
    );
  });

  it('assigns the ticket-specified engine to each domain', () => {
    expect(getDomainSpec('frequency').engineType).toBe('quest');
    expect(getDomainSpec('dynamics').engineType).toBe('staircase');
    expect(getDomainSpec('spatial').engineType).toBe('afc');
    expect(getDomainSpec('temporal').engineType).toBe('quest');
    expect(getDomainSpec('spectral').engineType).toBe('staircase');
    expect(getDomainSpec('level').engineType).toBe('staircase');
    expect(getDomainSpec('pitch').engineType).toBe('staircase');
    expect(getDomainSpec('timbre').engineType).toBe('fsrs');
    expect(getDomainSpec('mix').engineType).toBe('custom');
  });

  it('uses 3AFC for spatial and 2AFC-style A/B elsewhere', () => {
    expect(getDomainSpec('spatial').interactionMode).toBe('afc3');
    expect(getDomainSpec('spatial').guessRate).toBeCloseTo(1 / 3, 10);
    for (const spec of DOMAIN_TESTS.filter((s) => s.domain !== 'spatial')) {
      expect(spec.interactionMode).toBe('ab');
    }
    expect(getDomainSpec('frequency').guessRate).toBe(0.5);
    expect(getDomainSpec('pitch').guessRate).toBe(0);
  });

  it('generates deterministic exercises for a given (level, seed)', () => {
    for (const spec of DOMAIN_TESTS) {
      const a = spec.generateExercise(0.5, 42);
      const b = spec.generateExercise(0.5, 42);
      expect(a).toEqual(b);
      expect(a.domain).toBe(spec.domain);
      expect(a.level).toBe(0.5);
      expect(a.seed).toBe(42);
    }
  });

  it('generates different exercises for different seeds', () => {
    const spec = getDomainSpec('frequency');
    const stimuli = new Set(
      Array.from({ length: 20 }, (_, i) =>
        JSON.stringify(spec.generateExercise(0.5, 1000 + i * 37).stimulus)
      )
    );
    expect(stimuli.size).toBeGreaterThan(1);
  });

  it('produces a valid correctAnswer for the interaction mode', () => {
    for (const spec of DOMAIN_TESTS) {
      const ex = spec.generateExercise(0.5, 7);
      if (spec.interactionMode === 'ab') {
        expect(['A', 'B']).toContain(ex.correctAnswer);
      } else {
        expect(['1', '2', '3']).toContain(ex.correctAnswer);
      }
    }
  });

  it('maps higher level to a smaller physical JND (harder = subtler)', () => {
    for (const spec of DOMAIN_TESTS) {
      const easy = spec.levelToPhysical(0.1);
      const hard = spec.levelToPhysical(0.9);
      expect(hard.value).toBeLessThan(easy.value);
      expect(easy.unit).toBeTruthy();
      expect(easy.label).toBeTruthy();
    }
  });

  it('frequency domain sweeps center frequency across the audible range', () => {
    const spec = getDomainSpec('frequency');
    const freqs: number[] = [];
    for (let seed = 1; seed <= 30; seed++) {
      const f = spec.generateExercise(0.5, seed).stimulus.centerFreq as number;
      expect(f).toBeGreaterThanOrEqual(200);
      expect(f).toBeLessThanOrEqual(10000);
      freqs.push(f);
    }
    // Log-uniform sweep: consecutive seeds should land on distinct bands far
    // more often than the old three-value pool allowed.
    expect(new Set(freqs).size).toBeGreaterThan(20);
  });

  it('spectral domain sweeps shelf turnover frequency within each band range', () => {
    const spec = getDomainSpec('spectral');
    const lowFreqs = new Set<number>();
    const highFreqs = new Set<number>();
    for (let seed = 1; seed <= 30; seed++) {
      const stimulus = spec.generateExercise(0.5, seed).stimulus;
      const freq = stimulus.freq as number;
      if (stimulus.type === 'highshelf') {
        expect(freq).toBeGreaterThanOrEqual(3000);
        expect(freq).toBeLessThanOrEqual(10000);
        highFreqs.add(freq);
      } else {
        expect(freq).toBeGreaterThanOrEqual(80);
        expect(freq).toBeLessThanOrEqual(400);
        lowFreqs.add(freq);
      }
    }
    expect(lowFreqs.size + highFreqs.size).toBeGreaterThan(20);
  });

  it('mix domain targets any track in the generated mix', () => {
    const spec = getDomainSpec('mix');
    for (let seed = 1; seed <= 30; seed++) {
      const stimulus = spec.generateExercise(0.5, seed).stimulus;
      expect(Number(stimulus.targetTrack)).toBeGreaterThanOrEqual(0);
      expect(Number(stimulus.targetTrack)).toBeLessThan(Number(stimulus.trackCount));
    }
  });

  it('checkResponse validates ab responses', () => {
    const spec = getDomainSpec('level');
    const ex: DiagnosticExercise = spec.generateExercise(0.5, 3);
    const good = { type: 'ab-choice' as const, choice: ex.correctAnswer as 'A' | 'B' };
    const bad = {
      type: 'ab-choice' as const,
      choice: ex.correctAnswer === 'A' ? ('B' as const) : ('A' as const),
    };
    expect(spec.checkResponse(ex, good)).toBe(true);
    expect(spec.checkResponse(ex, bad)).toBe(false);
  });

  it('checkResponse validates 3AFC responses', () => {
    const spec = getDomainSpec('spatial');
    const ex = spec.generateExercise(0.5, 3);
    const good = { type: 'forced-choice' as const, interval: Number(ex.correctAnswer) };
    const bad = { type: 'forced-choice' as const, interval: (Number(ex.correctAnswer) % 3) + 1 };
    expect(spec.checkResponse(ex, good)).toBe(true);
    expect(spec.checkResponse(ex, bad)).toBe(false);
  });

  it('honors scheduled timbre items and both Pareto mix objectives', () => {
    const timbre = getDomainSpec('timbre').generateExercise(0.5, 9, {
      itemId: 'instrument:instrument-piano',
    });
    expect(timbre.stimulus.itemId).toBe('instrument:instrument-piano');
    expect(timbre.stimulus.category).toBe('instrument');
    expect(['same', 'different']).toContain(timbre.stimulus.match);

    const mix = getDomainSpec('mix').generateExercise(0.5, 9, {
      balanceLevel: 0.2,
      maskingLevel: 0.8,
      focus: 'masking',
    });
    expect(mix.stimulus.balanceLevel).toBe(0.2);
    expect(mix.stimulus.maskingLevel).toBe(0.8);
    expect(mix.stimulus.focus).toBe('masking');
    expect(Number(mix.stimulus.trackCount)).toBeGreaterThanOrEqual(4);
    expect(Number(mix.stimulus.trackCount)).toBeLessThanOrEqual(8);
  });

  it('exposes a spec lookup for every domain', () => {
    for (const spec of DOMAIN_TESTS) {
      expect(DOMAIN_SPEC[spec.domain]).toBe(spec);
    }
  });

  it('gives every domain a complete plain-terms intro (issue #21)', () => {
    for (const spec of DOMAIN_TESTS) {
      expect(spec.intro, `intro missing on ${spec.domain}`).toBeTruthy();
      for (const key of [
        'whatYouHear',
        'whatChanges',
        'listenFor',
        'howToAnswer',
        'referenceSound',
      ] as const) {
        expect(spec.intro[key].length, `${spec.domain}.${key} is empty`).toBeGreaterThan(10);
      }
    }
  });

  it('identifies the reference interval for A/B, timbre, and 3AFC domains', () => {
    const abSpec = getDomainSpec('frequency');
    for (let seed = 1; seed <= 10; seed++) {
      const ex = abSpec.generateExercise(0.5, seed);
      const ref = getReferenceInterval(ex);
      expect(['A', 'B']).toContain(ref);
      expect(ref).not.toBe(ex.correctAnswer);
    }

    const timbreSpec = getDomainSpec('timbre');
    for (let seed = 1; seed <= 10; seed++) {
      const ex = timbreSpec.generateExercise(0.5, seed);
      expect(getReferenceInterval(ex)).toBe('A');
    }

    const spatialSpec = getDomainSpec('spatial');
    for (let seed = 1; seed <= 10; seed++) {
      const ex = spatialSpec.generateExercise(0.5, seed);
      const ref = getReferenceInterval(ex);
      expect(['1', '2', '3']).toContain(ref);
      expect(ref).not.toBe(ex.correctAnswer);
    }
  });
});
