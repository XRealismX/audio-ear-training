import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Headphones,
  Loader2,
  Music,
  Search,
  Volume2,
} from 'lucide-react';
import { clsx } from 'clsx';
import type { AutoEQEntry } from '@/audio/types';
import { matchAutoEQ } from '@/calibration/autoeq-database';
import {
  calculateSPLOffset,
  REFERENCE_LEVELS,
  validateMeasuredSPL,
  type ReferenceLevelKey,
} from '@/calibration/spl-calibration';
import { useAudioContext } from '../app/providers/AudioProvider';
import { useCalibration } from '../app/providers/CalibrationProvider';
import {
  isOnboardingWizardStep,
  ONBOARDING_WIZARD_STEPS,
  type OnboardingWizardStep,
} from '@/calibration/onboarding-flow';
import { usePinkNoise } from './onboarding/usePinkNoise';

const stepDetails: Record<OnboardingWizardStep, { label: string; icon: typeof Headphones }> = {
  'device-select': { label: 'Audio Device', icon: Headphones },
  'autoeq-match': { label: 'Headphone Match', icon: Music },
  'spl-calibration': { label: 'SPL Calibration', icon: Volume2 },
  complete: { label: 'Complete', icon: CheckCircle2 },
};

const steps = ONBOARDING_WIZARD_STEPS.map((id) => ({ id, ...stepDetails[id] }));

type WizardStep = OnboardingWizardStep;

const referenceLevelLabels: Record<ReferenceLevelKey, string> = {
  filmBroadcast: 'Film / Broadcast',
  musicProduction: 'Music Production',
  homeListening: 'Home Listening',
};

