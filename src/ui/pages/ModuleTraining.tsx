import { useState, useEffect, useCallback, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, Loader2, CheckCircle, Volume2 } from 'lucide-react';
import { useAudioContext } from '../app/providers/AudioProvider';
import { useUser } from '../app/providers/UserProvider';
import { clsx } from 'clsx';
import { getModule } from '@/modules/registry';
import type {
  ExerciseInstance,
  ProgressionEngine,
  Trial,
  ModuleProgress,
  MixBalanceAssessment,
  UserResponse,
} from '@/audio/types';
import { generateId, repositories } from '@/storage/db';
import { audioContextManager, startAudioBufferSource } from '@/audio/graph/audio-context';
import { renderAudioBuffer, renderExercisePair } from '@/audio/render/exercise-renderer';
import type { AudioBufferSpec } from '@/audio/types';
import {
  adjustBandsToResponseParams,
  createAdjustMatchSpec,
  type EQAdjustBand,
} from '@/modules/eq/adjust-match';
import {
  createDynamicsAdjustMatchSpec,
  DEFAULT_DYNAMICS_ADJUST_VALUES,
  type DynamicsAdjustValues,
  type DynamicsQuestionParameter,
} from '@/modules/dynamics';
import {
  createSpatialAdjustMatchSpec,
  DEFAULT_SPATIAL_ADJUST_VALUES,
  type SpatialAdjustValues,
} from '@/modules/spatial';
import {
  createLevelAdjustMatchSpec,
  DEFAULT_LEVEL_ADJUST_VALUES,
  type LevelAdjustValues,
  type LevelExerciseType,
} from '@/modules/level';
import { SpatialVisualizer } from '../components/audio/SpatialVisualizer';
import { LevelMeters } from '../components/audio/LevelMeters';
import { AudioVisualizer } from '../components/audio/AudioVisualizer';
import { ParameterKnob } from '../components/audio/ParameterKnob';
import { TransportControls } from '../components/audio/TransportControls';
import {
  ADVANCED_ADJUST_MODULES,
  AdvancedAdjustMatchPanel,
} from '../components/audio/AdvancedAdjustMatchPanel';
import { getModulePresentation } from '../module-meta';
import { nextStreakDays } from '@/progression/streak';

type Mode = 'ab' | 'adjust' | 'choice' | 'multiple' | 'afc';
type BufferLabel = 'A' | 'B' | 'C';
type SessionPhase = 'setup' | 'running' | 'feedback' | 'complete';
interface TrialFeedback {
  correct: boolean;
  responseLabel: string;
  targetLabel: string;
}

const MODE_LABELS: Record<Mode, string> = {
  ab: 'A/B Comparison',
  adjust: 'Adjust & Match',
  choice: '2AFC',
  multiple: 'Multiple Choice',
  afc: '3AFC (L/C/R)',
};

const MAX_SESSION_TRIALS = 10;

/** Which displayed interval contains the exercise's processed test audio. */
export function getTestBufferLabel(exercise: ExerciseInstance, mode: Mode): BufferLabel {
  const correctInterval = (exercise.metadata as { correctInterval?: number }).correctInterval;
  if (mode === 'afc') {
    return correctInterval === 2 ? 'B' : correctInterval === 3 ? 'C' : 'A';
  }
  if (mode === 'adjust' || mode === 'multiple') return 'B';
  if (exercise.moduleId === 'level') {
    const testInterval = (exercise.metadata as { testInterval?: number }).testInterval;
    return testInterval === 1 ? 'A' : 'B';
  }
  if (mode === 'choice') {
    return correctInterval === 1 ? 'A' : 'B';
  }
  return exercise.correctAnswer === 'A' ? 'A' : 'B';
}

function intervalResponse(
  exercise: ExerciseInstance,
  interval: number,
  trackIndex: number,
  assessment: MixBalanceAssessment
): UserResponse {
  if (exercise.moduleId === 'mix-balance') {
    return { type: 'mix-identification', interval, trackIndex, assessment };
  }
  return { type: 'forced-choice', interval };
}

function feedbackLabels(
  exercise: ExerciseInstance,
  response: UserResponse
): Pick<TrialFeedback, 'responseLabel' | 'targetLabel'> {
  if (response.type === 'ab-choice') {
    if (exercise.moduleId === 'timbre') {
      return {
        responseLabel: response.choice === 'A' ? 'Same timbre' : 'Different timbre',
        targetLabel: exercise.correctAnswer === 'A' ? 'Same timbre' : 'Different timbre',
      };
    }
    return { responseLabel: response.choice, targetLabel: String(exercise.correctAnswer) };
  }
  if (response.type === 'forced-choice') {
    const correctInterval = (exercise.metadata as { correctInterval?: number }).correctInterval;
    return {
      responseLabel: `Interval ${response.interval}`,
      targetLabel: `Interval ${correctInterval ?? exercise.correctAnswer}`,
    };
  }
  if (response.type === 'mix-identification') {
    const correctInterval = exercise.metadata.correctInterval;
    const targetTrackIndex = Number(exercise.metadata.targetTrackIndex) + 1;
    const assessment = String(exercise.metadata.assessment);
    return {
      responseLabel: `Interval ${response.interval}, Track ${response.trackIndex + 1}, ${response.assessment}`,
      targetLabel: `Interval ${String(correctInterval)}, Track ${targetTrackIndex}, ${assessment}`,
    };
  }
  if (response.type === 'multiple-choice') {
    const correctIndex = (exercise.metadata as { correctIndex?: number }).correctIndex;
    return {
      responseLabel: `Option ${response.index + 1}`,
      targetLabel: `Option ${(correctIndex ?? 0) + 1}`,
    };
  }
  return {
    responseLabel: 'Your adjusted parameters',
    targetLabel: 'Target parameters below',
  };
}

function levelComparisonQuestion(exercise: ExerciseInstance): string {
  switch (exercise.metadata.comparison) {
    case 'quieter':
      return 'Which interval is quieter?';
    case 'higher-peak':
      return 'Which interval has the higher true peak?';
    case 'higher-crest':
      return 'Which interval has the greater crest factor?';
    default:
      return 'Which interval is louder?';
  }
}

