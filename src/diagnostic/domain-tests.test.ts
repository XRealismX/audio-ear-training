import { describe, it, expect } from 'vitest';
import { DOMAIN_TESTS, DOMAIN_SPEC, getDomainSpec, type DiagnosticExercise } from './domain-tests';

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

  it('frequency domain targets 1k/4k/8k Hz EQ bands', () => {
    const spec = getDomainSpec('frequency');
    const freqs = new Set<number>();
    for (let seed = 1; seed <= 30; seed++) {
      freqs.add(spec.generateExercise(0.5, seed).stimulus.centerFreq as number);
    }
    for (const f of freqs) {
      expect([1000, 4000, 8000]).toContain(f);
    }
    expect(freqs.size).toBe(3);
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
});
