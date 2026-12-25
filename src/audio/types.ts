/**
 * Shared types between main thread and AudioWorklet.
 * Keep in sync with Rust WASM types.
 */

// ============================================================================
// Audio Parameters
// ============================================================================

export interface BiquadParams {
  type: BiquadFilterType;
  frequency: number; // Hz
  Q: number; // Quality factor
  gain: number; // dB (for peaking, lowshelf, highshelf)
}

export type BiquadFilterType =
  'lowpass' | 'highpass' | 'bandpass' | 'lowshelf' | 'highshelf' | 'peaking' | 'notch' | 'allpass';

export type DynamicsProcessorType = 'compressor' | 'limiter' | 'expander' | 'gate';

export interface CompressorParams {
  threshold: number; // dB
  knee: number; // dB
  ratio: number; // n:1
  attack: number; // seconds
  release: number; // seconds
  /** Processing law; omitted retains the original downward-compressor behavior. */
  mode?: DynamicsProcessorType;
}

export interface DelayParams {
  delayTime: number; // seconds
  feedback: number; // 0-1
  wetLevel: number; // 0-1
  dryLevel: number; // 0-1
  modulationRate?: number; // Hz
  modulationDepth?: number; // seconds
  /** Additional delay on the right channel, in seconds (0 = mono). */
  stereoSpread?: number;
}

/** Offline exercise-render parameters; rendered buffers use the calibrated worklet for playback. */
export interface SpatialProcessingParams {
  pan: number; // -1 (left) to 1 (right)
  width: number; // 0 (mono) to 1 (full stereo)
  correlation: number; // -1 to 1
  delayTime: number; // seconds, applied to one channel only
  delayChannel: 'left' | 'right';
}

/** Offline loudness normalization targets for Level & Loudness exercises. */
export interface LevelProcessingParams {
  targetLUFS: number;
  truePeak: number; // dBTP
  crestFactor: number; // true peak minus integrated loudness, in dB
}

export interface ConvolverParams {
  impulseResponse: Float32Array; // Mono or stereo IR
  wetLevel: number; // 0-1
  dryLevel: number; // 0-1
}

/** Deterministic synthetic room rendered through an impulse-response convolver. */
export interface ReverbParams {
  decayTime: number; // seconds
  preDelay: number; // seconds
  roomSize: number; // 0-1
  damping: number; // 0-1; higher values darken the late tail
  earlyReflectionLevel: number; // 0-1
  wetLevel: number; // 0-1
  dryLevel: number; // 0-1
  seed?: number;
}

export interface DistortionParams {
  type: DistortionType;
  drive: number; // 0-100
  tone: number; // 0-1 (lowpass on harmonics)
  level: number; // Output gain 0-1
  mix: number; // Dry/wet 0-1
}

export type DistortionType =
  'soft-clip' | 'hard-clip' | 'tube' | 'tape' | 'fuzz' | 'bitcrush' | 'foldback';

export interface OscillatorParams {
  type: OscillatorType;
  frequency: number; // Hz
  detune?: number; // Cents
  gain?: number; // 0-1
}

export type OscillatorType = 'sine' | 'square' | 'sawtooth' | 'triangle' | 'noise';

// ============================================================================
// Analysis Data
// ============================================================================

export interface AnalysisFrame {
  timestamp: number; // AudioContext.currentTime
  fft: Float32Array; // Magnitude spectrum (dB)
  waveform: Float32Array; // Time domain
  rms: number; // Linear
  peak: number; // Linear
  loudnessLUFS: number; // Integrated LUFS
  truePeak: number; // dBTP
  correlation: number; // -1 to 1 (stereo)
  spectralCentroid: number; // Hz
  spectralFlatness: number; // 0-1
}

// ============================================================================
// Worklet Messages
// ============================================================================

export type WorkletCommand =
  | { type: 'init'; sampleRate: number; blockSize: number; wasmBytes?: ArrayBuffer }
  | { type: 'set-biquad'; index: number; params: BiquadParams }
  | {
      type: 'set-biquad_params';
      index: number;
      filterType: number;
      frequency: number;
      q: number;
      gain: number;
    }
  | { type: 'set-compressor'; params: CompressorParams }
  | { type: 'set-delay'; params: DelayParams }
  | { type: 'set-convolver'; params: ConvolverParams }
  | { type: 'set-distortion'; params: DistortionParams }
  | { type: 'set-oscillator'; index: number; params: OscillatorParams }
  | { type: 'trigger-oscillator'; index: number; on: boolean }
  | { type: 'load-ir'; index: number; ir: Float32Array }
  | { type: 'bypass'; index: number; bypass: boolean }
  | { type: 'get-analysis' }
  | { type: 'reset' };

