import { useRef, useState, useCallback, useEffect, useLayoutEffect } from 'react';
import { useAudioContext } from '../app/providers/AudioProvider';
import { useNavigate } from 'react-router-dom';
import {
  Brain,
  Headphones,
  BarChart2,
  Target,
  Loader2,
  CheckCircle,
  AlertCircle,
  Play,
  Volume2,
  Info,
  AudioWaveform,
  Mic2,
  Layers,
} from 'lucide-react';
import { useUser } from '../app/providers/UserProvider';
import { useCalibration } from '../app/providers/CalibrationProvider';
import { clsx } from 'clsx';
import {
  DiagnosticBattery,
  DOMAIN_SPEC,
  getDomainSpec,
  getReferenceInterval,
  describeThreshold,
  MODULE_DISPLAY_NAMES,
  diagnosticIntervals,
  type DiagnosticExercise,
  type DiagnosticInterval,
} from '@/diagnostic';
import type { DiagnosticDomain, DiagnosticResult } from '@/audio/types';
import {
  DIAGNOSTIC_EXAMPLE_SEED,
  renderDiagnosticExercise,
  renderDiagnosticReference,
} from '@/diagnostic/audio';
import { audioContextManager, startAudioBufferSource } from '@/audio/graph/audio-context';
import { AudioVisualizer } from '../components/audio/AudioVisualizer';
import { LevelMeters } from '../components/audio/LevelMeters';
import { SpatialVisualizer } from '../components/audio/SpatialVisualizer';

const DOMAIN_ICONS: Record<string, typeof BarChart2> = {
  frequency: BarChart2,
  dynamics: BarChart2,
  spatial: Headphones,
  temporal: Headphones,
  spectral: BarChart2,
  level: Target,
  pitch: Headphones,
  'timbre-discrimination': AudioWaveform,
  'source-identification': Mic2,
  mix: Layers,
};

const DOMAIN_COLORS: Record<string, string> = {
  frequency: 'sky',
  dynamics: 'emerald',
  spatial: 'violet',
  temporal: 'amber',
  spectral: 'rose',
  level: 'orange',
  pitch: 'indigo',
  'timbre-discrimination': 'cyan',
  'source-identification': 'violet',
  mix: 'amber',
};

type PlaybackTarget = DiagnosticInterval | 'reference';

interface Feedback {
  correct: boolean;
  answer: DiagnosticInterval;
  selected: DiagnosticInterval;
  difficulty: number;
  summary: string;
}

