import { describe, it, expect } from 'vitest';
import { createFSRSEngine, FSRSEngine } from './fsrs-engine';
import { deserializeEngine } from './index';
import { makeTrial } from './test-utils';
import type { EngineState, Trial } from '@/audio/types';

const DAY_MS = 86400_000;

describe('FSRSEngine — scheduling', () => {
  it('grows the review interval with successive Good reviews', () => {
    const engine = createFSRSEngine('timbre');
    const now = 1700000000000;
    const intervals: number[] = [];
    for (let i = 0; i < 5; i++) {
      const item = engine.review('item-1', 3, now + i * DAY_MS);
      intervals.push(item.intervalDays);
    }
    for (let i = 1; i < intervals.length; i++) {
      expect(intervals[i]).toBeGreaterThan(intervals[i - 1]);
    }
  });

  it('resets to a short relearn interval after Again', () => {
    const engine = createFSRSEngine('timbre');
    const now = 1700000000000;
    engine.review('item-1', 3, now);
    engine.review('item-1', 3, now + DAY_MS);
    const before = engine.getItem('item-1')!.intervalDays;
    const after = engine.review('item-1', 1, now + 2 * DAY_MS);
    expect(after.intervalDays).toBeLessThan(before);
    expect(after.intervalDays).toBeCloseTo(10 / 1440, 5); // 10 minutes
    expect(after.lapses).toBe(1);
    expect(after.reps).toBe(0);
  });

  it('nextReviewInterval returns the interval for a hypothetical grade', () => {
    const engine = createFSRSEngine('timbre', { desiredRetention: 0.9 });
    engine.review('item-9', 3, 1700000000000);
    const good = engine.nextReviewInterval('item-9', 3);
    const easy = engine.nextReviewInterval('item-9', 4);
    const again = engine.nextReviewInterval('item-9', 1);
    expect(easy).toBeGreaterThan(good);
    expect(good).toBeGreaterThan(0);
    expect(again).toBeLessThan(good);
    // desired retention 0.9 -> interval equals stability (exponential model)
    expect(good).toBeCloseTo(engine.getItem('item-9')!.stability * 2.2, 5);
  });

  it('dueItems returns items sorted by due date, most overdue first', () => {
    const engine = createFSRSEngine('timbre');
    const now = 1700000000000;
    engine.review('a', 3, now);
    engine.review('b', 1, now); // b gets a short relearn interval -> due sooner
    const due = engine.dueItems(now + 30 * DAY_MS);
    expect(due.length).toBe(2);
    expect(due[0].itemId).toBe('b');
    expect(engine.dueItems(now).length).toBe(0); // nothing due immediately
  });

  it('higher desired retention means shorter intervals', () => {
    const a = createFSRSEngine('m', { desiredRetention: 0.9 });
    const b = createFSRSEngine('m', { desiredRetention: 0.8 });
    const now = 1700000000000;
    a.review('x', 3, now);
    b.review('x', 3, now);
    expect(a.nextReviewInterval('x', 3)).toBeLessThan(b.nextReviewInterval('x', 3));
  });
});

