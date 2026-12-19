import type React from 'react';
import { useState, useCallback } from 'react';
import { useAudioContext } from '../app/providers/AudioProvider';
import { useCalibration } from '../app/providers/CalibrationProvider';
import { useUser } from '../app/providers/UserProvider';
import {
  Volume2,
  Headphones,
  HardDrive,
  Download,
  Upload,
  Trash2,
  Settings as SettingsIcon,
  AlertCircle,
  CheckCircle,
  FileText,
  Sliders,
} from 'lucide-react';
import { clsx } from 'clsx';
import {
  parseREWFile,
  validateREWFile,
  describeCompensationCurve,
  generateCompensationCurve,
  type REWParseResult,
} from '@/calibration/rew-import';
import {
  compensationCurveToEQBands,
  createDefaultEQBands,
  eqBandsToCompensationCurve,
  validateEQBand,
  type EQBandConfig,
} from '@/calibration/manual-eq-editor';
import { calculateSPLOffset, validateMeasuredSPL } from '@/calibration/spl-calibration';
import { usePinkNoise } from './onboarding/usePinkNoise';
import { Modal } from '../components/common/Modal';

const SETTINGS_TABS = [
  { id: 'audio', label: 'Audio', icon: Volume2 },
  { id: 'calibration', label: 'Calibration', icon: Headphones },
  { id: 'data', label: 'Data', icon: HardDrive },
  { id: 'preferences', label: 'Preferences', icon: SettingsIcon },
] as const;

type SettingsTab = (typeof SETTINGS_TABS)[number]['id'];