export type WorkletEvent =
  | { type: 'ready' }
  | { type: 'analysis'; data: AnalysisFrame }
  | { type: 'error'; message: string }
  | { type: 'log'; message: string };

// ============================================================================
// Exercise Audio
// ============================================================================

export interface ExerciseAudioSpec {
  sampleRate: number; // 48000 or 96000
  duration: number; // seconds
  channels: 1 | 2;
  reference: AudioBufferSpec; // Target sound
  test?: AudioBufferSpec; // Comparison sound (for A/B)
  processingChain: ProcessingNodeSpec[]; // For adjust-match mode
}

export interface AudioBufferSpec {
  generator: AudioGeneratorSpec;
  processingChain?: ProcessingNodeSpec[];
}

export type PitchTimbre = 'sine' | 'piano' | 'voice';
export type TimbreCategory = 'mic-placement' | 'amp-sim' | 'synth-patch' | 'instrument';
export type EverydaySourceCategory = 'household' | 'animal' | 'vehicle' | 'environment';

export interface MixTrackSpec {
  id: string;
  label: string;
  frequency: number;
  pan: number; // -1 to 1
  waveform?: OscillatorType;
  /** Optional per-track EQ used for frequency-conflict/masking exercises. */
  processing?: BiquadParams;
}

export type AudioGeneratorSpec =
  | {
      type: 'oscillator';
      params: OscillatorParams;
      duration: number;
      seed?: number;
      timbre?: PitchTimbre;
    }
  | {
      type: 'noise';
      color: 'white' | 'pink' | 'brown';
      duration: number;
      seed?: number;
      /** Optional deterministic transients for dynamics training. Times are seconds. */
      bursts?: { interval: number; duration: number; attack: number; release: number };
    }
  | { type: 'silence'; duration: number }
  | { type: 'file'; url: string; offset?: number; duration?: number }
  | {
      type: 'stem';
      stemId: string;
      category: TimbreCategory | EverydaySourceCategory;
      duration: number;
      seed?: number;
      /** Seeded generative variation applied around the source recording's timbre. */
      variation?: number;
    }
  | {
      type: 'mix';
      tracks: MixTrackSpec[];
      /** Track gains in dB, aligned with tracks. Supports 4-8 tracks. */
      levels: number[];
      duration: number;
      seed?: number;
    }
  | { type: 'impulse'; interval: number; count: number }
  | { type: 'sweep'; startFreq: number; endFreq: number; duration: number; log: boolean };

export interface ProcessingNodeSpec {
  type:
    | 'biquad'
    | 'compressor'
    | 'delay'
    | 'reverb'
    | 'convolver'
    | 'distortion'
    | 'gain'
    | 'spatial'
    | 'level';
  params:
    | BiquadParams
    | CompressorParams
    | DelayParams
    | SpatialProcessingParams
    | LevelProcessingParams
    | ReverbParams
    | ConvolverParams
    | DistortionParams
    | { gain: number };
  bypass?: boolean;
}

// ============================================================================
// Calibration
// ============================================================================

export interface CalibrationProfile {
  id: string;
  name: string;
  deviceId: string;
  headphoneModel?: string;
  compensationCurve: BiquadParams[];
  splOffsetDb: number;
  measuredAt: number;
  confidence: 'auto' | 'spl' | 'rew' | 'manual';
}

export interface AutoEQEntry {
  name: string;
  brand: string;
  model: string;
  year: number;
  compensation: BiquadParams[];
  source: string;
  confidence: number;
}

// ============================================================================
// Training Module Types
// ============================================================================

export interface ExerciseInstance {
  id: string;
  moduleId: string;
  seed: number;
  difficulty: DifficultyParams;
  reference: AudioBufferSpec;
  test: AudioBufferSpec;
  correctAnswer: 'A' | 'B';
  metadata: {
    generatedAt: number;
    generatorVersion: string;
    perceptualParams: Record<string, unknown>;
    [key: string]: unknown; // mode-specific fields (correctInterval, correctIndex, audio specs)
  };
}

export interface TrainingModule {
  id: string;
  domain: TrainingDomain;
  name: string;
  description: string;
  generateExercise(difficulty: DifficultyParams, seed: number): ExerciseInstance;
  getInteractionModes(): string[];
  createProgressionEngine(): ProgressionEngine;
  validateResponse(exercise: ExerciseInstance, response: UserResponse): boolean;
  estimateThreshold(history: Trial[]): ThresholdEstimate;
}