export function Diagnostic() {
  const navigate = useNavigate();
  const { audioContext } = useAudioContext();
  const { user, setDiagnosticResult, recordTrial } = useUser();
  const { activeProfile } = useCalibration();

  const batteryRef = useRef<DiagnosticBattery | null>(null);
  if (!batteryRef.current) {
    batteryRef.current = new DiagnosticBattery({
      userId: user?.id ?? 'anonymous',
      calibrationProfileId: activeProfile?.id ?? '',
      seedBase: Date.now() % 100000,
    });
  }
  const battery = batteryRef.current;

  const [, setTick] = useState(0);
  const rerender = useCallback(() => setTick((t) => t + 1), []);

  const [exercise, setExercise] = useState<DiagnosticExercise | null>(null);
  const [buffers, setBuffers] = useState<Partial<Record<DiagnosticInterval, AudioBuffer>>>({});
  const [playingTarget, setPlayingTarget] = useState<PlaybackTarget | null>(null);
  const [selectedInterval, setSelectedInterval] = useState<DiagnosticInterval>('A');
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [phase, setPhase] = useState<
    'idle' | 'domainIntro' | 'practice' | 'running' | 'domainDone' | 'complete'
  >(user?.diagnosticResult ? 'complete' : 'idle');
  const [result, setResult] = useState<DiagnosticResult | null>(user?.diagnosticResult ?? null);
  const [lastEstimate, setLastEstimate] =
    useState<ReturnType<DiagnosticBattery['getEstimate']>>(null);
  const [completedDomain, setCompletedDomain] = useState<DiagnosticDomain | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const advanceTimerRef = useRef<number | null>(null);
  const activeSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const introRefBuffersRef = useRef<Partial<Record<DiagnosticDomain, AudioBuffer>>>({});
  const introRefContextRef = useRef<AudioContext | null>(null);
  const firstPlayButtonRef = useRef<HTMLButtonElement | null>(null);
  const nextTrialButtonRef = useRef<HTMLButtonElement | null>(null);
  const domainDoneHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const introHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const resultsHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const completedDomainRef = useRef<DiagnosticDomain | null>(null);
  const lastTrialAnnouncementRef = useRef('');

  const progress = battery.progress();
  const currentDomain = battery.currentDomain();
  const cardDomain = phase === 'domainDone' ? completedDomain : currentDomain;
  const currentSpec = cardDomain ? getDomainSpec(cardDomain) : null;
  const trialReferenceInterval = exercise ? getReferenceInterval(exercise) : null;
  const trialReferenceBuffer =
    trialReferenceInterval !== null ? buffers[trialReferenceInterval] : undefined;
  const activeVisualBuffer =
    playingTarget === 'reference'
      ? (trialReferenceBuffer ?? null)
      : playingTarget
        ? (buffers[playingTarget] ?? null)
        : null;

  const stopPlayback = useCallback(() => {
    const source = activeSourceRef.current;
    if (source) {
      source.onended = null;
      source.stop();
      source.disconnect();
      activeSourceRef.current = null;
    }
    setPlayingTarget(null);
  }, []);

  const prepareExercise = useCallback(
    (next: DiagnosticExercise) => {
      stopPlayback();
      setExercise(next);
      setBuffers(audioContext ? renderDiagnosticExercise(audioContext, next) : {});
      setSelectedInterval(next.interactionMode === 'ab' ? 'A' : '1');
      setFeedback(null);
    },
    [audioContext, stopPlayback]
  );

  const playBuffer = useCallback(
    (buffer: AudioBuffer | undefined, target: PlaybackTarget) => {
      const calibratedOutput = audioContextManager.getPlaybackNode();
      if (!buffer || !audioContext || playingTarget) return;
      if (!calibratedOutput) {
        setAnnouncement('Audio output is unavailable. Restore the audio engine before answering.');
        return;
      }
      const source = audioContext.createBufferSource();
      source.buffer = buffer;
      source.connect(calibratedOutput);
      source.onended = () => {
        if (activeSourceRef.current === source) {
          activeSourceRef.current = null;
          setPlayingTarget(null);
        }
        source.disconnect();
      };
      activeSourceRef.current = source;
      setPlayingTarget(target);
      void startAudioBufferSource(audioContext, source).catch((error: unknown) => {
        activeSourceRef.current = null;
        setPlayingTarget(null);
        source.disconnect();
        setAnnouncement(
          error instanceof Error
            ? `Audio playback could not start: ${error.message}`
            : 'Audio playback could not start. Try again.'
        );
      });
    },
    [audioContext, playingTarget]
  );

  const playInterval = useCallback(
    (label: DiagnosticInterval) => {
      playBuffer(buffers[label], label);
    },
    [buffers, playBuffer]
  );

  const playTrialReference = useCallback(() => {
    playBuffer(trialReferenceBuffer, 'reference');
  }, [playBuffer, trialReferenceBuffer]);

  const playIntroReference = useCallback(() => {
    if (!currentDomain || !audioContext) return;
    if (introRefContextRef.current !== audioContext) {
      introRefBuffersRef.current = {};
      introRefContextRef.current = audioContext;
    }
    let buffer = introRefBuffersRef.current[currentDomain];
    if (!buffer) {
      buffer = renderDiagnosticReference(audioContext, currentDomain, DIAGNOSTIC_EXAMPLE_SEED);
      introRefBuffersRef.current[currentDomain] = buffer;
    }
    playBuffer(buffer, 'reference');
  }, [audioContext, currentDomain, playBuffer]);

  const startDomain = () => {
    if (!currentDomain) return;
    battery.startDomain(currentDomain);
    prepareExercise(battery.nextExercise());
    setPhase('running');
    rerender();
  };

  // The example trial is a teaching aid (issue #21): it renders like a scored
  // trial but never calls the battery, so the adaptive staircase and the
  // serialized battery state stay untouched.
  const startPractice = () => {
    if (!currentDomain) return;
    const spec = getDomainSpec(currentDomain);
    // Fixed easy level and stable seed so the example stays consistent.
    prepareExercise(spec.generateExercise(0.15, DIAGNOSTIC_EXAMPLE_SEED));
    setPhase('practice');
    setAnnouncement(`Example trial for ${spec.name}. This example is not scored.`);
    rerender();
  };

  const handleNext = useCallback(() => {
    advanceTimerRef.current = null;
    stopPlayback();
    if (battery.isComplete()) {
      const diagnosticResult = battery.buildResult();
      setResult(diagnosticResult);
      setDiagnosticResult(diagnosticResult);
      setPhase('complete');
      setAnnouncement(
        `${lastTrialAnnouncementRef.current} Diagnostic complete. Your measured thresholds and recommended training path are ready.`
      );
      rerender();
      return;
    }
    const next = battery.currentDomain();
    if (!next) return;
    // Land on the domain's intro screen; its scored trials start only after
    // the user has read the instructions (and optionally tried an example).
    const previousName = completedDomainRef.current
      ? getDomainSpec(completedDomainRef.current).name
      : 'Previous domain';
    setAnnouncement(
      `${lastTrialAnnouncementRef.current} ${previousName} complete. Up next: ${getDomainSpec(next).name}. ${battery.progress().completed} of ${battery.progress().total} domains complete.`
    );
    setCompletedDomain(null);
    setPhase('domainIntro');
    rerender();
  }, [battery, rerender, setDiagnosticResult, stopPlayback]);

  const handleAnswer = useCallback(
    (answer: DiagnosticInterval) => {
      if (!exercise || !currentDomain || feedback) return;
      const spec = getDomainSpec(currentDomain);
      const response =
        spec.interactionMode === 'ab'
          ? { type: 'ab-choice' as const, choice: answer as 'A' | 'B' }
          : spec.interactionMode === 'afc4'
            ? { type: 'multiple-choice' as const, index: Number(answer) - 1 }
            : { type: 'forced-choice' as const, interval: Number(answer) };

      const result = battery.submitResponse(response);
      const summary = spec.ui.formatAnswerSummary(exercise);
      setFeedback({
        correct: result.correct,
        answer: exercise.correctAnswer,
        selected: answer,
        difficulty: exercise.level,
        summary,
      });
      const optionLabel = exercise.options
        ? ` (${exercise.options[Number(exercise.correctAnswer) - 1]})`
        : '';
      const trialAnnouncement = `${result.correct ? 'Correct!' : 'Incorrect.'} The correct answer was ${exercise.correctAnswer}${optionLabel}. Difficulty ${Math.round(exercise.level * 100)} percent.`;
      lastTrialAnnouncementRef.current = trialAnnouncement;
      setAnnouncement(trialAnnouncement);

      void recordTrial({
        moduleId: result.trial.moduleId,
        seed: result.trial.seed,
        difficulty: result.trial.difficulty,
        response: result.trial.response,
        correct: result.trial.correct,
        reactionTime: result.trial.reactionTime,
        difficultyLevel: result.trial.difficultyLevel,
      }).catch(console.error);

      rerender();

      if (result.domainComplete) {
        setLastEstimate(result.estimate);
        completedDomainRef.current = currentDomain;
        setCompletedDomain(currentDomain);
        setPhase('domainDone');
        setExercise(null);
        setAnnouncement(
          `${trialAnnouncement} ${spec.name} complete. ${battery.progress().completed} of ${battery.progress().total} domains complete. ${battery.isComplete() ? 'Preparing your results.' : 'Loading the next domain.'}`
        );
        advanceTimerRef.current = window.setTimeout(handleNext, 350);
      }
    },
    [battery, currentDomain, exercise, feedback, handleNext, recordTrial, rerender]
  );

  // Example trial: same answer flow, but scored locally with the spec's own
  // validator and never submitted to the battery — the staircase, trial
  // history and serialization are untouched (issue #21).
  const handlePracticeAnswer = useCallback(
    (answer: DiagnosticInterval) => {
      if (!exercise || !currentDomain || feedback) return;
      const spec = getDomainSpec(currentDomain);
      const response =
        spec.interactionMode === 'ab'
          ? { type: 'ab-choice' as const, choice: answer as 'A' | 'B' }
          : spec.interactionMode === 'afc4'
            ? { type: 'multiple-choice' as const, index: Number(answer) - 1 }
            : { type: 'forced-choice' as const, interval: Number(answer) };
      const correct = spec.checkResponse(exercise, response);
      const summary = spec.ui.formatAnswerSummary(exercise);
      setFeedback({
        correct,
        answer: exercise.correctAnswer,
        selected: answer,
        difficulty: exercise.level,
        summary,
      });
      const optionLabel = exercise.options
        ? ` (${exercise.options[Number(exercise.correctAnswer) - 1]})`
        : '';
      setAnnouncement(
        `${correct ? 'Correct!' : 'Incorrect.'} The correct answer was ${exercise.correctAnswer}${optionLabel}. This example is not scored.`
      );
      rerender();
    },
    [exercise, currentDomain, feedback, rerender, setAnnouncement]
  );

  useEffect(() => {
    if ((phase !== 'running' && phase !== 'practice') || !exercise || feedback || !currentSpec)
      return;
    const labels = diagnosticIntervals(currentSpec.interactionMode);
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target?.matches('input:not([type="radio"]), textarea, select, [contenteditable="true"]')
      ) {
        return;
      }

      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
        // Arrows navigate the answer radios without answering; radios would
        // otherwise move their native checked option as a side effect.
        event.preventDefault();
        const direction = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1;
        const currentIndex = Math.max(0, labels.indexOf(selectedInterval));
        const nextIndex = Math.min(labels.length - 1, Math.max(0, currentIndex + direction));
        const nextLabel = labels[nextIndex];
        setSelectedInterval(nextLabel);
        document
          .querySelector<HTMLInputElement>(`[data-diagnostic-choice="${nextLabel}"]`)
          ?.focus();
        return;
      }

      const lowerKey = event.key.toLowerCase();
      if (lowerKey === 'r') {
        if (currentSpec.referenceMode === 'fixed-a') {
          event.preventDefault();
          playInterval('A');
          return;
        }
        if (currentSpec.referenceMode === 'none') {
          event.preventDefault();
          playInterval('1');
          return;
        }
        if (currentSpec.interactionMode === 'ab') {
          event.preventDefault();
          playTrialReference();
          return;
        }
      }
      const directIndex =
        currentSpec.interactionMode === 'ab'
          ? ['a', 'b'].indexOf(lowerKey)
          : currentSpec.interactionMode === 'afc4'
            ? ['1', '2', '3', '4'].indexOf(lowerKey) >= 0
              ? ['1', '2', '3', '4'].indexOf(lowerKey)
              : ['a', 'b', 'c', 'd'].indexOf(lowerKey)
            : ['1', '2', '3'].indexOf(lowerKey) >= 0
              ? ['1', '2', '3'].indexOf(lowerKey)
              : ['a', 'b', 'c'].indexOf(lowerKey);
      if (directIndex >= 0) {
        event.preventDefault();
        setSelectedInterval(labels[directIndex]);
        if (phase === 'practice') handlePracticeAnswer(labels[directIndex]);
        else handleAnswer(labels[directIndex]);
        return;
      }

      // Buttons and the answer radios implement their own activation; radios'
      // native Space toggle is redundant because the checked state already
      // follows selection. The global Space/Enter shortcut plays the selected
      // interval when focus is elsewhere on the page.
      if (target?.closest('button')) return;
      if (event.key === ' ' || event.key === 'Enter') {
        event.preventDefault();
        playInterval(currentSpec.referenceMode === 'none' ? '1' : selectedInterval);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    phase,
    exercise,
    feedback,
    currentSpec,
    selectedInterval,
    handleAnswer,
    handlePracticeAnswer,
    playInterval,
    playTrialReference,
  ]);

  useLayoutEffect(() => {
    if (phase === 'complete' && result) {
      resultsHeadingRef.current?.focus();
    } else if (phase === 'domainDone') {
      domainDoneHeadingRef.current?.focus();
    } else if (phase === 'domainIntro') {
      introHeadingRef.current?.focus();
    } else if ((phase === 'running' || phase === 'practice') && feedback) {
      nextTrialButtonRef.current?.focus();
    } else if ((phase === 'running' || phase === 'practice') && exercise) {
      firstPlayButtonRef.current?.focus();
    }
  }, [exercise, feedback, phase, result]);

  useEffect(
    () => () => {
      if (advanceTimerRef.current !== null) window.clearTimeout(advanceTimerRef.current);
      stopPlayback();
    },
    [stopPlayback]
  );

  const handleFinish = () => {
    navigate('/');
  };

  // ========================================================================
  // Results screen
  // ========================================================================
  if (phase === 'complete' && result) {
    return (
      <div className="max-w-3xl mx-auto py-12 px-4">
        <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">
          {announcement}
        </p>
        <div className="text-center mb-10">
          <div className="h-20 w-20 mx-auto mb-6 bg-emerald-900/30 rounded-full flex items-center justify-center">
            <CheckCircle className="h-10 w-10 text-emerald-400" />
          </div>
          <h1 ref={resultsHeadingRef} tabIndex={-1} className="text-3xl font-bold mb-4">
            Diagnostic Complete
          </h1>
          <p className="text-slate-400 max-w-md mx-auto">
            Your personalized training path has been created. We measured your threshold in all{' '}
            {progress.total} domains and ranked the modules that will help you improve fastest.
          </p>
        </div>

        {/* Thresholds */}
        <div className="bg-slate-900/50 border border-slate-800 rounded-xl p-6 mb-6">
          <h2 className="text-lg font-semibold mb-4 flex items-center gap-2">
            <BarChart2 className="h-5 w-5 text-sky-400" /> Measured Thresholds
          </h2>
          <ul className="space-y-4">
            {Object.entries(result.thresholds).map(([domain, est]) => {
              const spec = DOMAIN_SPEC[domain as DiagnosticDomain];
              if (!spec) {
                const legacyName =
                  domain === 'timbre'
                    ? 'Timbre & Source Identification (legacy)'
                    : `${domain} (legacy)`;
                return (
                  <li
                    key={domain}
                    className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 text-sm"
                  >
                    <span className="text-slate-400">{legacyName}</span>
                    <span className="font-mono text-slate-300 sm:text-right">
                      {Math.round(est.value * 100)}%
                      <span className="block text-xs text-slate-500">
                        {est.trials} trials · {Math.round(est.confidence * 100)}% confidence ·
                        retake diagnostic to update
                      </span>
                    </span>
                  </li>
                );
              }
              const physical = spec.levelToPhysical(est.value);
              const margin = 1.96 * est.standardError;
              const interval = [
                spec.levelToPhysical(Math.max(0, est.value - margin)).value,
                spec.levelToPhysical(Math.min(1, est.value + margin)).value,
              ].sort((a, b) => a - b);
              return (
                <li
                  key={domain}
                  className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 text-sm"
                >
                  <span className="text-slate-300">{spec.name}</span>
                  <span className="font-mono text-slate-100 sm:text-right">
                    {physical.value} {physical.unit}
                    <span className="block text-xs text-slate-500">
                      95% CI [{interval[0]} {physical.unit}, {interval[1]} {physical.unit}] ·{' '}
                      {est.trials} trials · {Math.round(est.confidence * 100)}% confidence
                    </span>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>

        {/* Recommendations */}
        <div className="bg-slate-900/50 border border-slate-800 rounded-xl p-6 mb-6">
          <h2 className="text-lg font-semibold mb-4 flex items-center gap-2">
            <Target className="h-5 w-5 text-sky-400" /> Recommended Training Path
          </h2>
          <div className="space-y-3">
            {result.recommendedModules.map((rec) => (
              <div
                key={rec.moduleId}
                className="flex items-start gap-3 p-3 bg-slate-950/50 border border-slate-800 rounded-lg"
              >
                <span className="h-6 w-6 flex-shrink-0 rounded-full bg-sky-500 text-slate-950 text-xs font-bold flex items-center justify-center">
                  {rec.priority}
                </span>
                <div>
                  <p className="font-medium text-slate-100">
                    {MODULE_DISPLAY_NAMES[rec.moduleId] ?? rec.moduleId}
                  </p>
                  <p className="text-xs text-slate-400">{rec.reason}</p>
                  <p className="text-xs text-sky-400 mt-1">
                    ~{rec.estimatedSessionsToImprove} sessions to target
                  </p>
                </div>
              </div>
            ))}
          </div>
          <p className="text-xs text-slate-500 mt-4">
            Estimated introductory workload: ~{result.estimatedSessionTime} minutes
          </p>
        </div>

        <div className="text-center">
          <button
            onClick={handleFinish}
            className="px-8 py-3 bg-sky-500 hover:bg-sky-600 text-slate-950 font-semibold rounded-lg transition-colors inline-flex items-center gap-2"
          >
            View Dashboard
            <Target className="h-5 w-5" />
          </button>
        </div>
      </div>
    );
  }

  // ========================================================================
  // Battery UI
  // ========================================================================
  return (
    <div className="max-w-3xl mx-auto py-8 px-4">
      <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {announcement}
      </p>
      {/* Header */}
      <div className="mb-8 text-center">
        <div className="h-16 w-16 mx-auto mb-4 bg-sky-900/30 rounded-2xl flex items-center justify-center">
          <Brain className="h-8 w-8 text-sky-400" />
        </div>
        <h1 className="text-3xl font-bold">Diagnostic Assessment</h1>
        <p className="text-slate-400 mt-1">
          {progress.total} adaptive domain tests · results shape your personalized training path
        </p>
      </div>

      {/* Progress */}
      <div className="mb-8">
        <div className="flex justify-between text-sm mb-2">
          <span className="font-medium">
            {progress.completed} of {progress.total} domains complete
          </span>
          <span className="text-slate-400">{progress.percent}%</span>
        </div>
        <div
          role="progressbar"
          aria-label="Diagnostic progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress.percent}
          aria-valuetext={`${progress.completed} of ${progress.total} domains complete`}
          className="h-3 bg-slate-800 rounded-full overflow-hidden"
        >
          <div
            className="h-full bg-sky-500 transition-all duration-500"
            style={{ width: `${progress.percent}%` }}
          />
        </div>
      </div>

      {/* Current module card */}
      {currentSpec && phase !== 'idle' && (
        <div className="bg-slate-900/50 border border-sky-900/50 rounded-xl p-6 lg:p-8 mb-8">
          <div className="flex items-center justify-between mb-6">
            <div>
              <h2 className="text-2xl font-bold">{currentSpec.name}</h2>
              <p className="text-slate-400 text-sm">{currentSpec.description}</p>
            </div>
            <span className="text-sm text-slate-500 font-mono">
              {battery.getHistory(cardDomain!).length}/{currentSpec.maxTrials} trials
            </span>
          </div>

          {/* Per-domain intro: plain-terms instructions plus an optional,
              unscored example trial (issue #21). */}
          {phase === 'domainIntro' && (
            <div className="space-y-5">
              <h3
                ref={introHeadingRef}
                tabIndex={-1}
                className="text-lg font-semibold text-sky-300"
              >
                Before you start: how this test works
              </h3>
              <div className="grid gap-4 sm:grid-cols-2 text-sm">
                <div className="rounded-lg border border-slate-800 bg-slate-950/40 p-4">
                  <h4 className="font-semibold text-slate-200 mb-1">What you hear</h4>
                  <p className="text-slate-400">{currentSpec.intro.whatYouHear}</p>
                </div>
                <div className="rounded-lg border border-slate-800 bg-slate-950/40 p-4">
                  <h4 className="font-semibold text-slate-200 mb-1">What changes</h4>
                  <p className="text-slate-400">{currentSpec.intro.whatChanges}</p>
                </div>
                <div className="rounded-lg border border-slate-800 bg-slate-950/40 p-4">
                  <h4 className="font-semibold text-slate-200 mb-1">What to listen for</h4>
                  <p className="text-slate-400">{currentSpec.intro.listenFor}</p>
                </div>
                <div className="rounded-lg border border-slate-800 bg-slate-950/40 p-4">
                  <h4 className="font-semibold text-slate-200 mb-1">How to answer</h4>
                  <p className="text-slate-400">{currentSpec.intro.howToAnswer}</p>
                </div>
              </div>
              <div
                role="region"
                aria-label={
                  currentSpec.referenceMode === 'none'
                    ? 'Example source preview'
                    : 'Reference sound preview'
                }
                className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 rounded-lg border border-sky-900/50 bg-sky-900/20 p-4 text-sm"
              >
                <div className="space-y-1">
                  <h4 className="font-semibold text-sky-300 flex items-center gap-2">
                    <Volume2 className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
                    {currentSpec.referenceMode === 'none' ? 'Example source' : 'Reference sound'}
                  </h4>
                  <p className="text-slate-300">{currentSpec.intro.referenceSound}</p>
                  <p className="text-xs text-slate-400">
                    {currentSpec.referenceMode === 'none'
                      ? 'Listen to an example source before starting so you know what to expect.'
                      : 'Listen to the unchanged reference before starting so you know what to compare against.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={playIntroReference}
                  disabled={!audioContext || playingTarget !== null}
                  className="shrink-0 py-2 px-4 bg-sky-950 hover:bg-sky-900 border border-sky-700 text-sky-200 disabled:opacity-50 rounded-lg text-sm font-medium transition-colors"
                >
                  <Volume2 className="inline h-4 w-4 mr-2" aria-hidden="true" />
                  {currentSpec.referenceMode === 'none'
                    ? playingTarget === 'reference'
                      ? 'Playing Example'
                      : 'Play Example Source'
                    : playingTarget === 'reference'
                      ? 'Playing Reference'
                      : 'Play Reference Sound'}
                </button>
              </div>
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={startPractice}
                    className="shrink-0 whitespace-nowrap px-5 py-2 bg-sky-500 hover:bg-sky-600 text-slate-950 font-semibold rounded-lg text-sm"
                  >
                    Try an example
                  </button>
                  <button
                    type="button"
                    onClick={startDomain}
                    className="shrink-0 whitespace-nowrap px-5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 font-medium rounded-lg text-sm"
                  >
                    Skip to scored trials
                  </button>
                </div>
                <p className="text-xs text-slate-500">
                  The example walks you through one trial at an easy difficulty and reveals the
                  correct answer with an explanation. It never counts toward your score.
                </p>
              </div>
            </div>
          )}

          {(phase === 'running' || phase === 'practice') && exercise && (
            <div className="space-y-6">
              <p className="text-sm text-slate-400 flex items-center gap-2">
                <Play className="h-4 w-4" aria-hidden="true" />
                {phase === 'practice' ? 'Example — not scored. ' : ''}
                {currentSpec.ui.trialPrompt}
              </p>
              {currentSpec.interactionMode === 'ab' && currentSpec.referenceMode !== 'none' && (
                <div
                  aria-label="Reference sound context"
                  className="flex items-start gap-2.5 px-3 py-2.5 bg-sky-900/20 border border-sky-900/50 rounded-lg text-sm"
                >
                  <Info className="h-4 w-4 text-sky-400 flex-shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="space-y-0.5">
                    <p className="font-medium text-sky-300">
                      {currentSpec.referenceMode === 'fixed-a'
                        ? `Reference (Interval A): ${currentSpec.intro.referenceSound}`
                        : `Reference: ${currentSpec.intro.referenceSound}`}
                    </p>
                    {currentSpec.ui.referenceContextHint && (
                      <p className="text-xs text-slate-400">
                        {currentSpec.ui.referenceContextHint}
                      </p>
                    )}
                  </div>
                </div>
              )}
              <p className="text-xs text-slate-500">{currentSpec.intro.listenFor}</p>
              <p className="text-xs text-slate-500">
                {currentSpec.interactionMode === 'ab'
                  ? 'Keyboard: R plays the reference, Space or Enter plays the selected interval. Use A/B to choose and arrow keys to move between choices.'
                  : currentSpec.interactionMode === 'afc4'
                    ? 'Keyboard: R, Space, or Enter plays the source. Use 1–4 (or A–D) to choose and arrow keys to move between choices.'
                    : 'Keyboard: Space or Enter plays the selected interval. Use 1–3 to choose and arrow keys to move between choices.'}
              </p>
              <div
                role="group"
                aria-label="Playback"
                className="flex flex-wrap items-center justify-center gap-3"
              >
                {currentSpec.referenceMode === 'none' ? (
                  <button
                    ref={firstPlayButtonRef}
                    type="button"
                    onClick={() => playInterval('1')}
                    disabled={!buffers['1'] || playingTarget !== null}
                    className="py-2 px-4 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 rounded-lg text-sm font-medium transition-colors"
                  >
                    <Volume2 className="inline h-4 w-4 mr-2" aria-hidden="true" />
                    {playingTarget === '1' ? 'Playing Source' : 'Play Source'}
                  </button>
                ) : (
                  <>
                    {currentSpec.interactionMode === 'ab' &&
                      currentSpec.referenceMode === 'randomized' && (
                        <button
                          type="button"
                          onClick={playTrialReference}
                          disabled={!trialReferenceBuffer || playingTarget !== null}
                          className="py-2 px-4 bg-sky-950 hover:bg-sky-900 border border-sky-700 text-sky-200 disabled:opacity-50 rounded-lg text-sm font-medium transition-colors"
                        >
                          <Volume2 className="inline h-4 w-4 mr-2" aria-hidden="true" />
                          {playingTarget === 'reference' ? 'Playing Reference' : 'Play Reference'}
                        </button>
                      )}
                    {diagnosticIntervals(currentSpec.interactionMode).map((label) => {
                      const isFirst = label === diagnosticIntervals(currentSpec.interactionMode)[0];
                      return (
                        <button
                          key={label}
                          ref={isFirst ? firstPlayButtonRef : undefined}
                          type="button"
                          onClick={() => playInterval(label)}
                          disabled={playingTarget !== null}
                          className="py-2 px-4 bg-slate-800 hover:bg-slate-700 disabled:opacity-50 rounded-lg text-sm font-medium transition-colors"
                        >
                          <Volume2 className="inline h-4 w-4 mr-2" aria-hidden="true" />
                          {playingTarget === label
                            ? `Playing Interval ${label}`
                            : `Play Interval ${label}`}
                        </button>
                      );
                    })}
                  </>
                )}
              </div>
              <div
                role="radiogroup"
                aria-label={currentSpec.ui.answerGroupLabel}
                className={clsx(
                  'grid gap-4',
                  currentSpec.interactionMode === 'afc3'
                    ? 'grid-cols-1 sm:grid-cols-3'
                    : 'grid-cols-1 sm:grid-cols-2'
                )}
              >
                {diagnosticIntervals(currentSpec.interactionMode).map((label) => {
                  const showCorrect = feedback?.answer === label;
                  const showWrongSelection =
                    !!feedback && !feedback.correct && feedback.selected === label;
                  const showReferenceBadge =
                    currentSpec.referenceMode === 'fixed-a'
                      ? label === 'A'
                      : currentSpec.referenceMode === 'randomized' &&
                        !!feedback &&
                        label !== exercise.correctAnswer;
                  const cardTitle =
                    currentSpec.interactionMode === 'afc4'
                      ? `Option ${label}`
                      : `Interval ${label}`;
                  const feedbackDescription =
                    currentSpec.referenceMode === 'fixed-a'
                      ? label === 'A'
                        ? exercise.referenceDescription
                        : exercise.testDescription
                      : currentSpec.referenceMode === 'none'
                        ? label === exercise.correctAnswer
                          ? exercise.testDescription
                          : null
                        : label === exercise.correctAnswer
                          ? exercise.testDescription
                          : exercise.referenceDescription;
                  return (
                    <div
                      key={label}
                      role="group"
                      aria-label={cardTitle}
                      className={clsx(
                        'p-4 sm:p-6 rounded-lg border-2 transition-all text-left',
                        showCorrect
                          ? 'border-emerald-500 bg-emerald-900/20'
                          : showWrongSelection
                            ? 'border-red-500 bg-red-900/20'
                            : 'border-slate-700'
                      )}
                    >
                      <div className="flex items-center justify-between gap-2 mb-4">
                        <span className="font-semibold">{cardTitle}</span>
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          {showReferenceBadge && (
                            <span className="inline-flex items-center px-2 py-0.5 text-xs rounded bg-sky-900/40 text-sky-300 border border-sky-800/60 font-medium">
                              Reference
                            </span>
                          )}
                          {showCorrect && (
                            <span className="inline-flex items-center gap-1 text-xs text-emerald-400">
                              <CheckCircle className="h-4 w-4" aria-hidden="true" /> Correct answer
                            </span>
                          )}
                          {showWrongSelection && (
                            <span className="inline-flex items-center gap-1 text-xs text-red-400">
                              <AlertCircle className="h-4 w-4" aria-hidden="true" /> Your choice
                            </span>
                          )}
                        </div>
                      </div>
                      <label
                        className={clsx(
                          'flex items-center gap-3 w-full p-3 rounded-lg border transition-colors',
                          feedback
                            ? 'cursor-default border-slate-700'
                            : selectedInterval === label
                              ? 'border-sky-500 bg-sky-900/20'
                              : 'border-slate-700 bg-slate-900/60 hover:border-slate-500'
                        )}
                      >
                        <input
                          type="radio"
                          name="diagnostic-answer"
                          data-diagnostic-choice={label}
                          checked={selectedInterval === label}
                          onFocus={() => setSelectedInterval(label)}
                          onChange={() => setSelectedInterval(label)}
                          onClick={() => {
                            if (feedback) return;
                            if (phase === 'practice') handlePracticeAnswer(label);
                            else handleAnswer(label);
                          }}
                          disabled={!!feedback}
                          className="h-4 w-4 shrink-0 accent-sky-500"
                        />
                        <span className="text-sm font-medium text-slate-200">
                          {currentSpec.ui.formatChoiceLabel(label, exercise)}
                        </span>
                      </label>
                      {feedback && feedbackDescription && (
                        <p className="text-sm text-slate-400 mt-3">{feedbackDescription}</p>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* DAW-style visual feedback: shown after answer to confirm what
                  the correct stimulus looked like. Hidden during listening to
                  avoid giving away the answer (issue #27). */}
              {feedback && (
                <>
                  <AudioVisualizer playbackKey={playingTarget} />
                  {currentSpec.domain === 'spatial' && (
                    <SpatialVisualizer buffer={activeVisualBuffer} />
                  )}
                  {currentSpec.domain === 'level' && <LevelMeters buffer={activeVisualBuffer} />}
                  <div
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
                    <p className="text-sm text-slate-400 mt-1">
                      {feedback.summary} · difficulty {(exercise.level * 100).toFixed(0)}%
                    </p>
                    {phase === 'practice' && (
                      <p className="text-sm text-slate-400 mt-2">
                        That is the end of the example. It is not recorded and does not affect your
                        score or the adaptive difficulty.
                      </p>
                    )}
                    {phase === 'practice' ? (
                      <button
                        ref={nextTrialButtonRef}
                        onClick={startDomain}
                        className="mt-3 px-6 py-2 bg-sky-500 hover:bg-sky-600 text-slate-950 font-semibold rounded-lg text-sm"
                      >
                        Start scored trials
                      </button>
                    ) : (
                      <button
                        ref={nextTrialButtonRef}
                        onClick={() => {
                          prepareExercise(battery.nextExercise());
                          rerender();
                        }}
                        className="mt-3 px-6 py-2 bg-sky-500 hover:bg-sky-600 text-slate-950 font-semibold rounded-lg text-sm"
                      >
                        Next Trial
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {phase === 'domainDone' && (
            <div className="text-center py-6">
              <CheckCircle className="h-12 w-12 text-emerald-400 mx-auto mb-4" />
              <h3 ref={domainDoneHeadingRef} tabIndex={-1} className="text-xl font-semibold mb-2">
                {currentSpec.name} complete
              </h3>
              {feedback && (
                <p
                  className={clsx(
                    'mx-auto mb-4 max-w-md rounded-lg border p-3 text-sm',
                    feedback.correct
                      ? 'border-emerald-900/50 bg-emerald-900/30 text-emerald-400'
                      : 'border-red-900/50 bg-red-900/30 text-red-400'
                  )}
                >
                  {feedback.correct ? 'Correct!' : 'Incorrect.'} {feedback.summary} · difficulty{' '}
                  {Math.round(feedback.difficulty * 100)}%
                </p>
              )}
              {lastEstimate && cardDomain && (
                <p className="text-slate-400 text-sm mb-6 font-mono">
                  {describeThreshold(cardDomain, lastEstimate)}
                </p>
              )}
              <p className="text-sm text-slate-400 inline-flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin" />
                {battery.isComplete() ? 'Preparing results…' : 'Loading next domain…'}
              </p>
            </div>
          )}
        </div>
      )}

      {/* Idle start card */}
      {phase === 'idle' && currentSpec && (
        <div className="bg-slate-900/50 border border-slate-800 rounded-xl p-6 lg:p-8 mb-8 text-center">
          <h2 className="text-2xl font-bold mb-2">{currentSpec.name}</h2>
          <p className="text-slate-400 mb-6">{currentSpec.description}</p>
          <div className="flex items-center justify-center gap-6 text-sm text-slate-500 mb-6">
            <span className="flex items-center gap-1">
              <Loader2 className="h-4 w-4" /> ~{currentSpec.estimatedMinutes} min
            </span>
            <span className="flex items-center gap-1">
              <Target className="h-4 w-4" /> Adaptive {currentSpec.engineType}
            </span>
          </div>
          <button
            onClick={() => setPhase('domainIntro')}
            className="px-8 py-3 bg-sky-500 hover:bg-sky-600 text-slate-950 font-semibold rounded-lg inline-flex items-center gap-2"
          >
            Start Assessment
          </button>
        </div>
      )}

      {/* Domain list */}
      <div className="space-y-2">
        <h3 className="text-sm font-semibold text-slate-400 uppercase tracking-wider mb-3">
          Diagnostic Battery
        </h3>
        <ol aria-label="Diagnostic domains" className="space-y-2">
          {progress.domains.map((d) => {
            const spec = getDomainSpec(d.domain);
            const Icon = DOMAIN_ICONS[d.domain] ?? BarChart2;
            const color = DOMAIN_COLORS[d.domain] ?? 'sky';
            return (
              <li
                key={d.domain}
                aria-label={`${spec.name}: ${d.status}`}
                className={clsx(
                  'flex items-center gap-3 px-4 py-3 rounded-lg transition-colors',
                  d.status === 'current'
                    ? 'bg-sky-900/20 border border-sky-900/50'
                    : 'bg-slate-900/50 border border-slate-800'
                )}
              >
                <div
                  className={clsx(
                    'h-8 w-8 rounded-lg flex items-center justify-center flex-shrink-0',
                    d.status === 'complete' ? 'bg-emerald-900/30' : `bg-${color}-900/30`
                  )}
                >
                  {d.status === 'complete' ? (
                    <CheckCircle className="h-5 w-5 text-emerald-400" />
                  ) : (
                    <Icon className={clsx('h-4 w-4', `text-${color}-400`)} />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <p
                    className={clsx(
                      'font-medium truncate',
                      d.status === 'current' ? 'text-sky-300' : 'text-slate-100'
                    )}
                  >
                    {spec.name}
                  </p>
                  <p className="text-xs text-slate-500 truncate">{spec.description}</p>
                </div>
                {d.status === 'pending' && (
                  <span className="px-2 py-1 text-xs bg-slate-800 text-slate-400 rounded font-semibold">
                    Pending
                  </span>
                )}
                {d.status === 'current' && (
                  <span className="px-2 py-1 text-xs bg-sky-500 text-slate-950 rounded font-semibold">
                    Current
                  </span>
                )}
                {d.status === 'complete' && d.estimate && (
                  <span className="flex flex-col items-end gap-1">
                    <span className="px-2 py-1 text-xs bg-emerald-900/30 text-emerald-400 rounded font-semibold">
                      Complete
                    </span>
                    <span className="text-xs text-emerald-400 font-mono">
                      {spec.levelToPhysical(d.estimate.value).value}{' '}
                      {spec.levelToPhysical(d.estimate.value).unit}
                    </span>
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}
