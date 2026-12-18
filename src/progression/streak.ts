import type { ModuleProgress, TrainingSession } from '@/audio/types';

/** Local calendar day used for streaks rather than UTC-relative 24-hour buckets. */
export function localDayKey(timestamp: number): string {
  const date = new Date(timestamp);
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

export function nextStreakDays(previous: ModuleProgress | null, now: number): number {
  if (!previous) return 1;
  if (localDayKey(previous.lastTrained) === localDayKey(now)) {
    return Math.max(1, previous.streakDays);
  }
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  return localDayKey(previous.lastTrained) === localDayKey(yesterday.getTime())
    ? previous.streakDays + 1
    : 1;
}

export function currentStreak(
  sessions: TrainingSession[],
  progress: ModuleProgress[],
  now: number
): number {
  if (sessions.length === 0) {
    const latest = [...progress].sort((a, b) => b.lastTrained - a.lastTrained)[0];
    if (!latest) return 0;
    const yesterday = new Date(now);
    yesterday.setDate(yesterday.getDate() - 1);
    return [localDayKey(now), localDayKey(yesterday.getTime())].includes(
      localDayKey(latest.lastTrained)
    )
      ? latest.streakDays
      : 0;
  }

  const trainedDays = new Set(sessions.map((session) => localDayKey(session.completedAt)));
  const cursor = new Date(now);
  if (!trainedDays.has(localDayKey(cursor.getTime()))) {
    cursor.setDate(cursor.getDate() - 1);
    if (!trainedDays.has(localDayKey(cursor.getTime()))) return 0;
  }

  let streak = 0;
  while (trainedDays.has(localDayKey(cursor.getTime()))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}
