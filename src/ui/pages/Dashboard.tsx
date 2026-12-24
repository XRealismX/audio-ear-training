import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AudioWaveform, Clock3, Flame, Gauge, Radio, Sparkles, Target, Zap } from 'lucide-react';
import { clsx } from 'clsx';
import type { ModuleProgress, TrainingSession } from '@/audio/types';
import { currentStreak } from '@/progression/streak';
import { repositories } from '@/storage/db';
import { useUser } from '../app/providers/UserProvider';
import { LoadingSpinner } from '../components/common/LoadingSpinner';
import {
  MODULE_COLOR_CLASSES as colorClasses,
  TRAINING_MODULES as trainingModules,
} from '../module-meta';

function accuracy(progress: ModuleProgress | undefined): number {
  if (!progress || !progress.totalTrials) return 0;
  return Math.round((progress.correctTrials / progress.totalTrials) * 100);
}

function difficultyLabel(progress: ModuleProgress | undefined): string {
  const level = progress?.currentDifficulty?.level;
  if (typeof level !== 'number' || level < 0.25) return 'Beginner';
  if (level < 0.5) return 'Developing';
  if (level < 0.75) return 'Proficient';
  return 'Advanced';
}

export function Dashboard() {
  const { user, initializeUser } = useUser();
  const [moduleProgress, setModuleProgress] = useState<ModuleProgress[]>([]);
  const [sessions, setSessions] = useState<TrainingSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setLoadError(false);
    try {
      await initializeUser();
      const [progress, completedSessions] = await Promise.all([
        repositories.moduleProgress.getAll(),
        repositories.sessions.getAll(),
      ]);
      setModuleProgress(progress);
      setSessions(completedSessions);
    } catch (error) {
      console.error('Failed to load dashboard:', error);
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  }, [initializeUser]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const progressByModule = new Map(moduleProgress.map((progress) => [progress.moduleId, progress]));
  const totalTrials = moduleProgress.reduce(
    (sum, progress) => sum + (progress.totalTrials ?? 0),
    0
  );
  const correctTrials = moduleProgress.reduce(
    (sum, progress) => sum + (progress.correctTrials ?? 0),
    0
  );
  const averageAccuracy = totalTrials > 0 ? Math.round((correctTrials / totalTrials) * 100) : 0;
  const streakDays = currentStreak(sessions, moduleProgress, Date.now());
  const activeModules = trainingModules.filter(
    (module) => (progressByModule.get(module.id)?.totalTrials ?? 0) > 0
  ).length;
  const recommendation = [...(user?.diagnosticResult?.recommendedModules ?? [])]
    .filter((item) => trainingModules.some((module) => module.id === item.moduleId))
    .sort((a, b) => a.priority - b.priority)[0];
  const recommendedModule =
    trainingModules.find((module) => module.id === recommendation?.moduleId) ?? trainingModules[0];

  if (loading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <LoadingSpinner size="lg" text="Loading your training progress…" />
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="mx-auto max-w-xl py-16 text-center" role="alert">
        <h1 className="text-2xl font-bold">Progress unavailable</h1>
        <p className="mt-2 text-slate-400">Your local training data could not be loaded.</p>
        <button type="button" onClick={() => void loadDashboard()} className="btn-primary mt-6">
          Try Again
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl space-y-8 animate-fade-in">
      <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-sky-400">
            <AudioWaveform className="h-4 w-4" aria-hidden="true" />
            Training console
          </div>
          <h1 className="text-3xl font-bold tracking-tight">Dashboard</h1>
          <p className="mt-1 text-slate-400">Sharpen the decisions you make behind the desk.</p>
        </div>
        <Link to="/settings" className="btn-secondary self-start sm:self-auto">
          <Zap className="h-4 w-4" aria-hidden="true" />
          Audio settings
        </Link>
      </header>

      <section aria-label="Training overview" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          icon={Flame}
          label="Current Streak"
          value={`${streakDays} ${streakDays === 1 ? 'day' : 'days'}`}
          subtitle="Consecutive training days"
          color="text-orange-300 bg-orange-500/10"
        />
        <StatCard
          icon={Clock3}
          label="Total Sessions"
          value={sessions.length}
          subtitle="Completed sessions"
          color="text-sky-300 bg-sky-500/10"
        />
        <StatCard
          icon={Target}
          label="Modules Active"
          value={activeModules}
          subtitle={`of ${trainingModules.length} training modules`}
          color="text-emerald-300 bg-emerald-500/10"
        />
        <StatCard
          icon={Gauge}
          label="Avg. Accuracy"
          value={`${averageAccuracy}%`}
          subtitle={
            totalTrials > 0
              ? `Across ${totalTrials} training trials`
              : 'Complete a session to begin'
          }
          color="text-violet-300 bg-violet-500/10"
        />
      </section>

      <section
        aria-label="Recommended module"
        className="relative overflow-hidden rounded-2xl border border-sky-400/20 bg-gradient-to-br from-sky-500/10 via-slate-900/70 to-slate-900/40 p-6 lg:p-8"
      >
        <div className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-sky-400/10 blur-3xl" />
        <div className="relative flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
          <div className="max-w-3xl">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <span className="badge-primary uppercase tracking-wider">
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                Recommended next
              </span>
              <span className="text-xs text-slate-500">Priority from your diagnostic</span>
            </div>
            <h2 className="text-2xl font-bold">{recommendedModule.name}</h2>
            <p className="mt-2 text-sm leading-6 text-slate-300">
              {recommendation?.reason ?? recommendedModule.description}
            </p>
            {recommendation && (
              <p className="mt-2 text-xs text-slate-500">
                Estimated {recommendation.estimatedSessionsToImprove} sessions to reach the next
                target
              </p>
            )}
          </div>
          <Link
            to={`/module/${recommendedModule.id}`}
            aria-label={`Start ${recommendedModule.name}`}
            className="btn-primary shrink-0 justify-center"
          >
            Start {recommendedModule.name}
            <Radio className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      </section>

      <section aria-labelledby="training-modules-heading">
        <div className="mb-5 flex items-center justify-between">
          <div>
            <h2 id="training-modules-heading" className="text-xl font-bold">
              Training modules
            </h2>
            <p className="mt-1 text-sm text-slate-500">Ten adaptive trials per session</p>
          </div>
          <span className="text-sm text-slate-500">{trainingModules.length} available</span>
        </div>
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {trainingModules.map((module) => {
            const progress = progressByModule.get(module.id);
            const moduleAccuracy = accuracy(progress);
            const colors = colorClasses[module.color];
            return (
              <article
                key={module.id}
                className="group flex min-h-[330px] flex-col rounded-2xl border border-slate-800 bg-slate-900/45 p-5 transition-colors hover:border-slate-700 hover:bg-slate-900/70"
              >
                <div className="flex items-start justify-between">
                  <div
                    className={clsx(
                      'flex h-12 w-12 items-center justify-center rounded-xl ring-1',
                      colors.icon
                    )}
                  >
                    <module.icon className="h-6 w-6" aria-hidden="true" />
                  </div>
                  <span className={clsx('badge', colors.badge)}>{difficultyLabel(progress)}</span>
                </div>
                <h3 className="mt-5 text-lg font-semibold">{module.name}</h3>
                <p className="mt-2 min-h-10 text-sm leading-5 text-slate-500">
                  {module.description}
                </p>
                <div className="mt-auto pt-5">
                  <div className="space-y-3 border-t border-slate-800 pt-4">
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-slate-400">Accuracy</span>
                      <span className="font-mono font-semibold">{moduleAccuracy}%</span>
                    </div>
                    <div
                      role="progressbar"
                      aria-label={`${module.name} accuracy`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={moduleAccuracy}
                      className="h-1.5 overflow-hidden rounded-full bg-slate-800"
                    >
                      <div
                        className={clsx('h-full rounded-full', colors.bar)}
                        style={{ width: `${moduleAccuracy}%` }}
                      />
                    </div>
                    <div className="flex justify-between text-xs text-slate-500">
                      <span>{progress?.totalTrials ?? 0} trials</span>
                      <span>{progress?.streakDays ?? 0} day streak</span>
                    </div>
                  </div>
                  <Link
                    to={`/module/${module.id}`}
                    aria-label={`${(progress?.totalTrials ?? 0) > 0 ? 'Continue' : 'Start'} ${module.name}`}
                    className="btn-secondary mt-5 w-full justify-center pt-2.5 pb-2.5 text-sm group-hover:border-sky-400/30 group-hover:text-sky-200"
                  >
                    {(progress?.totalTrials ?? 0) > 0 ? 'Continue' : 'Start'}
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      </section>
    </div>
  );
}

function StatCard({
  icon: Icon,
  label,
  value,
  subtitle,
  color,
}: {
  icon: typeof Flame;
  label: string;
  value: string | number;
  subtitle: string;
  color: string;
}) {
  return (
    <section aria-label={label} className="rounded-2xl border border-slate-800 bg-slate-900/45 p-5">
      <div className={clsx('mb-4 flex h-9 w-9 items-center justify-center rounded-lg', color)}>
        <Icon className="h-4 w-4" aria-hidden="true" />
      </div>
      <p className="text-2xl font-bold tabular-nums">{value}</p>
      <p className="mt-1 text-sm text-slate-300">{label}</p>
      <p className="mt-1 text-xs text-slate-500">{subtitle}</p>
    </section>
  );
}