export function ModuleTraining() {
  const { moduleId } = useParams<{ moduleId: string }>();
  const navigate = useNavigate();
  const { audioContext } = useAudioContext();
  const { recordTrial } = useUser();

  const module = moduleId ? getModule(moduleId) : undefined;
  const meta = moduleId ? getModulePresentation(moduleId) : undefined;

  const engineRef = useRef<ProgressionEngine | null>(null);
  const historyRef = useRef<Trial[]>([]);
  const progressRef = useRef<ModuleProgress | null>(null);
  const seedBaseRef = useRef<number>(Date.now());
  const trialStartedAtRef = useRef<number>(Date.now());
  const activeSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const activeLevelGainRef = useRef<GainNode | null>(null);
  const nextTrialButtonRef = useRef<HTMLButtonElement>(null);
  const firstPlayButtonRef = useRef<HTMLButtonElement>(null);
  const completeHeadingRef = useRef<HTMLHeadingElement>(null);
  const submittingRef = useRef(false);
  const sessionStartedAtRef = useRef<number>(Date.now());
  const sessionIdRef = useRef<string>(generateId());
  const sessionSavedRef = useRef(false);
  const finishingRef = useRef(false);

  const [phase, setPhase] = useState<SessionPhase>('setup');
  const [initialDifficulty, setInitialDifficulty] = useState(0.5);
  const [mode, setMode] = useState<Mode>(
    () => (module?.getInteractionModes()[0] as Mode | undefined) ?? 'ab'
  );
  const [exercise, setExercise] = useState<ExerciseInstance | null>(null);
  const [currentLevel, setCurrentLevel] = useState(0.5);
  const [buffers, setBuffers] = useState<Record<BufferLabel, AudioBuffer | null>>({
    A: null,
    B: null,
    C: null,
  });
  const [visualBuffer, setVisualBuffer] = useState<AudioBuffer | null>(null);
  const [visualGainDb, setVisualGainDb] = useState(0);
  const [isPlaying, setIsPlaying] = useState<BufferLabel | null>(null);
  const [selectedLabel, setSelectedLabel] = useState<BufferLabel>('A');
  const [selectedChoiceIndex, setSelectedChoiceIndex] = useState(0);
  const [mixTrackIndex, setMixTrackIndex] = useState(0);
  const [mixAssessment, setMixAssessment] = useState<MixBalanceAssessment>('too-loud');
  const [feedback, setFeedback] = useState<TrialFeedback | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [isFinishing, setIsFinishing] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const [sessionTrials, setSessionTrials] = useState(0);
  const [sessionCorrect, setSessionCorrect] = useState(0);
  const [finalEstimate, setFinalEstimate] = useState<ReturnType<
    ProgressionEngine['estimateThreshold']
  > | null>(null);
  const [loading, setLoading] = useState(true);

  // Load module history + progress + engine on mount
  useEffect(() => {
    if (!module || !moduleId) return;
    let cancelled = false;
    setLoading(true);
    setPhase('setup');
    setMode((module.getInteractionModes()[0] as Mode | undefined) ?? 'ab');
    setExercise(null);
    setFeedback(null);
    setBuffers({ A: null, B: null, C: null });
    setVisualBuffer(null);
    setSessionTrials(0);
    setSessionCorrect(0);
    sessionTrialsRef.current = 0;
    sessionSavedRef.current = false;
    submittingRef.current = false;
    setSubmitting(false);
    setAnnouncement('');
    void (async () => {
      try {
        const [trials, progress] = await Promise.all([
          repositories.trials.getByModule(moduleId),
          repositories.moduleProgress.get(moduleId),
        ]);
        if (cancelled) return;
        historyRef.current = trials;
        progressRef.current = progress ?? null;
        if (typeof progress?.currentDifficulty?.level === 'number') {
          setInitialDifficulty(progress.currentDifficulty.level);
          setCurrentLevel(progress.currentDifficulty.level);
        }
        if (progress?.engineState && typeof progress.engineState === 'object') {
          try {
            engineRef.current = module.createProgressionEngine().deserialize(progress.engineState);
          } catch {
            engineRef.current = module.createProgressionEngine();
          }
        } else {
          engineRef.current = module.createProgressionEngine();
        }
        seedBaseRef.current = (progress?.lastTrained ?? Date.now()) % 1000000;
      } catch (e) {
        console.error('Failed to load module state:', e);
        if (!cancelled) engineRef.current = module.createProgressionEngine();
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [module, moduleId]);

  const stopPlayback = useCallback(() => {
    const source = activeSourceRef.current;
    if (source) {
      source.onended = null;
      try {
        source.stop();
      } catch {
        // The source may already have ended between the state update and cleanup.
      }
      source.disconnect();
      activeSourceRef.current = null;
    }
    activeLevelGainRef.current?.disconnect();
    activeLevelGainRef.current = null;
    setIsPlaying(null);
  }, []);

  useEffect(() => stopPlayback, [stopPlayback, moduleId]);

  const generateNextExercise = useCallback((): ExerciseInstance | null => {
    if (!module || !engineRef.current || !audioContext) return null;
    const history = historyRef.current;
    const hasAdaptiveHistory = history.length > 0 || (progressRef.current?.totalTrials ?? 0) > 0;
    const difficulty =
      sessionTrialsRef.current === 0 && !hasAdaptiveHistory
        ? { level: initialDifficultyRef.current }
        : engineRef.current.nextDifficulty(history);
    const level = typeof difficulty.level === 'number' ? difficulty.level : 0.5;
    setCurrentLevel(level);
    const seed = seedBaseRef.current + sessionTrialsRef.current * 7919;
    const ex = module.generateExercise(difficulty, seed);
    stopPlayback();
    setExercise(ex);
    setFeedback(null);
    setSelectedLabel('A');
    setSelectedChoiceIndex(0);
    setMixTrackIndex(0);
    setMixAssessment('too-loud');
    setAnnouncement('');

    // Render audio: reference/test specs if the module provides them,
    // otherwise a flat pink-noise pair so the UI stays functional.
    const refSpec = (ex.reference ?? null) as AudioBufferSpec | null;
    const testSpec = (ex.test ?? null) as AudioBufferSpec | null;
    if (refSpec && testSpec && refSpec.generator && testSpec.generator) {
      const pair = renderExercisePair(audioContext, refSpec, testSpec);
      const testBuf = pair.test.buffer;
      const refBuf = pair.reference.buffer;
      // Timbre exercises always use A as the identification/reference source;
      // other modes place the processed test interval according to their answer.
      if (ex.moduleId === 'timbre') {
        setBuffers({ A: refBuf, B: testBuf, C: refBuf });
      } else {
        const correctLabel = getTestBufferLabel(ex, mode);
        setBuffers({
          A: correctLabel === 'A' ? testBuf : refBuf,
          B: correctLabel === 'B' ? testBuf : refBuf,
          C: correctLabel === 'C' ? testBuf : refBuf,
        });
      }
    } else {
      const flat = renderExercisePair(
        audioContext,
        { generator: { type: 'noise', color: 'pink', duration: 2, seed }, processingChain: [] },
        { generator: { type: 'noise', color: 'pink', duration: 2, seed }, processingChain: [] }
      );
      setBuffers({ A: flat.reference.buffer, B: flat.test.buffer, C: flat.reference.buffer });
    }
    setVisualBuffer(null);
    setVisualGainDb(0);
    trialStartedAtRef.current = Date.now();
    return ex;
  }, [module, audioContext, mode, stopPlayback]);

  // refs mirroring state for use inside callbacks
  const sessionTrialsRef = useRef(0);
  const initialDifficultyRef = useRef(0.5);
  useEffect(() => {
    sessionTrialsRef.current = sessionTrials;
  }, [sessionTrials]);
  useEffect(() => {
    initialDifficultyRef.current = initialDifficulty;
  }, [initialDifficulty]);

  const startSession = () => {
    sessionTrialsRef.current = 0;
    sessionStartedAtRef.current = Date.now();
    sessionIdRef.current = generateId();
    sessionSavedRef.current = false;
    seedBaseRef.current = Date.now() % 1000000;
    setPhase('running');
    setSessionTrials(0);
    setSessionCorrect(0);
    generateNextExercise();
  };

  const playBuffer = useCallback(
    (label: BufferLabel, override?: AudioBuffer, gainDb = 0) => {
      const buffer = override ?? buffers[label];
      const ctx = audioContextManager.getAudioContext();
      const output = audioContextManager.getPlaybackNode();
      if (!buffer || !ctx || isPlaying) return;
      if (!output) {
        setAnnouncement('Audio output is unavailable. Restore the audio engine before answering.');
        return;
      }

      stopPlayback();
      setSelectedLabel(label);
      setVisualBuffer(buffer);
      setVisualGainDb(gainDb);
      setIsPlaying(label);
      setAnnouncement('');
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      let levelGain: GainNode | null = null;
      if (moduleId === 'level') {
        levelGain = ctx.createGain();
        levelGain.gain.value = 10 ** (gainDb / 20);
        source.connect(levelGain);
        levelGain.connect(output);
      } else {
        source.connect(output);
      }
      activeSourceRef.current = source;
      activeLevelGainRef.current = levelGain;
      source.onended = () => {
        if (activeSourceRef.current === source) {
          activeSourceRef.current = null;
          activeLevelGainRef.current = null;
          setIsPlaying(null);
        }
        levelGain?.disconnect();
        source.disconnect();
      };
      void startAudioBufferSource(ctx, source).catch((error: unknown) => {
        activeSourceRef.current = null;
        activeLevelGainRef.current = null;
        setIsPlaying(null);
        setAnnouncement(
          error instanceof Error
            ? `Audio playback could not start: ${error.message}`
            : 'Audio playback could not start. Try again.'
        );
        levelGain?.disconnect();
        source.disconnect();
      });
    },
    [buffers, isPlaying, moduleId, stopPlayback]
  );

  const handleResponse = useCallback(
    async (response: UserResponse) => {
      if (!exercise || !module || !moduleId || feedback || submittingRef.current) return;
      submittingRef.current = true;
      setSubmitting(true);
      setAnnouncement('');
      try {
        const correct = module.validateResponse(exercise, response);
        const trial: Omit<Trial, 'id' | 'timestamp'> = {
          moduleId,
          seed: exercise.seed,
          difficulty: exercise.difficulty,
          response,
          correct,
          reactionTime: Math.max(0, Date.now() - trialStartedAtRef.current),
          difficultyLevel: currentLevel,
        };
        await recordTrial(trial);

        // Append the trial before estimating and serializing the adaptive engine.
        const fullTrial: Trial = {
          ...trial,
          id: historyRef.current.length + 1,
          timestamp: Date.now(),
        };
        historyRef.current = [...historyRef.current, fullTrial];
        const engine = engineRef.current;
        const estimate = engine ? engine.estimateThreshold(historyRef.current) : null;
        const nextDifficulty = engine
          ? engine.nextDifficulty(historyRef.current)
          : { level: currentLevel };
        const prev = progressRef.current;
        const isBetterEstimate =
          estimate &&
          (!prev?.bestThreshold ||
            (moduleId === 'level'
              ? estimate.value < prev.bestThreshold.value
              : estimate.value > prev.bestThreshold.value));
        const progress: ModuleProgress = {
          moduleId,
          domain: module.domain,
          currentDifficulty: nextDifficulty,
          thresholdHistory: [
            ...(prev?.thresholdHistory ?? []),
            ...(estimate ? [estimate] : []),
          ].slice(-50),
          totalTrials: (prev?.totalTrials ?? 0) + 1,
          correctTrials: (prev?.correctTrials ?? 0) + (correct ? 1 : 0),
          lastTrained: Date.now(),
          streakDays: nextStreakDays(prev, Date.now()),
          bestThreshold: isBetterEstimate ? estimate : (prev?.bestThreshold ?? estimate ?? null),
          engineState: engine ? engine.serialize() : {},
        };
        progressRef.current = progress;
        await repositories.moduleProgress.put(progress);

        setFeedback({ correct, ...feedbackLabels(exercise, response) });
        sessionTrialsRef.current += 1;
        setSessionTrials(sessionTrialsRef.current);
        if (correct) setSessionCorrect((c) => c + 1);
        setPhase('feedback');
      } catch (error) {
        console.error('Failed to save trial:', error);
        setAnnouncement('Your response could not be saved. Please try again.');
      } finally {
        submittingRef.current = false;
        setSubmitting(false);
      }
    },
    [exercise, module, moduleId, feedback, currentLevel, recordTrial]
  );

  const nextTrial = useCallback(async () => {
    if (finishingRef.current) return;
    stopPlayback();
    if (sessionTrials >= MAX_SESSION_TRIALS) {
      if (!sessionSavedRef.current && moduleId) {
        finishingRef.current = true;
        setIsFinishing(true);
        try {
          await repositories.sessions.put({
            id: sessionIdRef.current,
            moduleId,
            mode,
            startedAt: sessionStartedAtRef.current,
            completedAt: Date.now(),
            totalTrials: sessionTrials,
            correctTrials: sessionCorrect,
          });
          sessionSavedRef.current = true;
        } catch (error) {
          console.error('Failed to save session:', error);
          setAnnouncement('The session summary could not be saved. Please try finishing again.');
          return;
        } finally {
          finishingRef.current = false;
          setIsFinishing(false);
        }
      }
      const engine = engineRef.current;
      setFinalEstimate(engine ? engine.estimateThreshold(historyRef.current) : null);
      setPhase('complete');
    } else {
      setPhase('running');
      generateNextExercise();
    }
  }, [generateNextExercise, mode, moduleId, sessionCorrect, sessionTrials, stopPlayback]);

  useEffect(() => {
    if ((phase !== 'running' && phase !== 'feedback') || !exercise) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.matches('input, textarea, select, [contenteditable="true"]')) return;
      // Preserve native keyboard navigation for sidebar and other links.
      if (target?.closest('a[href]')) return;

      if (phase === 'feedback') {
        if (event.key === 'Enter' && !target?.closest('button')) {
          event.preventDefault();
          void nextTrial();
        }
        return;
      }
      if (feedback || submittingRef.current) return;

      const key = event.key.toLowerCase();
      const directIndex =
        mode === 'multiple'
          ? ['a', 'b', 'c', 'd'].indexOf(key)
          : mode === 'afc'
            ? ['a', 'b', 'c'].indexOf(key)
            : ['a', 'b'].indexOf(key);
      if (mode !== 'adjust' && directIndex >= 0) {
        event.preventDefault();
        if (mode === 'multiple') {
          setSelectedChoiceIndex(directIndex);
          const options =
            (exercise.metadata.multipleChoice as TrainingMultipleChoice | undefined)?.options ?? [];
          if (directIndex < options.length) {
            void handleResponse({ type: 'multiple-choice', index: directIndex });
          }
        } else {
          const label = (['A', 'B', 'C'] as const)[directIndex];
          setSelectedLabel(label);
          if (mode === 'ab') {
            void handleResponse({ type: 'ab-choice', choice: label as 'A' | 'B' });
          } else {
            void handleResponse(
              intervalResponse(exercise, directIndex + 1, mixTrackIndex, mixAssessment)
            );
          }
        }
        return;
      }

      // Preserve native Space/Enter behavior when a button has focus.
      if (target?.closest('button')) return;
      if (event.key === ' ') {
        event.preventDefault();
        if (isPlaying) stopPlayback();
        else playBuffer(selectedLabel);
      } else if (event.key === 'Enter') {
        event.preventDefault();
        if (mode === 'adjust') {
          document.querySelector<HTMLButtonElement>('[data-session-submit]')?.click();
        } else if (mode === 'ab') {
          void handleResponse({ type: 'ab-choice', choice: selectedLabel as 'A' | 'B' });
        } else if (mode === 'multiple') {
          void handleResponse({
            type: 'multiple-choice',
            index: selectedChoiceIndex,
          });
        } else {
          void handleResponse(
            intervalResponse(
              exercise,
              ['A', 'B', 'C'].indexOf(selectedLabel) + 1,
              mixTrackIndex,
              mixAssessment
            )
          );
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    exercise,
    feedback,
    handleResponse,
    isPlaying,
    mode,
    nextTrial,
    phase,
    playBuffer,
    selectedLabel,
    selectedChoiceIndex,
    mixTrackIndex,
    mixAssessment,
    stopPlayback,
  ]);

  useEffect(() => {
    if (phase === 'feedback') nextTrialButtonRef.current?.focus();
    else if (phase === 'running' && exercise) firstPlayButtonRef.current?.focus();
    else if (phase === 'complete') completeHeadingRef.current?.focus();
  }, [exercise, phase]);

  if (!module || !meta) {
    return (
      <div className="max-w-2xl mx-auto py-12 px-4 text-center">
        <h1 className="text-2xl font-bold mb-4">Module Not Found</h1>
        <button
          onClick={() => navigate('/')}
          className="px-6 py-3 bg-sky-500 hover:bg-sky-600 text-slate-950 font-semibold rounded-lg"
        >
          Back to Dashboard
        </button>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="max-w-2xl mx-auto py-12 px-4 text-center">
        <Loader2 className="h-8 w-8 animate-spin mx-auto text-sky-400" />
        <p className="text-slate-400 mt-4">Loading module…</p>
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto py-8 px-4">
      {/* Header */}
      <div className="flex items-center justify-between mb-8">
        <button
          onClick={() => navigate('/')}
          className="p-2 hover:bg-slate-800 rounded-lg transition-colors"
          aria-label="Back to dashboard"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <div className="flex-1 text-center">
          <div
            className={clsx(
              'inline-flex items-center gap-2 px-3 py-1 rounded-full text-sm font-medium',
              meta.badgeClass
            )}
          >
            <meta.icon className="h-4 w-4" />
            {meta.domain}
          </div>
          <h1 className="text-2xl font-bold mt-2">{meta.name}</h1>
        </div>
        <div className="w-10" />
      </div>

      {/* Session progress */}
      <div className="mb-6">
        <div className="flex justify-between text-sm mb-2">
          <span>Session Progress</span>
          <span className="text-slate-400">
            {sessionTrials} / {MAX_SESSION_TRIALS}
          </span>
        </div>
        <div
          role="progressbar"
          aria-label="Session progress"
          aria-valuemin={0}
          aria-valuemax={MAX_SESSION_TRIALS}
          aria-valuenow={sessionTrials}
          aria-valuetext={`${sessionTrials} of ${MAX_SESSION_TRIALS} trials complete`}
          className="h-2 bg-slate-800 rounded-full overflow-hidden"
        >
          <div
            className={clsx('h-full transition-all duration-300', meta.barClass)}
            style={{ width: `${(sessionTrials / MAX_SESSION_TRIALS) * 100}%` }}
          />
        </div>
        <div className="flex justify-between text-xs text-slate-500 mt-1">
          <span>Adaptive difficulty: {Math.round(currentLevel * 100)}%</span>
          <span>Total trials: {historyRef.current.length}</span>
          <span>Streak: {progressRef.current?.streakDays ?? 0}d</span>
        </div>
        {(phase === 'running' || phase === 'feedback') && (
          <p className="mt-3 text-center text-xs text-slate-500">
            <kbd className="font-sans text-slate-400">Space</kbd> play ·{' '}
            <kbd className="font-sans text-slate-400">{mode === 'multiple' ? 'A–D' : 'A/B'}</kbd>{' '}
            choose · <kbd className="font-sans text-slate-400">Enter</kbd> submit / continue
          </p>
        )}
      </div>

      {phase === 'setup' && (
        <div className="bg-slate-900/50 border border-slate-800 rounded-xl p-6 lg:p-8 text-center">
          <p className="text-slate-400 mb-8 max-w-2xl mx-auto">{meta.description}</p>
          <div className="space-y-6 max-w-xl mx-auto">
            <div>
              <label className="block text-sm font-medium text-slate-300 mb-2">
                Starting Difficulty
              </label>
              <div className="flex items-center gap-4">
                <input
                  type="range"
                  min="0.1"
                  max="0.9"
                  step="0.05"
                  aria-label="Starting Difficulty"
                  value={initialDifficulty}
                  onChange={(e) => setInitialDifficulty(parseFloat(e.target.value))}
                  className="flex-1 h-2 bg-slate-700 rounded-lg appearance-none accent-sky-500"
                />
                <span className="text-lg font-mono text-sky-400 w-16 text-right">
                  {Math.round(initialDifficulty * 100)}%
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-1 text-left">
                {initialDifficulty < 0.3
                  ? 'Beginner — larger differences'
                  : initialDifficulty < 0.6
                    ? 'Intermediate'
                    : 'Advanced — subtle differences'}
              </p>
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-300 mb-3">
                Interaction Mode
              </label>
              <div
                className="grid grid-cols-1 sm:grid-cols-3 gap-3"
                role="group"
                aria-label="Interaction Mode"
              >
                {module.getInteractionModes().map((m) => {
                  const key = m as Mode;
                  return (
                    <button
                      key={m}
                      onClick={() => setMode(key)}
                      aria-pressed={mode === key}
                      className={clsx(
                        'p-4 rounded-lg border-2 transition-colors text-left',
                        mode === key
                          ? 'border-sky-500 bg-sky-900/20'
                          : 'border-slate-700 hover:border-slate-600'
                      )}
                    >
                      <p className="font-medium">{MODE_LABELS[key] ?? m}</p>
                      <p className="text-xs text-slate-500 mt-1">
                        {key === 'ab'
                          ? 'Compare two sounds'
                          : key === 'adjust'
                            ? 'Match by ear'
                            : key === 'choice' || key === 'afc'
                              ? 'Pick the odd interval'
                              : 'Identify the parameter'}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
          <button
            onClick={startSession}
            disabled={!audioContext}
            className="mt-8 px-8 py-3 bg-sky-500 hover:bg-sky-600 disabled:opacity-50 text-slate-950 font-semibold rounded-lg transition-colors inline-flex items-center gap-2"
          >
            Start Session
            <Volume2 className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      )}

      {(phase === 'running' || phase === 'feedback') && exercise && (
        <div className="space-y-6">
          {/* Perceptual description */}
          <div className="bg-sky-900/20 border border-sky-900/50 rounded-lg p-4">
            <p className="text-sm text-sky-300 font-medium">Target (hidden until feedback)</p>
            <p className="text-slate-300 mt-1 font-mono text-sm">
              {feedback
                ? ((exercise.metadata.perceptualParams as { description?: string })?.description ??
                  '')
                : `Listen and identify the difference — the exact ${moduleId === 'dynamics' ? 'dynamics' : moduleId === 'level' ? 'level' : 'processing'} settings are hidden`}
            </p>
          </div>

          <div className="bg-slate-900/50 border border-slate-800 rounded-xl p-6">
            {mode === 'ab' && (
              <div className="space-y-4">
                {moduleId === 'level' && (
                  <p className="text-center text-sm text-slate-300">
                    {levelComparisonQuestion(exercise)}
                  </p>
                )}
                {moduleId === 'timbre' && (
                  <p className="text-center text-sm text-slate-300">
                    Does interval B have the same timbre as interval A? Choose A for same or B for
                    different.
                  </p>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {(['A', 'B'] as const).map((label) => {
                    const isCorrect = exercise.correctAnswer === label;
                    const showResult = feedback !== null;
                    return (
                      <div
                        key={label}
                        role="group"
                        aria-label={`Interval ${label}`}
                        className={clsx(
                          'p-6 rounded-lg border-2 transition-all text-left',
                          showResult
                            ? isCorrect
                              ? 'border-emerald-500 bg-emerald-900/20'
                              : 'border-slate-700'
                            : 'border-slate-700 hover:border-sky-500'
                        )}
                      >
                        <div className="flex items-center justify-between mb-4">
                          <span className="text-2xl font-bold text-slate-300">{label}</span>
                          {isPlaying === label && (
                            <Loader2 className="h-5 w-5 text-sky-400 animate-spin" />
                          )}
                          {showResult && isCorrect && (
                            <CheckCircle className="h-6 w-6 text-emerald-400" />
                          )}
                        </div>
                        <TransportControls
                          playButtonRef={label === 'A' ? firstPlayButtonRef : undefined}
                          isPlaying={isPlaying === label}
                          onPlay={() => playBuffer(label)}
                          onStop={stopPlayback}
                          disabled={submitting || (isPlaying !== null && isPlaying !== label)}
                          playLabel={`Play ${label}`}
                          stopLabel={`Stop ${label}`}
                          className="[&>button]:flex-1"
                        />
                        <p className="mt-3 text-xs text-slate-500">
                          {label === 'A' ? 'Interval A' : 'Interval B'} —{' '}
                          {moduleId === 'spatial'
                            ? 'reference or processed?'
                            : moduleId === 'level'
                              ? 'compare level variants'
                              : moduleId === 'timbre'
                                ? label === 'A'
                                  ? 'reference source'
                                  : 'same or different source?'
                                : 'reference or processed?'}
                        </p>
                        <button
                          type="button"
                          onClick={() => void handleResponse({ type: 'ab-choice', choice: label })}
                          disabled={showResult || submitting}
                          className="mt-4 w-full py-2 px-4 bg-sky-500 hover:bg-sky-600 disabled:bg-slate-700 text-slate-950 font-semibold rounded-lg text-sm transition-colors"
                        >
                          {moduleId === 'timbre'
                            ? label === 'A'
                              ? 'Choose A — Same Timbre'
                              : 'Choose B — Different Timbre'
                            : `Choose ${label}`}
                        </button>
                        {showResult && isCorrect && (
                          <p className="mt-2 text-xs text-emerald-300">Correct answer</p>
                        )}
                        {showResult && feedback.responseLabel === label && (
                          <p className="mt-1 text-xs text-slate-400">Your choice</p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {(mode === 'choice' || mode === 'afc') && (
              <div className="space-y-4">
                {moduleId === 'level' && mode === 'choice' && (
                  <p className="text-center text-sm text-slate-300">
                    {levelComparisonQuestion(exercise)}
                  </p>
                )}
                {moduleId === 'mix-balance' && mode === 'choice' && (
                  <div className="grid grid-cols-1 gap-4 rounded-lg border border-slate-800 bg-slate-950/40 p-4 sm:grid-cols-2">
                    <p className="text-sm text-slate-400 sm:col-span-2">
                      Identify the affected track and issue, then choose the altered interval.
                    </p>
                    <label className="text-sm text-slate-300">
                      Affected Track
                      <select
                        aria-label="Affected Track"
                        value={mixTrackIndex}
                        disabled={!!feedback}
                        onChange={(event) => setMixTrackIndex(Number(event.target.value))}
                        className="mt-2 w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-2"
                      >
                        {((exercise.metadata.trackLabels as string[] | undefined) ?? []).map(
                          (trackLabel, index) => (
                            <option key={trackLabel} value={index}>
                              Track {index + 1}: {trackLabel}
                            </option>
                          )
                        )}
                      </select>
                    </label>
                    <label className="text-sm text-slate-300">
                      Mix Issue
                      <select
                        aria-label="Mix Issue"
                        value={mixAssessment}
                        disabled={!!feedback}
                        onChange={(event) =>
                          setMixAssessment(event.target.value as MixBalanceAssessment)
                        }
                        className="mt-2 w-full rounded-md border border-slate-700 bg-slate-900 px-3 py-2"
                      >
                        <option value="too-loud">Too loud</option>
                        <option value="too-quiet">Too quiet</option>
                        <option value="masked">Masked by frequency conflict</option>
                      </select>
                    </label>
                  </div>
                )}
                <div
                  className={clsx(
                    'grid gap-4',
                    mode === 'afc' ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-1 sm:grid-cols-2'
                  )}
                >
                  {(mode === 'afc' ? [1, 2, 3] : [1, 2]).map((interval) => {
                    const isCorrect =
                      (exercise.metadata as { correctInterval?: number }).correctInterval ===
                      interval;
                    const showResult = feedback !== null;
                    const label = (['A', 'B', 'C'] as const)[interval - 1];
                    return (
                      <div
                        key={interval}
                        role="group"
                        aria-label={`Interval ${interval}`}
                        className={clsx(
                          'p-6 rounded-lg border-2 transition-all text-left',
                          showResult
                            ? isCorrect
                              ? 'border-emerald-500 bg-emerald-900/20'
                              : 'border-slate-700'
                            : 'border-slate-700 hover:border-sky-500'
                        )}
                      >
                        <div className="flex items-center justify-between mb-4">
                          <span className="text-2xl font-bold text-slate-300">
                            Interval {interval}
                          </span>
                          {isPlaying === label && (
                            <Loader2 className="h-5 w-5 text-sky-400 animate-spin" />
                          )}
                          {showResult && isCorrect && (
                            <CheckCircle className="h-6 w-6 text-emerald-400" />
                          )}
                        </div>
                        <TransportControls
                          playButtonRef={interval === 1 ? firstPlayButtonRef : undefined}
                          isPlaying={isPlaying === label}
                          onPlay={() => playBuffer(label)}
                          onStop={stopPlayback}
                          disabled={submitting || (isPlaying !== null && isPlaying !== label)}
                          playLabel={mode === 'afc' ? `Play Interval ${interval}` : `Play ${label}`}
                          stopLabel={mode === 'afc' ? `Stop Interval ${interval}` : `Stop ${label}`}
                          className="[&>button]:flex-1"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            void handleResponse(
                              intervalResponse(exercise, interval, mixTrackIndex, mixAssessment)
                            )
                          }
                          disabled={showResult || submitting}
                          className="mt-4 w-full py-2 px-4 bg-sky-500 hover:bg-sky-600 disabled:bg-slate-700 text-slate-950 font-semibold rounded-lg text-sm transition-colors"
                        >
                          Choose Interval {interval}
                        </button>
                        {showResult && isCorrect && (
                          <p className="mt-2 text-xs text-emerald-300">Correct answer</p>
                        )}
                        {showResult && feedback.responseLabel === `Interval ${interval}` && (
                          <p className="mt-1 text-xs text-slate-400">Your choice</p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {mode === 'multiple' && (
              <MultipleChoicePanel
                exercise={exercise}
                playBuffer={playBuffer}
                isPlaying={isPlaying}
                feedback={feedback}
                onResponse={(response) => void handleResponse(response)}
              />
            )}

            {mode === 'adjust' &&
              (ADVANCED_ADJUST_MODULES.has(exercise.moduleId) ? (
                <AdvancedAdjustMatchPanel
                  exercise={exercise}
                  audioContext={audioContext}
                  playBuffer={playBuffer}
                  isPlaying={isPlaying}
                  feedback={feedback}
                  onResponse={(response) => void handleResponse(response)}
                />
              ) : exercise.moduleId === 'level' ? (
                <LevelAdjustMatchPanel
                  exercise={exercise}
                  audioContext={audioContext}
                  playBuffer={playBuffer}
                  isPlaying={isPlaying}
                  feedback={feedback}
                  onResponse={(response) => void handleResponse(response)}
                />
              ) : exercise.moduleId === 'spatial' ? (
                <SpatialAdjustMatchPanel
                  exercise={exercise}
                  audioContext={audioContext}
                  playBuffer={playBuffer}
                  isPlaying={isPlaying}
                  feedback={feedback}
                  onResponse={(response) => void handleResponse(response)}
                />
              ) : exercise.moduleId === 'dynamics' ? (
                <DynamicsAdjustMatchPanel
                  exercise={exercise}
                  audioContext={audioContext}
                  playBuffer={playBuffer}
                  isPlaying={isPlaying}
                  feedback={feedback}
                  onResponse={(response) => void handleResponse(response)}
                />
              ) : (
                <AdjustMatchPanel
                  exercise={exercise}
                  audioContext={audioContext}
                  playBuffer={playBuffer}
                  isPlaying={isPlaying}
                  feedback={feedback}
                  onResponse={(response) => void handleResponse(response)}
                />
              ))}
          </div>

          {announcement && (
            <p
              role="status"
              className="rounded-lg border border-amber-800/60 bg-amber-950/30 p-3 text-sm text-amber-200"
            >
              {announcement}
            </p>
          )}

          {feedback && (
            <div
              role="status"
              aria-live="polite"
              className={clsx(
                'p-4 rounded-lg text-center',
                feedback.correct
                  ? 'bg-emerald-900/30 border border-emerald-900/50'
                  : 'bg-red-900/30 border border-red-900/50'
              )}
            >
              <p
                className={clsx(
                  'font-semibold',
                  feedback.correct ? 'text-emerald-400' : 'text-red-400'
                )}
              >
                {feedback.correct ? 'Correct!' : 'Incorrect'}
              </p>
              <p className="text-sm text-slate-300 mt-2">
                Your response: {feedback.responseLabel} · Target: {feedback.targetLabel}
              </p>
              <p className="text-sm text-slate-400 mt-1">
                {(exercise.metadata.perceptualParams as { description?: string })?.description ??
                  ''}{' '}
                · difficulty {Math.round(currentLevel * 100)}%
              </p>
              <button
                ref={nextTrialButtonRef}
                onClick={() => void nextTrial()}
                disabled={isFinishing}
                className="mt-3 px-6 py-2 bg-sky-500 hover:bg-sky-600 disabled:opacity-50 text-slate-950 font-semibold rounded-lg text-sm"
              >
                {isFinishing
                  ? 'Saving…'
                  : sessionTrials >= MAX_SESSION_TRIALS
                    ? 'Finish Session'
                    : 'Next Trial'}
              </button>
            </div>
          )}

          <AudioVisualizer playbackKey={isPlaying} />
          {moduleId === 'spatial' && <SpatialVisualizer buffer={visualBuffer} />}
          {moduleId === 'level' && <LevelMeters buffer={visualBuffer} gainDb={visualGainDb} />}
        </div>
      )}

      {phase === 'complete' && (
        <div className="bg-slate-900/50 border border-slate-800 rounded-xl p-6 lg:p-8 text-center">
          <div className="h-20 w-20 mx-auto mb-6 bg-sky-900/30 rounded-full flex items-center justify-center">
            <CheckCircle className="h-10 w-10 text-sky-400" />
          </div>
          <h2 ref={completeHeadingRef} tabIndex={-1} className="text-2xl font-bold mb-2">
            Session Complete
          </h2>
          <p className="text-slate-400 mb-2">
            {sessionTrials} trials ·{' '}
            {Math.round((sessionCorrect / Math.max(1, sessionTrials)) * 100)}% accuracy
          </p>
          {finalEstimate && (
            <p className="text-sm text-slate-500 mb-6 font-mono">
              Threshold estimate: {finalEstimate.value.toFixed(2)} ±{' '}
              {finalEstimate.standardError.toFixed(2)} ({finalEstimate.method},{' '}
              {finalEstimate.trials} trials)
            </p>
          )}
          <div className="flex justify-center gap-4">
            <button
              onClick={() => {
                sessionTrialsRef.current = 0;
                setSessionTrials(0);
                setSessionCorrect(0);
                setExercise(null);
                setFinalEstimate(null);
                setPhase('setup');
              }}
              className="px-6 py-3 bg-sky-500 hover:bg-sky-600 text-slate-950 font-semibold rounded-lg"
            >
              Another Session
            </button>
            <button
              onClick={() => navigate('/')}
              className="px-6 py-3 bg-slate-800 hover:bg-slate-700 text-slate-100 font-semibold rounded-lg"
            >
              Dashboard
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// Module-specific exercise panels
// ============================================================================

interface ExercisePanelProps {
  exercise: ExerciseInstance;
  audioContext: AudioContext | null;
  playBuffer: (label: BufferLabel, override?: AudioBuffer, gainDb?: number) => void;
  isPlaying: BufferLabel | null;
  feedback: TrialFeedback | null;
  onResponse: (response: UserResponse) => void;
}

interface TrainingMultipleChoice {
  parameter: string;
  options: Array<string | number>;
}

const PARAMETER_LABELS: Record<string, string> = {
  threshold: 'threshold',
  ratio: 'compression ratio',
  attack: 'attack time',
  release: 'release time',
  delayTime: 'delay time',
  feedback: 'feedback',
  modulationRate: 'modulation rate',
  modulationDepth: 'modulation depth',
  stereoSpread: 'stereo spread',
};

function formatDynamicsParameter(parameter: DynamicsQuestionParameter, value: number): string {
  switch (parameter) {
    case 'threshold':
      return `${value.toFixed(1)} dB`;
    case 'ratio':
      return `${value.toFixed(1)}:1`;
    case 'attack':
    case 'release':
      return `${value.toFixed(1)} ms`;
  }
}

function formatChoiceValue(
  exercise: ExerciseInstance,
  parameter: string,
  value: string | number
): string {
  if (typeof value === 'string') return value;
  if (exercise.moduleId === 'dynamics') {
    return formatDynamicsParameter(parameter as DynamicsQuestionParameter, value);
  }
  if (exercise.moduleId === 'delay') {
    if (
      parameter === 'delayTime' ||
      parameter === 'modulationDepth' ||
      parameter === 'stereoSpread'
    ) {
      return `${value.toFixed(1)} ms`;
    }
    if (parameter === 'modulationRate') return `${value.toFixed(2)} Hz`;
    return value.toFixed(2);
  }
  return String(value);
}

function MultipleChoicePanel({
  exercise,
  playBuffer,
  isPlaying,
  feedback,
  onResponse,
}: Omit<ExercisePanelProps, 'audioContext'>) {
  const choice = exercise.metadata.multipleChoice as TrainingMultipleChoice | undefined;
  if (!choice)
    return <p className="text-center text-red-400">This exercise has no parameter choices.</p>;
  const correctIndex = exercise.metadata.correctIndex as number;

  return (
    <div className="space-y-6">
      <p className="text-slate-300 text-center">
        {exercise.moduleId === 'timbre'
          ? `Identify the ${choice.parameter} in source A.`
          : `Which ${PARAMETER_LABELS[choice.parameter] ?? choice.parameter} is applied to the processed sound?`}
      </p>
      <div className="flex flex-wrap justify-center gap-4">
        <button
          type="button"
          onClick={() => playBuffer('A')}
          disabled={isPlaying !== null}
          className="px-6 py-3 bg-slate-800 hover:bg-slate-700 rounded-lg font-medium flex items-center gap-2 disabled:opacity-50"
        >
          <Volume2 className="h-4 w-4" />{' '}
          {isPlaying === 'A'
            ? 'Playing…'
            : exercise.moduleId === 'timbre'
              ? 'Play Source'
              : 'Play Reference'}
        </button>
        {exercise.moduleId !== 'timbre' && (
          <button
            type="button"
            onClick={() => playBuffer('B')}
            disabled={isPlaying !== null}
            className="px-6 py-3 bg-slate-800 hover:bg-slate-700 rounded-lg font-medium flex items-center gap-2 disabled:opacity-50"
          >
            <Volume2 className="h-4 w-4" /> {isPlaying === 'B' ? 'Playing…' : 'Play Processed'}
          </button>
        )}
      </div>
      <div
        className={clsx(
          'grid grid-cols-1 gap-3',
          choice.options.length === 4 ? 'md:grid-cols-2' : 'md:grid-cols-3'
        )}
      >
        {choice.options.map((value, index) => (
          <button
            key={`${index}-${value}`}
            type="button"
            onClick={() => onResponse({ type: 'multiple-choice', index })}
            disabled={!!feedback}
            className={clsx(
              'px-4 py-4 rounded-lg border-2 font-mono transition-colors',
              feedback && index === correctIndex
                ? 'border-emerald-500 bg-emerald-900/20 text-emerald-300'
                : 'border-slate-700 bg-slate-800 hover:border-sky-500 disabled:opacity-60'
            )}
          >
            Option {index + 1}: {formatChoiceValue(exercise, choice.parameter, value)}
            {feedback && index === correctIndex && (
              <span className="mt-2 flex items-center justify-center gap-1 font-sans text-xs text-emerald-300">
                <CheckCircle className="h-4 w-4" /> Correct answer
              </span>
            )}
            {feedback?.responseLabel === `Option ${index + 1}` && (
              <span className="mt-1 block font-sans text-xs text-slate-400">Your choice</span>
            )}
          </button>
        ))}
      </div>
    </div>
  );
}

function LevelAdjustMatchPanel({
  exercise,
  audioContext,
  playBuffer,
  isPlaying,
  feedback,
  onResponse,
}: ExercisePanelProps) {
  const [values, setValues] = useState<LevelAdjustValues>({ ...DEFAULT_LEVEL_ADJUST_VALUES });
  const type = exercise.difficulty.type as LevelExerciseType;
  const target = exercise.metadata.perceptualParams as {
    targetLUFS: number;
    referenceLUFS: number;
    truePeak: number;
    crestFactor: number;
    description: string;
  };

  useEffect(() => {
    setValues({ ...DEFAULT_LEVEL_ADJUST_VALUES });
  }, [exercise.id]);

  const control =
    type === 'peak'
      ? {
          key: 'truePeak' as const,
          label: 'True Peak',
          min: -3,
          max: -0.5,
          step: 0.1,
          unit: ' dBTP',
        }
      : type === 'crest'
        ? {
            key: 'crestFactor' as const,
            label: 'Crest Factor',
            min: 8,
            max: 20,
            step: 0.1,
            unit: ' dB',
          }
        : { key: 'gainDb' as const, label: 'Gain', min: -8, max: 8, step: 0.1, unit: ' dB' };
  const value = values[control.key];
  const targetValue =
    control.key === 'gainDb'
      ? target.targetLUFS - target.referenceLUFS
      : control.key === 'truePeak'
        ? target.truePeak
        : target.crestFactor;

  const playUserMatch = () => {
    if (!audioContext) return;
    if (type === 'match' || type === 'gain-stage') {
      playBuffer('A', undefined, values.gainDb);
      return;
    }
    const spec = createLevelAdjustMatchSpec(exercise, values);
    playBuffer('A', renderAudioBuffer(audioContext, spec).buffer);
  };

  return (
    <div className="space-y-6">
      <p className="text-slate-400 text-center text-sm">
        Play the target, adjust the {control.label.toLowerCase()} fader, then play your level match.
      </p>
      <div className="max-w-xl mx-auto bg-slate-950/40 border border-slate-800 rounded-lg p-4">
        <ParameterKnob
          label={control.label}
          value={value}
          min={control.min}
          max={control.max}
          step={control.step}
          unit={control.unit}
          onChange={(nextValue) =>
            setValues((previous) => ({ ...previous, [control.key]: nextValue }))
          }
          disabled={!!feedback}
        />
      </div>
      <div className="flex flex-wrap justify-center gap-4">
        <button
          type="button"
          onClick={playUserMatch}
          disabled={isPlaying !== null || !audioContext}
          className="px-6 py-3 bg-slate-800 hover:bg-slate-700 rounded-lg font-medium flex items-center gap-2 disabled:opacity-50"
        >
          <Volume2 className="h-4 w-4" /> {isPlaying === 'A' ? 'Playing…' : 'Play Your Level Match'}
        </button>
        <button
          type="button"
          onClick={() => playBuffer('B')}
          disabled={isPlaying !== null}
          className="px-6 py-3 bg-slate-800 hover:bg-slate-700 rounded-lg font-medium flex items-center gap-2 disabled:opacity-50"
        >
          <Volume2 className="h-4 w-4" /> {isPlaying === 'B' ? 'Playing…' : 'Play Target'}
        </button>
        <button
          type="button"
          data-session-submit
          onClick={() => onResponse({ type: 'adjust-match', params: { [control.key]: value } })}
          disabled={!!feedback}
          className="px-6 py-3 bg-sky-500 hover:bg-sky-600 text-slate-950 font-semibold rounded-lg disabled:opacity-50"
        >
          Submit Match
        </button>
      </div>
      {feedback && (
        <p className="text-center text-sm text-slate-400">
          Target {control.label.toLowerCase()} was {targetValue.toFixed(1)}
          {control.unit} · {target.description}
        </p>
      )}
    </div>
  );
}

function SpatialAdjustMatchPanel({
  exercise,
  audioContext,
  playBuffer,
  isPlaying,
  feedback,
  onResponse,
}: ExercisePanelProps) {
  const [values, setValues] = useState<SpatialAdjustValues>({ ...DEFAULT_SPATIAL_ADJUST_VALUES });
  const target = exercise.metadata.perceptualParams as unknown as SpatialAdjustValues;

  useEffect(() => {
    setValues({ ...DEFAULT_SPATIAL_ADJUST_VALUES });
  }, [exercise.id]);

  const update = (key: keyof SpatialAdjustValues, value: number) => {
    setValues((previous) => ({ ...previous, [key]: value }));
  };

  const playUserMatch = () => {
    if (!audioContext) return;
    const spec = createSpatialAdjustMatchSpec(exercise, values);
    playBuffer('A', renderAudioBuffer(audioContext, spec).buffer);
  };

  return (
    <div className="space-y-6">
      <p className="text-slate-400 text-center text-sm">
        Play the target, then adjust the stereo field and play your match. Delay sign selects the
        delayed channel.
      </p>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-slate-950/40 border border-slate-800 rounded-lg p-4">
          <ParameterKnob
            label="Pan"
            value={values.pan}
            min={-1}
            max={1}
            step={0.01}
            unit=""
            onChange={(value) => update('pan', value)}
            disabled={!!feedback}
          />
        </div>
        <div className="bg-slate-950/40 border border-slate-800 rounded-lg p-4">
          <ParameterKnob
            label="Stereo Width"
            value={values.width}
            min={0}
            max={1}
            step={0.01}
            unit=""
            onChange={(value) => update('width', value)}
            disabled={!!feedback}
          />
        </div>
        <div className="bg-slate-950/40 border border-slate-800 rounded-lg p-4">
          <ParameterKnob
            label="Correlation"
            value={values.correlation}
            min={-1}
            max={1}
            step={0.01}
            unit=""
            onChange={(value) => update('correlation', value)}
            disabled={!!feedback}
          />
        </div>
        <div className="bg-slate-950/40 border border-slate-800 rounded-lg p-4">
          <ParameterKnob
            label="Inter-channel Delay"
            value={values.delay}
            min={-5}
            max={5}
            step={0.1}
            unit=" ms"
            onChange={(value) => update('delay', value)}
            disabled={!!feedback}
          />
        </div>
      </div>
      <div className="flex flex-wrap justify-center gap-4">
        <button
          type="button"
          onClick={playUserMatch}
          disabled={isPlaying !== null || !audioContext}
          className="px-6 py-3 bg-slate-800 hover:bg-slate-700 rounded-lg font-medium flex items-center gap-2 disabled:opacity-50"
        >
          <Volume2 className="h-4 w-4" />{' '}
          {isPlaying === 'A' ? 'Playing…' : 'Play Your Spatial Match'}
        </button>
        <button
          type="button"
          onClick={() => playBuffer('B')}
          disabled={isPlaying !== null}
          className="px-6 py-3 bg-slate-800 hover:bg-slate-700 rounded-lg font-medium flex items-center gap-2 disabled:opacity-50"
        >
          <Volume2 className="h-4 w-4" /> {isPlaying === 'B' ? 'Playing…' : 'Play Target'}
        </button>
        <button
          type="button"
          data-session-submit
          onClick={() => onResponse({ type: 'adjust-match', params: { ...values } })}
          disabled={!!feedback}
          className="px-6 py-3 bg-sky-500 hover:bg-sky-600 text-slate-950 font-semibold rounded-lg disabled:opacity-50"
        >
          Submit Match
        </button>
      </div>
      {feedback && (
        <p className="text-center text-sm text-slate-400">
          Target was pan {target.pan.toFixed(2)}, width {target.width.toFixed(2)}, correlation{' '}
          {target.correlation.toFixed(2)}, delay {target.delay.toFixed(1)} ms
        </p>
      )}
    </div>
  );
}

function DynamicsAdjustMatchPanel({
  exercise,
  audioContext,
  playBuffer,
  isPlaying,
  feedback,
  onResponse,
}: ExercisePanelProps) {
  const [values, setValues] = useState<DynamicsAdjustValues>({ ...DEFAULT_DYNAMICS_ADJUST_VALUES });
  const target = exercise.metadata.perceptualParams as unknown as DynamicsAdjustValues;

  useEffect(() => {
    setValues({ ...DEFAULT_DYNAMICS_ADJUST_VALUES });
  }, [exercise.id]);

  const update = (key: keyof DynamicsAdjustValues, value: number) => {
    setValues((previous) => ({ ...previous, [key]: value }));
  };

  const playUserMatch = () => {
    if (!audioContext) return;
    const spec = createDynamicsAdjustMatchSpec(exercise, values);
    playBuffer('A', renderAudioBuffer(audioContext, spec).buffer);
  };

  return (
    <div className="space-y-6">
      <p className="text-slate-400 text-center text-sm">
        Play the target, then adjust all four dynamics controls and play your match.
      </p>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-slate-950/40 border border-slate-800 rounded-lg p-4">
          <ParameterKnob
            label="Threshold"
            value={values.threshold}
            min={-35}
            max={-20}
            step={0.1}
            unit=" dB"
            onChange={(value) => update('threshold', value)}
            disabled={!!feedback}
          />
        </div>
        <div className="bg-slate-950/40 border border-slate-800 rounded-lg p-4">
          <ParameterKnob
            label="Ratio"
            value={values.ratio}
            min={2}
            max={15}
            step={0.1}
            unit=":1"
            onChange={(value) => update('ratio', value)}
            disabled={!!feedback}
          />
        </div>
        <div className="bg-slate-950/40 border border-slate-800 rounded-lg p-4">
          <ParameterKnob
            label="Attack"
            value={values.attack}
            min={1}
            max={60}
            step={0.1}
            unit=" ms"
            onChange={(value) => update('attack', value)}
            disabled={!!feedback}
          />
        </div>
        <div className="bg-slate-950/40 border border-slate-800 rounded-lg p-4">
          <ParameterKnob
            label="Release"
            value={values.release}
            min={50}
            max={1250}
            step={1}
            unit=" ms"
            onChange={(value) => update('release', value)}
            disabled={!!feedback}
          />
        </div>
      </div>
      <div className="flex flex-wrap justify-center gap-4">
        <button
          type="button"
          onClick={playUserMatch}
          disabled={isPlaying !== null || !audioContext}
          className="px-6 py-3 bg-slate-800 hover:bg-slate-700 rounded-lg font-medium flex items-center gap-2 disabled:opacity-50"
        >
          <Volume2 className="h-4 w-4" /> {isPlaying === 'A' ? 'Playing…' : 'Play Your Dynamics'}
        </button>
        <button
          type="button"
          onClick={() => playBuffer('B')}
          disabled={isPlaying !== null}
          className="px-6 py-3 bg-slate-800 hover:bg-slate-700 rounded-lg font-medium flex items-center gap-2 disabled:opacity-50"
        >
          <Volume2 className="h-4 w-4" /> {isPlaying === 'B' ? 'Playing…' : 'Play Target'}
        </button>
        <button
          type="button"
          data-session-submit
          onClick={() => onResponse({ type: 'adjust-match', params: { ...values } })}
          disabled={!!feedback}
          className="px-6 py-3 bg-sky-500 hover:bg-sky-600 text-slate-950 font-semibold rounded-lg disabled:opacity-50"
        >
          Submit Match
        </button>
      </div>
      {feedback && (
        <p className="text-center text-sm text-slate-400">
          Target was {target.threshold.toFixed(1)} dB, {target.ratio.toFixed(1)}:1, attack{' '}
          {target.attack.toFixed(1)} ms, release {target.release.toFixed(1)} ms
        </p>
      )}
    </div>
  );
}

// ============================================================================
// EQ Adjust & Match panel
// ============================================================================

function createDefaultAdjustBands(): EQAdjustBand[] {
  return [
    { freq: 120, gain: 0, q: 1, filterType: 'peaking' },
    { freq: 1200, gain: 0, q: 1, filterType: 'peaking' },
    { freq: 8000, gain: 0, q: 1, filterType: 'peaking' },
  ];
}

function AdjustMatchPanel({
  exercise,
  audioContext,
  playBuffer,
  isPlaying,
  feedback,
  onResponse,
}: ExercisePanelProps) {
  const [bands, setBands] = useState<EQAdjustBand[]>(createDefaultAdjustBands);
  const target = exercise.metadata.perceptualParams as {
    gainDb?: number;
    centerFreq?: number;
    q?: number;
    filterType?: string;
  };

  useEffect(() => {
    setBands(createDefaultAdjustBands());
  }, [exercise.id]);

  const updateBand = (index: number, updates: Partial<EQAdjustBand>) => {
    setBands((prev) => prev.map((band, i) => (i === index ? { ...band, ...updates } : band)));
  };

  const playUserMatch = () => {
    if (!audioContext) return;
    const reference = exercise.reference;
    const spec = createAdjustMatchSpec(reference, bands);
    playBuffer('A', renderAudioBuffer(audioContext, spec).buffer);
  };

  return (
    <div className="space-y-6">
      <p className="text-slate-400 text-center text-sm">
        Play the target, then adjust your three-band EQ and play your match. Unused bands should
        stay neutral.
      </p>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {bands.map((band, index) => (
          <div
            key={index}
            className="bg-slate-950/40 border border-slate-800 rounded-lg p-4 space-y-4"
          >
            <h3 className="text-sm font-semibold text-slate-300">Band {index + 1}</h3>
            <div>
              <label
                htmlFor={`band-${index + 1}-filter`}
                className="block text-xs text-slate-500 mb-2"
              >
                Band {index + 1} Filter
              </label>
              <select
                id={`band-${index + 1}-filter`}
                aria-label={`Band ${index + 1} Filter`}
                value={band.filterType ?? 'peaking'}
                onChange={(event) =>
                  updateBand(index, {
                    filterType: event.target.value as EQAdjustBand['filterType'],
                  })
                }
                disabled={!!feedback}
                className="input w-full"
              >
                <option value="peaking">Peaking</option>
                <option value="lowshelf">Low Shelf</option>
                <option value="highshelf">High Shelf</option>
              </select>
            </div>
            <ParameterKnob
              label={`Band ${index + 1} Frequency`}
              value={band.freq}
              min={20}
              max={20000}
              step={10}
              unit=" Hz"
              onChange={(freq) => updateBand(index, { freq })}
              disabled={!!feedback}
              log
            />
            <ParameterKnob
              label={`Band ${index + 1} Gain`}
              value={band.gain}
              min={-12}
              max={12}
              step={0.5}
              unit=" dB"
              onChange={(gain) => updateBand(index, { gain })}
              disabled={!!feedback}
            />
            <ParameterKnob
              label={`Band ${index + 1} Q`}
              value={band.q}
              min={0.5}
              max={10.5}
              step={0.1}
              unit=""
              onChange={(q) => updateBand(index, { q })}
              disabled={!!feedback}
            />
          </div>
        ))}
      </div>
      <div className="flex flex-wrap justify-center gap-4">
        <button
          type="button"
          onClick={playUserMatch}
          disabled={isPlaying !== null || !audioContext}
          className="px-6 py-3 bg-slate-800 hover:bg-slate-700 rounded-lg font-medium flex items-center gap-2 disabled:opacity-50"
        >
          <Volume2 className="h-4 w-4" /> {isPlaying === 'A' ? 'Playing…' : 'Play Your EQ'}
        </button>
        <button
          type="button"
          onClick={() => playBuffer('B')}
          disabled={isPlaying !== null}
          className="px-6 py-3 bg-slate-800 hover:bg-slate-700 rounded-lg font-medium flex items-center gap-2 disabled:opacity-50"
        >
          <Volume2 className="h-4 w-4" /> {isPlaying === 'B' ? 'Playing…' : 'Play Target'}
        </button>
        <button
          type="button"
          data-session-submit
          onClick={() =>
            onResponse({ type: 'adjust-match', params: adjustBandsToResponseParams(bands) })
          }
          disabled={!!feedback}
          className="px-6 py-3 bg-sky-500 hover:bg-sky-600 text-slate-950 font-semibold rounded-lg disabled:opacity-50"
        >
          Submit Match
        </button>
      </div>
      {feedback && (
        <p className="text-center text-sm text-slate-400">
          Target was {target.filterType ?? 'peaking'}: {target.gainDb?.toFixed(1)} dB @{' '}
          {target.centerFreq} Hz, Q {target.q?.toFixed(1)}
        </p>
      )}
    </div>
  );
}