export function Settings() {
  const {
    audioContext,
    backend,
    availableOutputDevices,
    selectedDeviceId,
    setOutputDevice,
    masterVolume,
    setMasterVolume,
    isReady,
    isInitializing,
    error: audioError,
    sampleRate,
    latencyHint,
  } = useAudioContext();
  const {
    profiles,
    activeProfile,
    createProfile,
    setActiveProfile,
    updateProfileDevice,
    updateCompensationCurve,
    updateSPLOffset,
    deleteProfile,
    refreshProfiles,
    matchAutoEQ,
    autoEQDatabase,
  } = useCalibration();
  const { user, exportData, importData, clearAllData, updatePreferences } = useUser();

  const [activeTab, setActiveTab] = useState<SettingsTab>('audio');
  const [newProfileName, setNewProfileName] = useState('');
  const [showAddProfileModal, setShowAddProfileModal] = useState(false);
  const [importJson, setImportJson] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showClearModal, setShowClearModal] = useState(false);
  const [exportJson, setExportJson] = useState('');
  const [showExportModal, setShowExportModal] = useState(false);
  const [toast, setToast] = useState<{ kind: 'success' | 'error'; message: string } | null>(null);
  const [splMeasured, setSplMeasured] = useState<number | null>(null);
  const [splError, setSplError] = useState<string | null>(null);
  const {
    isPlayingPinkNoise: isPlayingTone,
    pinkNoiseError,
    playPinkNoise: playCalibrationTone,
    stopPinkNoise,
  } = usePinkNoise(audioContext);

  // REW Import
  const [showREWImportModal, setShowREWImportModal] = useState(false);
  const [rewFile, setRewFile] = useState<File | null>(null);
  const [rewParseResult, setRewParseResult] = useState<REWParseResult | null>(null);
  const [rewError, setRewError] = useState<string | null>(null);
  const [rewProfileId, setRewProfileId] = useState<string>('');

  // Manual EQ Editor
  const [showEQEditorModal, setShowEQEditorModal] = useState(false);
  const [eqEditorProfileId, setEqEditorProfileId] = useState<string>('');
  const [eqBands, setEqBands] = useState<EQBandConfig[]>([]);
  const [eqMasterBypass, setEqMasterBypass] = useState(false);
  const [eqSoloBand, setEqSoloBand] = useState<number | null>(null);

  const handleOutputDeviceChange = async (deviceId: string) => {
    try {
      await setOutputDevice(deviceId);
      if (activeProfile) updateProfileDevice(activeProfile.id, deviceId);
    } catch (error) {
      setToast({
        kind: 'error',
        message: error instanceof Error ? error.message : 'Could not select this audio output.',
      });
    }
  };

  const handleAddProfile = async () => {
    const name = newProfileName.trim();
    const deviceId =
      selectedDeviceId || activeProfile?.deviceId || availableOutputDevices[0]?.deviceId;
    if (!name || !deviceId) return;
    await createProfile(name, deviceId);
    setNewProfileName('');
    setShowAddProfileModal(false);
  };

  const handleExport = async () => {
    const json = await exportData();
    setExportJson(json);
    setShowExportModal(true);
  };

  const handleDownload = () => {
    const url = URL.createObjectURL(new Blob([exportJson], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `ear-training-backup-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
    setToast({ kind: 'success', message: 'Backup downloaded.' });
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(exportJson);
      setToast({ kind: 'success', message: 'Copied to clipboard.' });
    } catch {
      setToast({
        kind: 'error',
        message: 'Could not access the clipboard. Select and copy the JSON manually.',
      });
    }
  };

  const handleImport = async () => {
    if (!importJson.trim()) {
      setImportError('Paste JSON or choose a backup file.');
      return;
    }
    try {
      await importData(importJson);
      await refreshProfiles();
      setShowImportModal(false);
      setImportJson('');
      setImportError(null);
      setToast({ kind: 'success', message: 'Data imported successfully.' });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Could not import the selected backup.';
      setImportError(message);
      setToast({ kind: 'error', message: `Import failed: ${message}` });
    }
  };

  const handleImportFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      setImportJson(await file.text());
      setImportError(null);
    } catch {
      setImportError('Could not read the selected backup file.');
    }
  };

  const closeImportModal = () => {
    setShowImportModal(false);
    setImportJson('');
    setImportError(null);
  };

  const handleClearAll = async () => {
    await clearAllData();
    setShowClearModal(false);
    window.location.reload();
  };

  const handleSPLSubmit = (profileId: string) => {
    if (splMeasured === null) return;
    const validation = validateMeasuredSPL(splMeasured);
    if (!validation.valid) {
      setSplError(validation.error ?? 'Enter a valid SPL measurement.');
      return;
    }
    updateSPLOffset(profileId, calculateSPLOffset(splMeasured));
    setSplMeasured(null);
    setSplError(null);
  };

  // REW Import handlers
  const handleREWFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setRewFile(file);
      setRewError(null);
      const reader = new FileReader();
      reader.onload = (event) => {
        const content = event.target?.result as string;
        try {
          const result = parseREWFile(content, file.name);
          const validation = validateREWFile(content, file.name);
          if (!validation.valid) {
            setRewError(validation.error || 'Invalid REW file');
            return;
          }
          setRewParseResult(result);
        } catch (err) {
          setRewError(err instanceof Error ? err.message : 'Failed to parse REW file');
        }
      };
      reader.readAsText(file);
    }
  };

  const handleREWImport = useCallback(() => {
    if (!rewParseResult || !rewProfileId) return;

    const compensation = generateCompensationCurve(rewParseResult);
    const profile = profiles.find((p) => p.id === rewProfileId);

    if (profile) {
      updateCompensationCurve(rewProfileId, compensation, 'rew');
      setShowREWImportModal(false);
      setRewFile(null);
      setRewParseResult(null);
      setRewProfileId('');
    }
  }, [profiles, rewParseResult, rewProfileId, updateCompensationCurve]);

  // Manual EQ Editor handlers
  const openEQEditor = useCallback(
    (profileId: string) => {
      const profile = profiles.find((p) => p.id === profileId);
      if (profile) {
        setEqEditorProfileId(profileId);
        const bands =
          profile.compensationCurve.length > 0
            ? compensationCurveToEQBands(profile.compensationCurve)
            : createDefaultEQBands();
        setEqBands(bands);
        setEqMasterBypass(false);
        setEqSoloBand(null);
        setShowEQEditorModal(true);
      }
    },
    [profiles]
  );

  const handleEQBandChange = <K extends keyof EQBandConfig>(
    index: number,
    field: K,
    value: EQBandConfig[K]
  ) => {
    setEqBands((prev) => prev.map((band, i) => (i === index ? { ...band, [field]: value } : band)));
  };

  const handleEQSave = useCallback(() => {
    if (!eqEditorProfileId) return;
    const audibleBands = eqBands.map((band, index) => ({
      ...band,
      enabled: !eqMasterBypass && band.enabled && (eqSoloBand === null || eqSoloBand === index),
    }));
    const compensation = eqBandsToCompensationCurve(audibleBands.map(validateEQBand));
    updateCompensationCurve(eqEditorProfileId, compensation, 'manual');
    setShowEQEditorModal(false);
    setEqEditorProfileId('');
  }, [eqEditorProfileId, eqBands, eqMasterBypass, eqSoloBand, updateCompensationCurve]);

  const handleEQReset = () => {
    setEqBands(createDefaultEQBands());
    setEqMasterBypass(false);
    setEqSoloBand(null);
  };

  if (!user) return null;
  const preferences = user.preferences;

  return (
    <div className="max-w-4xl mx-auto py-8 px-4">
      {/* Header */}
      <div className="mb-8">
        <h1 className="text-3xl font-bold flex items-center gap-3">
          <SettingsIcon className="h-8 w-8 text-sky-400" />
          Settings
        </h1>
        <p className="text-slate-400 mt-1">Configure audio, calibration, data, and preferences</p>
      </div>

      {/* Tabs */}
      <div
        className="flex gap-1 bg-slate-900/50 border border-slate-800 rounded-lg p-1 mb-8"
        role="tablist"
        aria-label="Settings sections"
      >
        {SETTINGS_TABS.map((tab, index) => (
          <button
            key={tab.id}
            id={`settings-tab-${tab.id}`}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            onKeyDown={(event) => {
              let nextIndex: number | null = null;
              if (event.key === 'ArrowRight') nextIndex = (index + 1) % SETTINGS_TABS.length;
              if (event.key === 'ArrowLeft') {
                nextIndex = (index - 1 + SETTINGS_TABS.length) % SETTINGS_TABS.length;
              }
              if (event.key === 'Home') nextIndex = 0;
              if (event.key === 'End') nextIndex = SETTINGS_TABS.length - 1;
              if (nextIndex === null) return;

              event.preventDefault();
              const nextTab = SETTINGS_TABS[nextIndex];
              setActiveTab(nextTab.id);
              document.getElementById(`settings-tab-${nextTab.id}`)?.focus();
            }}
            className={clsx(
              'flex items-center gap-2 px-4 py-2 rounded-md text-sm font-medium transition-colors',
              activeTab === tab.id
                ? 'bg-sky-500 text-slate-950'
                : 'text-slate-400 hover:text-slate-100'
            )}
            role="tab"
            tabIndex={activeTab === tab.id ? 0 : -1}
            aria-selected={activeTab === tab.id}
            aria-controls={`settings-panel-${tab.id}`}
          >
            <tab.icon className="h-4 w-4" aria-hidden="true" />
            {tab.label}
          </button>
        ))}
      </div>

      {/* Audio Tab */}
      {activeTab === 'audio' && (
        <section
          id="settings-panel-audio"
          className="space-y-6"
          role="tabpanel"
          aria-labelledby="settings-tab-audio"
        >
          <h2 id="audio-heading" className="text-xl font-semibold">
            Audio Engine
          </h2>

          <div className="bg-slate-900/50 border border-slate-800 rounded-xl p-6">
            <h3 className="font-semibold mb-4">Output Device</h3>
            <div className="space-y-3">
              {availableOutputDevices.length === 0 ? (
                <p className="text-slate-500">
                  No audio output devices detected. Connect your interface or headphones.
                </p>
              ) : (
                availableOutputDevices.map((device) => (
                  <label
                    key={device.deviceId}
                    className={clsx(
                      'flex items-center gap-4 p-4 rounded-lg border-2 cursor-pointer transition-colors',
                      selectedDeviceId === device.deviceId
                        ? 'border-sky-500 bg-sky-900/20'
                        : 'border-slate-700 hover:border-slate-600'
                    )}
                  >
                    <input
                      type="radio"
                      name="output-device"
                      value={device.deviceId}
                      checked={selectedDeviceId === device.deviceId}
                      onChange={(e) => {
                        void handleOutputDeviceChange(e.target.value);
                      }}
                      className="h-4 w-4 text-sky-500 border-slate-600 focus:ring-sky-500"
                    />
                    <div className="flex-1">
                      <p className="font-medium">{device.label || 'Unnamed Device'}</p>
                      <p className="text-xs text-slate-500">{device.deviceId.slice(0, 30)}...</p>
                    </div>
                    {selectedDeviceId === device.deviceId && (
                      <CheckCircle className="h-5 w-5 text-sky-400" />
                    )}
                  </label>
                ))
              )}
            </div>
          </div>

          <div className="bg-slate-900/50 border border-slate-800 rounded-xl p-6">
            <h3 className="font-semibold mb-4 flex items-center gap-2">
              <Volume2 className="h-5 w-5" />
              Master Volume
            </h3>
            <div className="flex items-center gap-4">
              <input
                type="range"
                aria-label="Master Volume"
                min="0"
                max="1"
                step="0.01"
                value={masterVolume}
                onChange={(e) => setMasterVolume(parseFloat(e.target.value))}
                className="flex-1 h-2 bg-slate-700 rounded-lg appearance-none accent-sky-500"
              />
              <span className="text-lg font-mono text-sky-400 w-16 text-right">
                {Math.round(masterVolume * 100)}%
              </span>
            </div>
            <p className="text-sm text-slate-500 mt-2">
              This controls the final output gain after calibration offsets are applied.
            </p>
          </div>

          <div className="bg-slate-900/50 border border-slate-800 rounded-xl p-6">
            <h3 className="font-semibold mb-4">Audio Engine Status</h3>
            <div
              role="status"
              aria-label="Audio Engine Status"
              className="grid sm:grid-cols-2 gap-4 text-sm"
            >
              <div className="flex items-center gap-2">
                <span
                  className={clsx(
                    'h-2 w-2 rounded-full',
                    !isReady
                      ? 'bg-red-500'
                      : backend === 'main-thread'
                        ? 'bg-amber-500'
                        : 'bg-emerald-500'
                  )}
                />
                <span>
                  {isReady
                    ? backend === 'main-thread'
                      ? 'Compatibility Audio Ready'
                      : 'AudioWorklet Ready'
                    : audioError
                      ? 'Audio engine unavailable'
                      : isInitializing
                        ? 'Initializing...'
                        : 'Audio engine stopped'}
                </span>
              </div>
              <div>
                <span className="text-slate-400">Sample Rate: </span>
                <span className="font-mono">
                  {(sampleRate / 1000).toLocaleString(undefined, { maximumFractionDigits: 1 })} kHz
                </span>
              </div>
              <div>
                <span className="text-slate-400">Latency Hint: </span>
                <span className="font-mono">
                  {latencyHint.charAt(0).toUpperCase() + latencyHint.slice(1)}
                </span>
              </div>
              <div>
                <span className="text-slate-400">DSP Backend: </span>
                <span className="font-mono">
                  {backend === 'worklet'
                    ? 'AudioWorklet + WASM'
                    : backend === 'main-thread'
                      ? 'Web Audio (main-thread)'
                      : audioError
                        ? 'Unavailable'
                        : 'Loading…'}
                </span>
              </div>
            </div>
            {backend === 'main-thread' && (
              <p
                role="note"
                className="mt-4 rounded-lg border border-amber-800/60 bg-amber-950/30 p-3 text-sm text-amber-200"
              >
                AudioWorklet/WASM is unavailable. Main-thread playback and native calibration
                filters are active.
              </p>
            )}
          </div>
        </section>
      )}

      {/* Calibration Tab */}
      {activeTab === 'calibration' && (
        <section
          id="settings-panel-calibration"
          className="space-y-6"
          role="tabpanel"
          aria-labelledby="settings-tab-calibration"
        >
          <h2 id="calibration-heading" className="text-xl font-semibold">
            Calibration Profiles
          </h2>

          <div className="bg-slate-900/50 border border-slate-800 rounded-xl p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-semibold">Your Profiles</h3>
              <div className="flex gap-3">
                <button
                  onClick={() => setShowAddProfileModal(true)}
                  disabled={availableOutputDevices.length === 0 && !activeProfile?.deviceId}
                  className="px-4 py-2 bg-sky-500 hover:bg-sky-600 text-slate-950 font-medium rounded-lg text-sm flex items-center gap-2"
                >
                  <HardDrive className="h-4 w-4" />
                  Add Profile
                </button>
                <button
                  onClick={() => {
                    setRewProfileId(profiles[0]?.id || '');
                    setShowREWImportModal(true);
                  }}
                  disabled={profiles.length === 0}
                  className="px-4 py-2 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 rounded-lg text-sm flex items-center gap-2 disabled:opacity-50"
                >
                  <FileText className="h-4 w-4" />
                  Import REW
                </button>
              </div>
            </div>

            {profiles.length === 0 ? (
              <p className="text-slate-500 text-center py-8">
                No calibration profiles yet. Create one to get started.
              </p>
            ) : (
              <div className="space-y-3">
                {profiles.map((profile) => {
                  const device = availableOutputDevices.find(
                    (d) => d.deviceId === profile.deviceId
                  );
                  const deviceMatch = device ? matchAutoEQ(device.label || '') : null;
                  const savedMatch = autoEQDatabase.find(
                    (entry) => entry.name === profile.headphoneModel
                  );
                  const autoEQMatch = savedMatch ?? deviceMatch;
                  return (
                    <div
                      key={profile.id}
                      className={clsx(
                        'p-4 rounded-lg border transition-colors',
                        activeProfile?.id === profile.id
                          ? 'border-sky-500 bg-sky-900/20'
                          : 'border-slate-700 hover:border-slate-600'
                      )}
                    >
                      <div className="flex items-start justify-between gap-4">
                        <div className="flex-1">
                          <div className="flex items-center gap-3 mb-2">
                            <input
                              type="radio"
                              name="active-profile"
                              aria-label={`Use ${profile.name} profile`}
                              checked={activeProfile?.id === profile.id}
                              onChange={() => setActiveProfile(profile.id)}
                              className="h-4 w-4 text-sky-500 border-slate-600 focus:ring-sky-500"
                            />
                            <div>
                              <p className="font-medium">{profile.name}</p>
                              <p className="text-sm text-slate-500">
                                {device?.label || 'Unknown Device'}
                              </p>
                            </div>
                            {autoEQMatch && (
                              <span className="px-2 py-0.5 text-xs bg-emerald-900/30 text-emerald-400 rounded">
                                AutoEQ: {profile.headphoneModel ?? autoEQMatch.name} (
                                {Math.round(autoEQMatch.confidence * 100)}%)
                              </span>
                            )}
                          </div>

                          <div className="grid sm:grid-cols-3 gap-4 text-sm mt-3">
                            <div>
                              <span className="text-slate-400">SPL Offset: </span>
                              <span className="font-mono">
                                {profile.splOffsetDb > 0 ? '+' : ''}
                                {profile.splOffsetDb.toFixed(1)} dB
                              </span>
                            </div>
                            <div>
                              <span className="text-slate-400">EQ Bands: </span>
                              <span className="font-mono">{profile.compensationCurve.length}</span>
                            </div>
                            <div>
                              <span className="text-slate-400">Confidence: </span>
                              <span
                                className={clsx(
                                  'font-medium capitalize',
                                  profile.confidence === 'auto'
                                    ? 'text-sky-400'
                                    : profile.confidence === 'spl'
                                      ? 'text-emerald-400'
                                      : 'text-amber-400'
                                )}
                              >
                                {profile.confidence}
                              </span>
                            </div>
                          </div>

                          {activeProfile?.id === profile.id && (
                            <div className="mt-4 pt-4 border-t border-slate-700 space-y-4">
                              <div>
                                <label className="block text-sm font-medium text-slate-300 mb-2">
                                  SPL Recalibration
                                </label>
                                <div className="flex items-center gap-3">
                                  <button
                                    onClick={isPlayingTone ? stopPinkNoise : playCalibrationTone}
                                    className="px-4 py-2 bg-slate-800 hover:bg-slate-700 rounded-lg text-sm font-medium flex items-center gap-2"
                                  >
                                    <Volume2 className="h-4 w-4" />
                                    {isPlayingTone ? 'Stop Pink Noise' : 'Play -20 dBFS Pink Noise'}
                                  </button>
                                  <input
                                    type="number"
                                    aria-label="Measured dB SPL"
                                    step="0.1"
                                    min="40"
                                    max="120"
                                    placeholder="Measured dB SPL"
                                    value={splMeasured ?? ''}
                                    onChange={(event) => {
                                      const value = event.target.valueAsNumber;
                                      setSplMeasured(Number.isFinite(value) ? value : null);
                                      setSplError(null);
                                    }}
                                    className="w-32 px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-slate-100 text-sm"
                                  />
                                  <button
                                    onClick={() => handleSPLSubmit(profile.id)}
                                    disabled={splMeasured === null}
                                    className="px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-medium rounded-lg text-sm"
                                  >
                                    Apply Offset
                                  </button>
                                </div>
                                <p className="text-xs text-slate-500 mt-2">
                                  Reference target: 79 dB SPL for music production.
                                </p>
                                {(splError || pinkNoiseError) && (
                                  <p role="alert" className="text-sm text-red-400 mt-2">
                                    {splError ?? pinkNoiseError}
                                  </p>
                                )}
                              </div>

                              <div>
                                <label className="block text-sm font-medium text-slate-300 mb-2">
                                  Manual EQ Override
                                </label>
                                <p className="text-sm text-slate-500 mb-2">
                                  Edit compensation curve bands (advanced)
                                </p>
                                <button
                                  onClick={() => openEQEditor(profile.id)}
                                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 rounded-lg text-sm font-medium flex items-center gap-2"
                                >
                                  <Sliders className="h-4 w-4" />
                                  Open EQ Editor
                                </button>
                              </div>
                            </div>
                          )}

                          <div className="flex flex-col gap-2">
                            {activeProfile?.id !== profile.id && (
                              <button
                                aria-label={`Activate ${profile.name} profile`}
                                onClick={() => setActiveProfile(profile.id)}
                                className="px-3 py-1 bg-sky-500/10 hover:bg-sky-500/20 text-sky-400 border border-sky-500/30 rounded text-sm"
                              >
                                Activate
                              </button>
                            )}
                            <button
                              aria-label={`Delete ${profile.name}`}
                              onClick={() => void deleteProfile(profile.id)}
                              className="px-3 py-1 bg-red-500/10 hover:bg-red-500/20 text-red-400 border border-red-500/30 rounded text-sm"
                            >
                              <Trash2 className="h-3 w-3 inline" /> Delete
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Data Tab */}
      {activeTab === 'data' && (
        <section
          id="settings-panel-data"
          className="space-y-6"
          role="tabpanel"
          aria-labelledby="settings-tab-data"
        >
          <h2 id="data-heading" className="text-xl font-semibold">
            Data Management
          </h2>

          <div className="bg-slate-900/50 border border-slate-800 rounded-xl p-6">
            <h3 className="font-semibold mb-4">Export Your Data</h3>
            <p className="text-slate-400 mb-4">
              Download a complete JSON backup of your profile, progress, and trial history. You can
              import this on another device or browser.
            </p>
            <button
              onClick={() => void handleExport()}
              className="px-6 py-3 bg-sky-500 hover:bg-sky-600 text-slate-950 font-semibold rounded-lg flex items-center gap-2"
            >
              <Download className="h-5 w-5" />
              Export Data (JSON)
            </button>
          </div>

          <div className="bg-slate-900/50 border border-slate-800 rounded-xl p-6">
            <h3 className="font-semibold mb-4">Import Data</h3>
            <p className="text-slate-400 mb-4">
              Restore from a previously exported JSON file. This will merge with existing data.
            </p>
            <button
              onClick={() => {
                setImportError(null);
                setShowImportModal(true);
              }}
              className="px-6 py-3 bg-slate-800 hover:bg-slate-700 text-slate-100 font-semibold rounded-lg flex items-center gap-2 border border-slate-700"
            >
              <Upload className="h-5 w-5" />
              Import Data
            </button>
          </div>

          <div className="bg-slate-900/50 border border-red-900/50 rounded-xl p-6">
            <h3 className="font-semibold mb-4 flex items-center gap-2">
              <AlertCircle className="h-5 w-5 text-red-400" />
              Danger Zone
            </h3>
            <p className="text-slate-400 mb-4">
              Permanently delete all your data including profiles, progress, and history. This
              action cannot be undone.
            </p>
            <button
              onClick={() => setShowClearModal(true)}
              className="px-6 py-3 bg-red-500/10 hover:bg-red-500/20 text-red-400 border border-red-500/30 font-semibold rounded-lg flex items-center gap-2"
            >
              <Trash2 className="h-5 w-5" />
              Clear All Data
            </button>
          </div>
        </section>
      )}

      {/* Preferences Tab */}
      {activeTab === 'preferences' && (
        <section
          id="settings-panel-preferences"
          className="space-y-6"
          role="tabpanel"
          aria-labelledby="settings-tab-preferences"
        >
          <h2 id="preferences-heading" className="text-xl font-semibold">
            Preferences
          </h2>

          <div className="bg-slate-900/50 border border-slate-800 rounded-xl p-6">
            <h3 className="font-semibold mb-4">Appearance</h3>
            <div className="space-y-4">
              <label className="flex items-center justify-between">
                <span>Theme</span>
                <select
                  value={preferences.theme}
                  onChange={(e) =>
                    updatePreferences({ theme: e.target.value as typeof preferences.theme })
                  }
                  className="px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-100"
                >
                  <option value="system">System</option>
                  <option value="light">Light</option>
                  <option value="dark">Dark</option>
                </select>
              </label>
              <label className="flex items-center gap-3">
                <input
                  type="checkbox"
                  checked={preferences.reducedMotion}
                  onChange={(e) => updatePreferences({ reducedMotion: e.target.checked })}
                  className="h-4 w-4 text-sky-500 border-slate-600 rounded focus:ring-sky-500"
                />
                <span>Reduced motion</span>
              </label>
              <label className="flex items-center gap-3">
                <input
                  type="checkbox"
                  checked={preferences.highContrast}
                  onChange={(e) => updatePreferences({ highContrast: e.target.checked })}
                  className="h-4 w-4 text-sky-500 border-slate-600 rounded focus:ring-sky-500"
                />
                <span>High contrast</span>
              </label>
            </div>
          </div>

          <div className="bg-slate-900/50 border border-slate-800 rounded-xl p-6">
            <h3 className="font-semibold mb-4">Training</h3>
            <div className="space-y-4">
              <label className="flex items-center justify-between">
                <span>Default Session Length</span>
                <select
                  value={preferences.sessionLengthMinutes}
                  onChange={(e) =>
                    updatePreferences({ sessionLengthMinutes: parseInt(e.target.value) })
                  }
                  className="px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-100 w-32"
                >
                  <option value={10}>10 minutes</option>
                  <option value={15}>15 minutes</option>
                  <option value={20}>20 minutes</option>
                  <option value={30}>30 minutes</option>
                  <option value={45}>45 minutes</option>
                </select>
              </label>
              <label className="flex items-center gap-3">
                <input
                  type="checkbox"
                  checked={preferences.showPerceptualDescriptions}
                  onChange={(e) =>
                    updatePreferences({ showPerceptualDescriptions: e.target.checked })
                  }
                  className="h-4 w-4 text-sky-500 border-slate-600 rounded focus:ring-sky-500"
                />
                <span>Show perceptual descriptions (e.g., &quot;subtle presence boost&quot;)</span>
              </label>
            </div>
          </div>

          <div className="bg-slate-900/50 border border-slate-800 rounded-xl p-6">
            <h3 className="font-semibold mb-4">Audio Quality</h3>
            <div className="space-y-4">
              <label className="flex items-center justify-between">
                <span>Default Sample Rate</span>
                <select
                  value={preferences.defaultSampleRate}
                  onChange={(e) =>
                    updatePreferences({
                      defaultSampleRate: Number(e.target.value) as 48000 | 96000,
                    })
                  }
                  className="px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-100 w-32"
                >
                  <option value={48000}>48 kHz</option>
                  <option value={96000}>96 kHz</option>
                </select>
              </label>
              <label className="flex items-center justify-between">
                <span>Latency Priority</span>
                <select
                  value={preferences.audioLatencyHint}
                  onChange={(e) =>
                    updatePreferences({
                      audioLatencyHint: e.target.value as typeof preferences.audioLatencyHint,
                    })
                  }
                  className="px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-100 w-40"
                >
                  <option value="interactive">Interactive (lowest)</option>
                  <option value="balanced">Balanced</option>
                  <option value="playback">Playback (highest)</option>
                </select>
              </label>
            </div>
          </div>
        </section>
      )}

      {/* REW Import Modal */}
      {showREWImportModal && (
        <Modal
          labelledBy="rew-import-title"
          className="max-w-2xl"
          onClose={() => {
            setShowREWImportModal(false);
            setRewFile(null);
            setRewParseResult(null);
            setRewError(null);
            setRewProfileId('');
          }}
        >
          <div className="flex items-center justify-between mb-4">
            <h3 id="rew-import-title" className="text-lg font-semibold flex items-center gap-2">
              <FileText className="h-5 w-5" />
              Import REW Measurement
            </h3>
            <button
              aria-label="Close REW import dialog"
              onClick={() => {
                setShowREWImportModal(false);
                setRewFile(null);
                setRewParseResult(null);
                setRewError(null);
                setRewProfileId('');
              }}
              className="p-2 hover:bg-slate-800 rounded"
            >
              ×
            </button>
          </div>

          {rewParseResult ? (
            <div className="space-y-4">
              <div className="bg-emerald-900/20 border border-emerald-900/50 rounded-lg p-4">
                <div className="flex items-center gap-3">
                  <CheckCircle className="h-5 w-5 text-emerald-400" />
                  <div>
                    <p className="font-semibold text-emerald-300">
                      REW File Parsed Successfully{rewFile ? `: ${rewFile.name}` : ''}
                    </p>
                    <p className="text-sm text-slate-400">
                      {rewParseResult.points.length} measurement points •
                      {rewParseResult.points[0]?.frequency.toFixed(1)} Hz -{' '}
                      {rewParseResult.points[rewParseResult.points.length - 1]?.frequency.toFixed(
                        1
                      )}{' '}
                      Hz
                    </p>
                  </div>
                </div>
                <p className="text-sm text-slate-500 mt-2">
                  {describeCompensationCurve(generateCompensationCurve(rewParseResult))}
                </p>
              </div>

              <label className="block">
                <span className="block text-sm font-medium text-slate-300 mb-2">
                  Apply to Profile
                </span>
                <select
                  value={rewProfileId}
                  onChange={(e) => setRewProfileId(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-800 border border-slate-700 rounded-lg text-slate-100"
                >
                  <option value="">Select a calibration profile...</option>
                  {profiles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.compensationCurve.length} bands)
                    </option>
                  ))}
                </select>
              </label>

              {rewError && (
                <div className="mt-4 p-3 bg-red-900/20 border border-red-900/50 rounded-lg text-red-400 text-sm">
                  {rewError}
                </div>
              )}

              <div className="flex justify-end gap-3 mt-6">
                <button
                  onClick={() => {
                    setShowREWImportModal(false);
                    setRewFile(null);
                    setRewParseResult(null);
                    setRewError(null);
                    setRewProfileId('');
                  }}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  onClick={handleREWImport}
                  disabled={!rewProfileId}
                  className="px-4 py-2 bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-semibold rounded-lg disabled:opacity-50"
                >
                  Apply Compensation Curve
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <p className="text-slate-400">
                Upload a Room EQ Wizard (.frd or .txt) measurement file to generate a compensation
                curve.
              </p>
              <input
                type="file"
                aria-label="REW Measurement File"
                accept=".frd,.txt"
                onChange={handleREWFileSelect}
                className="w-full px-4 py-3 bg-slate-900 border border-slate-700 rounded-lg text-slate-100 file:mr-4 file:py-2 file:px-4 file:rounded file:border-0 file:text-sm file:bg-sky-500/10 file:text-sky-400 hover:file:bg-sky-500/20"
              />
              {rewError && (
                <div className="p-3 bg-red-900/20 border border-red-900/50 rounded-lg text-red-400 text-sm">
                  {rewError}
                </div>
              )}
              <div className="flex justify-end gap-3">
                <button
                  onClick={() => {
                    setShowREWImportModal(false);
                    setRewFile(null);
                    setRewError(null);
                  }}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 rounded-lg"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </Modal>
      )}

      {/* Manual EQ Editor Modal */}
      {showEQEditorModal && (
        <Modal
          labelledBy="manual-eq-title"
          className="max-w-3xl"
          onClose={() => {
            setShowEQEditorModal(false);
            setEqEditorProfileId('');
          }}
        >
          <div className="flex items-center justify-between mb-4">
            <h3 id="manual-eq-title" className="text-lg font-semibold flex items-center gap-2">
              <Sliders className="h-5 w-5" />
              Manual EQ Editor
            </h3>
            <button
              aria-label="Close manual EQ editor"
              onClick={() => {
                setShowEQEditorModal(false);
                setEqEditorProfileId('');
              }}
              className="p-2 hover:bg-slate-800 rounded"
            >
              ×
            </button>
          </div>

          <div className="mb-4 flex items-center gap-4">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={eqMasterBypass}
                onChange={(e) => setEqMasterBypass(e.target.checked)}
                className="h-4 w-4 text-sky-500 border-slate-600 rounded focus:ring-sky-500"
              />
              <span className="text-sm text-slate-300">Bypass All</span>
            </label>
            <button
              onClick={handleEQReset}
              className="px-3 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 text-sm rounded-lg transition-colors"
            >
              Reset to Default
            </button>
          </div>

          <div className="space-y-3 mb-6">
            {eqBands.map((band, index) => (
              <div
                key={index}
                className={clsx(
                  'p-4 rounded-lg border transition-colors',
                  eqSoloBand === index ? 'border-sky-500 bg-sky-900/20' : 'border-slate-700',
                  !band.enabled ? 'opacity-50' : ''
                )}
              >
                <div className="flex items-center gap-4 mb-3">
                  <input
                    type="checkbox"
                    aria-label={`Band ${index + 1} Enabled`}
                    checked={band.enabled}
                    onChange={(e) => handleEQBandChange(index, 'enabled', e.target.checked)}
                    className="h-4 w-4 text-sky-500 border-slate-600 rounded focus:ring-sky-500"
                  />
                  <span className="font-medium">Band {index + 1}</span>
                  <span className="text-sm text-slate-500">{band.enabled ? '' : '(bypassed)'}</span>
                  <button
                    onClick={() => setEqSoloBand(eqSoloBand === index ? null : index)}
                    className="ml-auto px-2 py-1 text-xs bg-slate-800 hover:bg-slate-700 rounded text-slate-400 hover:text-slate-200"
                  >
                    {eqSoloBand === index ? 'Unsolo' : 'Solo'}
                  </button>
                </div>

                <div className="grid grid-cols-4 gap-4">
                  <div>
                    <label className="block text-xs text-slate-500 mb-1">Type</label>
                    <select
                      value={band.type}
                      onChange={(e) =>
                        handleEQBandChange(index, 'type', e.target.value as EQBandConfig['type'])
                      }
                      className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-slate-100"
                    >
                      <option value="peaking">Peaking</option>
                      <option value="lowshelf">Low Shelf</option>
                      <option value="highshelf">High Shelf</option>
                      <option value="lowpass">Low Pass</option>
                      <option value="highpass">High Pass</option>
                      <option value="notch">Notch</option>
                      <option value="allpass">All Pass</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs text-slate-500 mb-1">Frequency</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        aria-label={`Band ${index + 1} Frequency`}
                        value={band.frequency}
                        onChange={(e) =>
                          handleEQBandChange(index, 'frequency', parseFloat(e.target.value))
                        }
                        min="20"
                        max="20000"
                        step="1"
                        className="flex-1 px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-slate-100"
                      />
                      <span className="text-sm text-slate-500">Hz</span>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs text-slate-500 mb-1">Gain</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        aria-label={`Band ${index + 1} Gain`}
                        value={band.gain}
                        onChange={(e) =>
                          handleEQBandChange(index, 'gain', parseFloat(e.target.value))
                        }
                        min="-24"
                        max="24"
                        step="0.5"
                        className="flex-1 px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-slate-100"
                      />
                      <span className="text-sm text-slate-500">dB</span>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs text-slate-500 mb-1">Q</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        aria-label={`Band ${index + 1} Q`}
                        value={band.Q}
                        onChange={(e) => handleEQBandChange(index, 'Q', parseFloat(e.target.value))}
                        min="0.1"
                        max="30"
                        step="0.1"
                        className="flex-1 px-3 py-2 bg-slate-900 border border-slate-700 rounded-lg text-slate-100"
                      />
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-3 pt-4 border-t border-slate-800">
            <button
              onClick={() => {
                setShowEQEditorModal(false);
                setEqEditorProfileId('');
              }}
              className="px-4 py-2 bg-slate-800 hover:bg-slate-700 rounded-lg"
            >
              Cancel
            </button>
            <button
              onClick={handleEQSave}
              className="px-4 py-2 bg-sky-500 hover:bg-sky-600 text-slate-950 font-semibold rounded-lg"
            >
              Save & Apply
            </button>
          </div>
        </Modal>
      )}

      {showAddProfileModal && (
        <Modal
          labelledBy="add-profile-title"
          onClose={() => {
            setShowAddProfileModal(false);
            setNewProfileName('');
          }}
        >
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void handleAddProfile();
            }}
          >
            <h3 id="add-profile-title" className="text-lg font-semibold mb-4">
              Add Calibration Profile
            </h3>
            <label htmlFor="new-profile-name" className="label">
              Profile Name
            </label>
            <input
              id="new-profile-name"
              autoFocus
              value={newProfileName}
              onChange={(event) => setNewProfileName(event.target.value)}
              placeholder="e.g. Studio: HD600 + Focusrite"
              className="input mb-6"
            />
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => {
                  setShowAddProfileModal(false);
                  setNewProfileName('');
                }}
                className="btn-secondary"
              >
                Cancel
              </button>
              <button type="submit" className="btn-primary" disabled={!newProfileName.trim()}>
                Create Profile
              </button>
            </div>
          </form>
        </Modal>
      )}

      {showClearModal && (
        <Modal
          labelledBy="clear-data-title"
          describedBy="clear-data-description"
          className="border-red-900/50"
          onClose={() => setShowClearModal(false)}
        >
          <h3 id="clear-data-title" className="text-lg font-semibold mb-4 text-red-400">
            Clear All Data
          </h3>
          <p id="clear-data-description" className="text-slate-400 mb-6">
            Permanently delete your profile, calibration profiles, progress, and history? This
            action cannot be undone.
          </p>
          <div className="flex justify-end gap-3">
            <button
              onClick={() => setShowClearModal(false)}
              className="px-4 py-2 bg-slate-800 hover:bg-slate-700 rounded-lg"
            >
              Cancel
            </button>
            <button
              onClick={() => {
                void handleClearAll();
              }}
              className="px-4 py-2 bg-red-500 hover:bg-red-600 text-white font-semibold rounded-lg"
            >
              Clear All Data
            </button>
          </div>
        </Modal>
      )}

      {showImportModal && (
        <Modal labelledBy="import-data-title" className="max-w-2xl" onClose={closeImportModal}>
          <h3 id="import-data-title" className="text-lg font-semibold mb-4">
            Import Data
          </h3>
          <p className="text-slate-400 mb-4 text-sm">
            Paste a backup or choose a JSON file. Imported records are merged by ID, keeping the
            newest data.
          </p>
          <label htmlFor="import-json" className="block text-sm font-medium text-slate-300 mb-2">
            JSON Backup
          </label>
          <textarea
            id="import-json"
            value={importJson}
            onChange={(event) => {
              setImportJson(event.target.value);
              setImportError(null);
            }}
            placeholder="Paste your exported JSON backup here"
            className="w-full h-48 bg-slate-950 border border-slate-800 rounded-lg p-3 text-xs font-mono text-slate-300"
          />
          <label
            htmlFor="import-json-file"
            className="block text-sm font-medium text-slate-300 mt-4 mb-2"
          >
            JSON Backup File
          </label>
          <input
            id="import-json-file"
            type="file"
            accept=".json,application/json"
            onChange={(event) => {
              void handleImportFile(event);
            }}
            className="w-full px-4 py-3 bg-slate-900 border border-slate-700 rounded-lg text-slate-100 file:mr-4 file:py-2 file:px-4 file:rounded file:border-0 file:text-sm file:bg-sky-500/10 file:text-sky-400"
          />
          {importError && (
            <p
              role="alert"
              className="mt-4 p-3 bg-red-900/20 border border-red-900/50 rounded-lg text-red-400 text-sm"
            >
              {importError}
            </p>
          )}
          <div className="flex justify-end gap-3 mt-4">
            <button
              onClick={closeImportModal}
              className="px-4 py-2 bg-slate-800 hover:bg-slate-700 rounded-lg"
            >
              Cancel
            </button>
            <button
              onClick={() => {
                void handleImport();
              }}
              className="px-4 py-2 bg-sky-500 hover:bg-sky-600 text-slate-950 font-semibold rounded-lg"
            >
              Import Backup
            </button>
          </div>
        </Modal>
      )}

      {showExportModal && (
        <Modal
          labelledBy="export-data-title"
          className="max-w-2xl"
          onClose={() => setShowExportModal(false)}
        >
          <div className="flex items-center justify-between mb-4">
            <h3 id="export-data-title" className="text-lg font-semibold">
              Export Data
            </h3>
            <button
              type="button"
              aria-label="Close export dialog"
              onClick={() => setShowExportModal(false)}
              className="p-2 hover:bg-slate-800 rounded"
            >
              ×
            </button>
          </div>
          <p className="text-slate-400 mb-4 text-sm">
            Copy or download this JSON to save your data.
          </p>
          <textarea
            aria-label="Exported JSON"
            value={exportJson}
            readOnly
            className="w-full h-64 bg-slate-950 border border-slate-800 rounded-lg p-3 text-xs font-mono text-slate-300"
            onClick={(event) => event.currentTarget.select()}
          />
          <div className="flex justify-end gap-3 mt-4">
            <button
              onClick={() => setShowExportModal(false)}
              className="px-4 py-2 bg-slate-800 hover:bg-slate-700 rounded-lg"
            >
              Close
            </button>
            <button
              onClick={handleDownload}
              className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-100 font-semibold rounded-lg"
            >
              Download JSON
            </button>
            <button
              onClick={() => {
                void handleCopy();
              }}
              className="px-4 py-2 bg-sky-500 hover:bg-sky-600 text-slate-950 font-semibold rounded-lg"
            >
              Copy to Clipboard
            </button>
          </div>
        </Modal>
      )}

      {toast && (
        <div
          role={toast.kind === 'error' ? 'alert' : 'status'}
          className={clsx(
            'fixed bottom-4 right-4 z-[60] max-w-md rounded-lg border px-4 py-3 shadow-lg',
            toast.kind === 'error'
              ? 'border-red-500/50 bg-red-950 text-red-100'
              : 'border-emerald-500/50 bg-emerald-950 text-emerald-100'
          )}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}