export function Onboarding() {
  const navigate = useNavigate();
  const {
    audioContext,
    availableOutputDevices,
    isInitializing,
    refreshDevices,
    resume,
    setOutputDevice,
  } = useAudioContext();
  const {
    profiles,
    activeProfile,
    autoEQDatabase,
    onboarding,
    updateOnboarding,
    createProfile,
    setActiveProfile,
    applyAutoEQ,
    updateSPLOffset,
  } = useCalibration();

  const [deviceError, setDeviceError] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [splError, setSplError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [showManualSelect, setShowManualSelect] = useState(false);
  const stepContentRef = useRef<HTMLDivElement>(null);
  const modelSelectRef = useRef<HTMLSelectElement>(null);
  const { isPlayingPinkNoise, pinkNoiseError, playPinkNoise, stopPinkNoise } =
    usePinkNoise(audioContext);

  const currentStep: WizardStep = isOnboardingWizardStep(onboarding.step)
    ? onboarding.step
    : 'device-select';
  const currentStepIndex = steps.findIndex((step) => step.id === currentStep);
  const selectedDevice = availableOutputDevices.find(
    (device) => device.deviceId === onboarding.deviceId
  );
  const deviceLabel = selectedDevice?.label || onboarding.deviceLabel || 'your audio output';
  const automaticMatch = matchAutoEQ(deviceLabel, autoEQDatabase);
  const manualEntry = onboarding.headphoneModel
    ? (autoEQDatabase.find((entry) => entry.name === onboarding.headphoneModel) ?? null)
    : null;
  const selectedEntry = manualEntry ?? automaticMatch?.entry ?? null;
  const selectedMatch = selectedEntry
    ? {
        entry: selectedEntry,
        confidence:
          automaticMatch?.entry.name === selectedEntry.name
            ? automaticMatch.confidence
            : selectedEntry.confidence,
      }
    : null;

  useEffect(() => {
    if (!isOnboardingWizardStep(onboarding.step)) {
      updateOnboarding({ step: 'device-select' });
    }
  }, [onboarding.step, updateOnboarding]);

  useEffect(() => {
    stepContentRef.current?.querySelector('h2')?.focus();
  }, [currentStep]);

  useEffect(() => {
    if (showManualSelect) modelSelectRef.current?.focus();
  }, [showManualSelect]);

  const ensureProfile = async () => {
    const existingProfile = profiles.find((profile) => profile.deviceId === onboarding.deviceId);
    if (existingProfile) {
      setActiveProfile(existingProfile.id);
      return existingProfile;
    }
    return createProfile(`${deviceLabel} Setup`, onboarding.deviceId);
  };

  const handleDeviceContinue = async () => {
    if (!selectedDevice) return;
    setDeviceError(null);
    try {
      await resume();
      await setOutputDevice(selectedDevice.deviceId);
      updateOnboarding({
        step: 'autoeq-match',
        deviceId: selectedDevice.deviceId,
        deviceLabel: selectedDevice.label || 'Unnamed audio output',
        headphoneModel: null,
      });
    } catch (error) {
      setDeviceError(
        error instanceof Error ? error.message : 'Could not select this audio output.'
      );
    }
  };

  const handleAutoEQContinue = async (shouldApply: boolean) => {
    setProfileError(null);
    setIsSaving(true);
    try {
      const profile = await ensureProfile();
      if (shouldApply && selectedEntry) {
        applyAutoEQ(profile.id, selectedEntry);
      }
      updateOnboarding({ step: 'spl-calibration' });
    } catch (error) {
      setProfileError(
        error instanceof Error ? error.message : 'Could not save the calibration profile.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleManualModelSelect = (entry: AutoEQEntry | null) => {
    updateOnboarding({ headphoneModel: entry?.name ?? null });
  };

  const handleSPLSubmit = async () => {
    const measurementText = onboarding.splMeasurement.trim();
    const validation = measurementText
      ? validateMeasuredSPL(Number(measurementText))
      : { valid: false, error: 'Enter your measured SPL before completing setup.' };
    if (!validation.valid) {
      setSplError(validation.error ?? 'Enter a valid SPL measurement.');
      return;
    }

    setSplError(null);
    setProfileError(null);
    setIsSaving(true);
    try {
      const profile = await ensureProfile();
      const measuredSPL = Number(measurementText);
      updateSPLOffset(profile.id, calculateSPLOffset(measuredSPL, onboarding.referenceLevel));
      stopPinkNoise();
      updateOnboarding({ step: 'complete' });
    } catch (error) {
      setProfileError(
        error instanceof Error ? error.message : 'Could not complete the calibration profile.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const goBack = () => {
    if (currentStepIndex <= 0) return;
    stopPinkNoise();
    setSplError(null);
    setProfileError(null);
    updateOnboarding({ step: steps[currentStepIndex - 1].id });
  };

  return (
    <main className="min-h-screen bg-slate-950 px-4 py-8 text-slate-100 sm:px-6 lg:py-12">
      <div className="mx-auto max-w-3xl">
        <Link
          to="/"
          className="mb-8 inline-flex items-center gap-2 text-sm font-medium text-slate-300 hover:text-sky-300"
        >
          <Headphones className="h-5 w-5 text-sky-400" aria-hidden="true" />
          Ear Training
        </Link>

        <div className="mb-8">
          <div className="mb-3 flex items-center justify-between gap-4">
            <p className="text-sm font-medium text-slate-300">
              Step {currentStepIndex + 1} of {steps.length}
            </p>
            <p className="text-sm text-sky-300">{steps[currentStepIndex].label}</p>
          </div>
          <ol className="mb-4 grid grid-cols-4 gap-2" aria-label="Onboarding steps">
            {steps.map((step, index) => (
              <li
                key={step.id}
                aria-current={index === currentStepIndex ? 'step' : undefined}
                className={clsx(
                  'flex min-w-0 flex-col items-center gap-2 text-center text-xs sm:flex-row sm:text-left',
                  index === currentStepIndex
                    ? 'text-sky-300'
                    : index < currentStepIndex
                      ? 'text-emerald-300'
                      : 'text-slate-400'
                )}
              >
                <step.icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">{step.label}</span>
              </li>
            ))}
          </ol>
          <div
            role="progressbar"
            aria-label="Onboarding progress"
            aria-valuemin={1}
            aria-valuemax={steps.length}
            aria-valuenow={currentStepIndex + 1}
            aria-valuetext={`Step ${currentStepIndex + 1} of ${steps.length}: ${steps[currentStepIndex].label}`}
            className="h-2 overflow-hidden rounded-full bg-slate-800"
          >
            <div
              className="h-full rounded-full bg-sky-500 transition-[width] duration-300"
              style={{ width: `${((currentStepIndex + 1) / steps.length) * 100}%` }}
            />
          </div>
        </div>

        <div
          ref={stepContentRef}
          className="rounded-xl border border-slate-800 bg-slate-900/60 p-5 shadow-xl sm:p-8"
        >
          {currentStep === 'device-select' && (
            <section aria-labelledby="device-step-heading">
              <h2 id="device-step-heading" tabIndex={-1} className="mb-2 text-2xl font-bold">
                Select Your Audio Output
              </h2>
              <p className="mb-6 text-slate-300">
                Choose the audio interface or headphone output you will use for training.
              </p>

              {availableOutputDevices.length > 0 ? (
                <div role="radiogroup" aria-label="Audio output device" className="space-y-3">
                  {availableOutputDevices.map((device) => (
                    <label
                      key={device.deviceId}
                      className={clsx(
                        'flex cursor-pointer items-center gap-4 rounded-lg border-2 p-4 transition-colors',
                        onboarding.deviceId === device.deviceId
                          ? 'border-sky-500 bg-sky-900/20'
                          : 'border-slate-700 hover:border-slate-500'
                      )}
                    >
                      <input
                        type="radio"
                        name="audio-device"
                        value={device.deviceId}
                        checked={onboarding.deviceId === device.deviceId}
                        onChange={() => {
                          setDeviceError(null);
                          updateOnboarding({
                            deviceId: device.deviceId,
                            deviceLabel: device.label || 'Unnamed audio output',
                            headphoneModel: null,
                          });
                        }}
                        className="h-5 w-5 accent-sky-500"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block break-words font-medium">
                          {device.label || 'Unnamed audio output'}
                        </span>
                        <span className="mt-1 block text-xs text-slate-400">Audio output</span>
                      </span>
                      {onboarding.deviceId === device.deviceId && (
                        <CheckCircle2
                          className="h-5 w-5 shrink-0 text-sky-400"
                          aria-hidden="true"
                        />
                      )}
                    </label>
                  ))}
                </div>
              ) : (
                <div className="rounded-lg border border-slate-700 bg-slate-950/50 p-6 text-center">
                  <p className="text-slate-200">
                    {isInitializing
                      ? 'Looking for audio outputs…'
                      : 'No audio output devices found.'}
                  </p>
                  {!isInitializing && (
                    <p className="mt-2 text-sm text-slate-400">
                      Connect your interface or headphones, then refresh the device list.
                    </p>
                  )}
                </div>
              )}

              {deviceError && (
                <p role="alert" className="mt-4 text-sm text-red-300">
                  {deviceError}
                </p>
              )}

              <div className="mt-6 flex flex-col-reverse gap-3 border-t border-slate-800 pt-5 sm:flex-row sm:justify-between">
                <button
                  type="button"
                  onClick={() => void refreshDevices()}
                  className="btn-secondary justify-center"
                >
                  Refresh Devices
                </button>
                <button
                  type="button"
                  onClick={() => void handleDeviceContinue()}
                  disabled={!selectedDevice || isInitializing}
                  className="btn-primary justify-center"
                >
                  Continue
                  <ChevronRight className="h-5 w-5" aria-hidden="true" />
                </button>
              </div>
            </section>
          )}

          {currentStep === 'autoeq-match' && (
            <section aria-labelledby="autoeq-step-heading">
              <h2 id="autoeq-step-heading" tabIndex={-1} className="mb-2 text-2xl font-bold">
                Headphone Calibration
              </h2>
              <p className="mb-6 text-slate-300">
                We detected <strong className="text-slate-100">{deviceLabel}</strong>. Review the
                AutoEQ match before applying headphone compensation.
              </p>

              {selectedMatch ? (
                <div className="rounded-lg border border-sky-800 bg-sky-950/40 p-5">
                  <div className="flex items-start gap-3">
                    <CheckCircle2
                      className="mt-0.5 h-6 w-6 shrink-0 text-sky-400"
                      aria-hidden="true"
                    />
                    <div>
                      <h3 className="font-semibold text-sky-200">
                        Match Found: {selectedMatch.entry.name}
                      </h3>
                      <p className="mt-1 text-slate-300">
                        Confidence: {Math.round(selectedMatch.confidence * 100)}% · Source:{' '}
                        {selectedMatch.entry.source}
                      </p>
                      <p className="mt-2 text-sm text-slate-400">
                        {selectedMatch.entry.compensation.length} parametric EQ bands will
                        compensate for the measured frequency response.
                      </p>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-lg border border-amber-800 bg-amber-950/30 p-5">
                  <div className="flex items-start gap-3">
                    <AlertCircle
                      className="mt-0.5 h-6 w-6 shrink-0 text-amber-300"
                      aria-hidden="true"
                    />
                    <div>
                      <h3 className="font-semibold text-amber-200">No Automatic Match</h3>
                      <p className="mt-1 text-slate-300">
                        Choose your headphone model manually, or skip to continue with a flat
                        response.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {!showManualSelect ? (
                <button
                  type="button"
                  onClick={() => setShowManualSelect(true)}
                  className="btn-secondary mt-4 w-full justify-center"
                >
                  <Search className="h-4 w-4" aria-hidden="true" />
                  {selectedMatch ? 'Choose a Different Model' : 'Manually Select Headphone Model'}
                </button>
              ) : (
                <div className="mt-4 rounded-lg border border-slate-700 bg-slate-950/50 p-4">
                  <label htmlFor="headphone-model" className="label">
                    Headphone model
                  </label>
                  <select
                    ref={modelSelectRef}
                    id="headphone-model"
                    value={manualEntry?.name ?? ''}
                    onChange={(event) => {
                      const entry =
                        autoEQDatabase.find((candidate) => candidate.name === event.target.value) ??
                        null;
                      handleManualModelSelect(entry);
                    }}
                    className="w-full"
                  >
                    <option value="">Select a model</option>
                    {autoEQDatabase.map((entry, index) => (
                      <option key={`${entry.brand}-${entry.name}-${index}`} value={entry.name}>
                        {entry.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {profileError && (
                <p role="alert" className="mt-4 text-sm text-red-300">
                  {profileError}
                </p>
              )}

              <div className="mt-6 flex flex-col gap-3 border-t border-slate-800 pt-5 sm:flex-row sm:items-center sm:justify-between">
                <button type="button" onClick={goBack} className="btn-secondary justify-center">
                  <ChevronLeft className="h-5 w-5" aria-hidden="true" />
                  Back
                </button>
                <div className="flex flex-col gap-3 sm:flex-row">
                  <button
                    type="button"
                    onClick={() => void handleAutoEQContinue(false)}
                    disabled={isSaving}
                    className="btn-secondary justify-center"
                  >
                    Skip
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleAutoEQContinue(true)}
                    disabled={!selectedMatch || isSaving}
                    className="btn-primary justify-center"
                  >
                    {isSaving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                    Apply &amp; Continue
                  </button>
                </div>
              </div>
            </section>
          )}

          {currentStep === 'spl-calibration' && (
            <section aria-labelledby="spl-step-heading">
              <h2 id="spl-step-heading" tabIndex={-1} className="mb-2 text-2xl font-bold">
                SPL Calibration
              </h2>
              <p className="mb-6 text-slate-300">
                Play -20 dBFS pink noise and measure at your ear with an SPL meter app or hardware
                meter. Use C-weighting and Slow response.
              </p>

              <fieldset className="mb-6">
                <legend className="mb-3 text-sm font-medium text-slate-200">Reference level</legend>
                <div className="grid gap-3 sm:grid-cols-3">
                  {(Object.keys(REFERENCE_LEVELS) as ReferenceLevelKey[]).map((key) => (
                    <label
                      key={key}
                      className={clsx(
                        'cursor-pointer rounded-lg border-2 p-4 transition-colors',
                        onboarding.referenceLevel === key
                          ? 'border-sky-500 bg-sky-900/20'
                          : 'border-slate-700 hover:border-slate-500'
                      )}
                    >
                      <input
                        type="radio"
                        name="reference-level"
                        value={key}
                        checked={onboarding.referenceLevel === key}
                        onChange={() => updateOnboarding({ referenceLevel: key })}
                        className="mr-2 accent-sky-500"
                      />
                      <span className="font-medium">{referenceLevelLabels[key]}</span>
                      <span className="mt-2 block text-sm text-slate-300">
                        {REFERENCE_LEVELS[key]} dB SPL
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>

              <div className="rounded-lg border border-slate-700 bg-slate-950/50 p-5">
                <button
                  type="button"
                  onClick={playPinkNoise}
                  disabled={isPlayingPinkNoise}
                  className="btn-primary w-full justify-center"
                >
                  {isPlayingPinkNoise ? (
                    <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Volume2 className="h-5 w-5" aria-hidden="true" />
                  )}
                  {isPlayingPinkNoise
                    ? 'Playing Pink Noise…'
                    : 'Play -20 dBFS Pink Noise (10 seconds)'}
                </button>
                <p aria-live="polite" className="mt-3 text-center text-sm text-slate-300">
                  {isPlayingPinkNoise
                    ? 'Hold the meter at ear position while the noise plays.'
                    : 'Keep your usual listening volume and hold the meter at ear position.'}
                </p>
                {pinkNoiseError && (
                  <p role="alert" className="mt-3 text-sm text-red-300">
                    {pinkNoiseError}
                  </p>
                )}
              </div>

              <div className="mt-6">
                <label htmlFor="spl-measurement" className="label">
                  Measured SPL (dB SPL)
                </label>
                <div className="flex items-center gap-3">
                  <input
                    id="spl-measurement"
                    type="number"
                    inputMode="decimal"
                    step="0.1"
                    min="40"
                    max="120"
                    value={onboarding.splMeasurement}
                    onChange={(event) => {
                      setSplError(null);
                      updateOnboarding({ splMeasurement: event.target.value });
                    }}
                    placeholder="e.g. 81.5"
                    aria-invalid={Boolean(splError)}
                    aria-describedby={clsx('spl-help', splError && 'spl-error')}
                    className="input flex-1"
                  />
                  <span className="text-slate-300">dB SPL</span>
                </div>
                <p id="spl-help" className="mt-2 text-sm text-slate-400">
                  Target: {REFERENCE_LEVELS[onboarding.referenceLevel]} dB SPL. Recommended apps:
                  NIOSH SLM or Decibel X.
                </p>
                {splError && (
                  <p
                    id="spl-error"
                    role="alert"
                    className="mt-2 flex items-center gap-2 text-sm text-red-300"
                  >
                    <AlertCircle className="h-4 w-4" aria-hidden="true" />
                    {splError}
                  </p>
                )}
                {profileError && (
                  <p role="alert" className="mt-2 text-sm text-red-300">
                    {profileError}
                  </p>
                )}
              </div>

              <div className="mt-6 flex flex-col gap-3 border-t border-slate-800 pt-5 sm:flex-row sm:justify-between">
                <button type="button" onClick={goBack} className="btn-secondary justify-center">
                  <ChevronLeft className="h-5 w-5" aria-hidden="true" />
                  Back
                </button>
                <button
                  type="button"
                  onClick={() => void handleSPLSubmit()}
                  disabled={!onboarding.splMeasurement.trim() || isSaving}
                  className="btn-primary justify-center"
                >
                  {isSaving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
                  Complete Setup
                </button>
              </div>
            </section>
          )}

          {currentStep === 'complete' && (
            <section aria-labelledby="complete-step-heading" className="py-6 text-center">
              <CheckCircle2
                className="mx-auto mb-5 h-16 w-16 text-emerald-400"
                aria-hidden="true"
              />
              <h2 id="complete-step-heading" tabIndex={-1} className="mb-3 text-3xl font-bold">
                You&apos;re Ready!
              </h2>
              <p className="mx-auto max-w-lg text-slate-300">
                Your calibration profile is saved on this device. The diagnostic assessment will
                establish your starting thresholds and recommend a personalized training path.
              </p>
              {activeProfile && (
                <dl className="mx-auto mt-6 max-w-md rounded-lg border border-slate-700 bg-slate-950/50 p-4 text-left text-sm">
                  <div className="flex justify-between gap-4">
                    <dt className="text-slate-400">Profile</dt>
                    <dd className="text-right font-medium">{activeProfile.name}</dd>
                  </div>
                  <div className="mt-2 flex justify-between gap-4">
                    <dt className="text-slate-400">Headphones</dt>
                    <dd className="text-right font-medium">
                      {activeProfile.headphoneModel ?? 'Flat response'}
                    </dd>
                  </div>
                  <div className="mt-2 flex justify-between gap-4">
                    <dt className="text-slate-400">SPL offset</dt>
                    <dd className="text-right font-medium">
                      {activeProfile.splOffsetDb.toFixed(1)} dB
                    </dd>
                  </div>
                </dl>
              )}
              <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
                <button type="button" onClick={goBack} className="btn-secondary justify-center">
                  <ChevronLeft className="h-5 w-5" aria-hidden="true" />
                  Back
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/diagnostic')}
                  className="btn-primary justify-center"
                >
                  Start Diagnostic Assessment
                  <ChevronRight className="h-5 w-5" aria-hidden="true" />
                </button>
              </div>
            </section>
          )}
        </div>
      </div>
    </main>
  );
}