describe('FSRSEngine — ProgressionEngine conformance', () => {
  it('nextDifficulty returns the most overdue item with a mapped level', () => {
    const engine = createFSRSEngine('timbre');
    const now = 1700000000000;
    engine.review('item-a', 3, now);
    const d = engine.nextDifficulty([]);
    expect(d.itemId).toBe('item-a');
    expect(typeof d.level).toBe('number');
    expect(d.level).toBeGreaterThanOrEqual(0);
    expect(d.level).toBeLessThanOrEqual(1);
  });

  it('processes Trial history into review grades and reports retention', () => {
    const engine = createFSRSEngine('timbre');
    const history: Trial[] = [];
    for (let i = 0; i < 20; i++) {
      history.push(makeTrial('timbre', 0.5, i < 18, 1000 + i)); // 18 correct, 2 wrong
    }
    const est = engine.estimateThreshold(history);
    expect(est.method).toBe('fsrs');
    expect(est.trials).toBe(20);
    expect(est.value).toBeCloseTo(0.9, 5);
    expect(est.standardError).toBeGreaterThan(0);
  });

  it('shouldAdvanceModule when retention meets the target with enough reviews', () => {
    const engine = createFSRSEngine('timbre', { minReviewsToAdvance: 20 });
    const history: Trial[] = [];
    for (let i = 0; i < 25; i++) {
      history.push(makeTrial('timbre', 0.5, true, 2000 + i));
    }
    expect(engine.shouldAdvanceModule(history)).toBe(true);

    const bad: Trial[] = [];
    for (let i = 0; i < 25; i++) {
      bad.push(makeTrial('timbre', 0.5, false, 3000 + i));
    }
    const engine2 = createFSRSEngine('timbre', { minReviewsToAdvance: 20 });
    expect(engine2.shouldAdvanceModule(bad)).toBe(false);
  });

  it('serialization round-trip preserves all item state', () => {
    const engine = createFSRSEngine('timbre');
    const now = 1700000000000;
    engine.review('item-a', 3, now);
    engine.review('item-a', 4, now + DAY_MS);
    engine.review('item-b', 1, now);

    const restored = deserializeEngine(
      JSON.parse(JSON.stringify(engine.serialize())) as EngineState
    ) as FSRSEngine;
    expect(JSON.parse(JSON.stringify(restored.serialize()))).toEqual(
      JSON.parse(JSON.stringify(engine.serialize()))
    );

    // Continues scheduling identically
    const nextA = engine.review('item-a', 3, now + 2 * DAY_MS);
    const nextB = restored.review('item-a', 3, now + 2 * DAY_MS);
    expect(nextB.intervalDays).toBeCloseTo(nextA.intervalDays, 10);
    expect(restored.getItem('item-b')?.lapses).toBe(1);
  });

  it('works with empty history', () => {
    const engine = new FSRSEngine('timbre');
    const est = engine.estimateThreshold([]);
    expect(est.trials).toBe(0);
    expect(est.method).toBe('fsrs');
    expect(engine.nextDifficulty([]).level).toBe(0.5);
  });

  it('walks unseen itemPool items before repeating when none are due', () => {
    const pool = ['s1', 's2', 's3', 's4'];
    const engine = createFSRSEngine('source-identification', { itemPool: pool });
    const history: Trial[] = [];
    const seen: string[] = [];

    for (let i = 0; i < pool.length; i++) {
      const next = engine.nextDifficulty(history);
      expect(next.itemId).toBe(pool[i]);
      seen.push(String(next.itemId));
      history.push({
        ...makeTrial('source-identification', 0.5, true, 1700000000000),
        difficulty: { level: 0.5, itemId: next.itemId },
      });
    }
    expect(seen).toEqual(pool);
  });

  it('prioritizes due items ahead of unseen items once overdue', () => {
    const pool = ['s1', 's2', 's3'];
    const engine = createFSRSEngine('source-identification', { itemPool: pool });
    const past = Date.now() - 30 * DAY_MS;
    engine.review('s1', 3, past);
    expect(engine.dueItems(Date.now()).length).toBe(1);
    const next = engine.nextDifficulty([]);
    expect(next.itemId).toBe('s1');
  });

  it('falls back to least-recently-seen item when pool is exhausted even with identical timestamps', () => {
    const pool = ['s1', 's2', 's3'];
    const engine = createFSRSEngine('source-identification', { itemPool: pool });
    const frozenNow = Date.now() + 60_000;
    engine.review('s1', 3, frozenNow);
    engine.review('s2', 3, frozenNow);
    engine.review('s3', 3, frozenNow);

    // No items are due and all pool items have been seen; pick s1 (oldest review seq).
    expect(engine.nextDifficulty([]).itemId).toBe('s1');

    // Reviewing s1 moves it to most recent, so s2 becomes least recently seen.
    engine.review('s1', 3, frozenNow);
    expect(engine.nextDifficulty([]).itemId).toBe('s2');
  });

  it('preserves itemPool and lastReviewSeq across serialize/deserialize', () => {
    const pool = ['s1', 's2', 's3'];
    const engine = createFSRSEngine('source-identification', { itemPool: pool });
    const frozenNow = Date.now() + 60_000;
    engine.review('s1', 3, frozenNow);
    engine.review('s2', 3, frozenNow);

    const restored = deserializeEngine(
      JSON.parse(JSON.stringify(engine.serialize())) as EngineState
    ) as FSRSEngine;

    // Unseen item s3 should still come next after restore.
    expect(restored.nextDifficulty([]).itemId).toBe('s3');
    expect(restored.getItem('s1')?.lastReviewSeq).toBe(1);
    expect(restored.getItem('s2')?.lastReviewSeq).toBe(2);

    restored.review('s3', 3, frozenNow);
    // Pool exhausted: LRU should pick s1 (seq 1).
    expect(restored.nextDifficulty([]).itemId).toBe('s1');
  });
});