export interface ProgressionEngine {
  readonly moduleId: string;
  nextDifficulty(history: Trial[]): DifficultyParams;
  estimateThreshold(history: Trial[]): ThresholdEstimate;
  shouldAdvanceModule(history: Trial[]): boolean;
  serialize(): EngineState;
  deserialize(state: EngineState): ProgressionEngine;
}

export interface ProgressionEngineConstructor {
  new (): ProgressionEngine;
  deserialize(state: EngineState): ProgressionEngine;
}

// ============================================================================
// Audio Context Types
// ============================================================================

export type AudioContextLatencyCategory = 'interactive' | 'playback' | 'balanced';

// ============================================================================
// Diagnostic & Progress
// ============================================================================

export interface ThresholdEstimate {
  value: number; // Estimated threshold (JND)
  standardError: number; // Uncertainty
  trials: number; // Trials used
  confidence: number; // 0-1
  method: 'quest' | 'staircase' | 'afc' | 'fsrs' | 'frss' | 'custom';
}

export interface Trial {
  id: number;
  timestamp: number;
  moduleId: string;
  seed: number;
  difficulty: DifficultyParams;
  response: UserResponse;
  correct: boolean;
  reactionTime: number; // ms
  difficultyLevel: number; // Normalized 0-1
}

/** A completed training session, persisted separately from individual trials. */
export interface TrainingSession {
  id: string;
  moduleId: string;
  mode: string;
  startedAt: number;
  completedAt: number;
  totalTrials: number;
  correctTrials: number;
}

export type MixBalanceAssessment = 'too-loud' | 'too-quiet' | 'masked';

export type UserResponse =
  | { type: 'ab-choice'; choice: 'A' | 'B' }
  | { type: 'adjust-match'; params: Record<string, number> }
  | { type: 'multiple-choice'; index: number }
  | { type: 'forced-choice'; interval: number } // 1, 2, or 3
  | {
      type: 'mix-identification';
      interval: number;
      trackIndex: number;
      assessment: MixBalanceAssessment;
    };

export interface DifficultyParams {
  [key: string]: number | string | boolean | undefined;
}

export interface ModuleProgress {
  moduleId: string;
  domain: TrainingDomain;
  currentDifficulty: DifficultyParams;
  thresholdHistory: ThresholdEstimate[];
  totalTrials: number;
  correctTrials: number;
  lastTrained: number;
  streakDays: number;
  bestThreshold: ThresholdEstimate | null;
  engineState: EngineState;
}

export type EngineState = Record<string, unknown>;

export type DiagnosticDomain =
  | 'frequency'
  | 'dynamics'
  | 'spatial'
  | 'temporal'
  | 'spectral'
  | 'level'
  | 'pitch'
  | 'timbre-discrimination'
  | 'source-identification'
  | 'mix';

export type TrainingDomain = DiagnosticDomain | 'timbre';

export interface ModuleRecommendation {
  moduleId: string;
  priority: number; // 1 = highest
  reason: string;
  estimatedSessionsToImprove: number;
}

// ============================================================================
// User & Goals
// ============================================================================

export interface UserProfile {
  id: string;
  createdAt: number;
  calibrationProfiles: CalibrationProfile[];
  activeProfileId: string;
  goals: UserGoal[];
  preferences: UserPreferences;
  diagnosticResult?: DiagnosticResult;
}

export interface UserGoal {
  id: string;
  moduleId: string;
  targetThreshold?: number;
  targetDate?: number;
  priority: number;
}

export interface UserPreferences {
  theme: 'light' | 'dark' | 'system';
  defaultSampleRate: 48000 | 96000;
  sessionLengthMinutes: number;
  audioLatencyHint: 'interactive' | 'playback' | 'balanced';
  showPerceptualDescriptions: boolean;
  reducedMotion: boolean;
  highContrast: boolean;
}

export interface DiagnosticResult {
  userId: string;
  completedAt: number;
  calibrationProfileId: string;
  thresholds: Record<string, ThresholdEstimate>;
  recommendedModules: ModuleRecommendation[];
  estimatedSessionTime: number;
}

// ============================================================================
// Storage
// ============================================================================

export interface ExportBundle {
  version: number;
  exportedAt: number;
  user: UserProfile | null;
  modules: ModuleProgress[];
  trials: Trial[];
  sessions?: TrainingSession[];
}
