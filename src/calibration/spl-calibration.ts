/**
 * SPL Calibration - Sound Pressure Level calibration flow
 *
 * Guides user through measuring SPL with a meter app/hardware meter
 * while playing -20 dBFS pink noise reference signal
 */

/**
 * Reference levels for different use cases
 */
export const REFERENCE_LEVELS = {
  filmBroadcast: 83, // dB SPL C-weighted (SMPTE RP200)
  musicProduction: 79, // dB SPL C-weighted (K-20 / EBU R128)
  homeListening: 76, // dB SPL C-weighted (typical)
} as const;

export type ReferenceLevelKey = keyof typeof REFERENCE_LEVELS;

/**
 * SPL Calibration configuration
 */
export interface SPLCalibrationConfig {
  referenceLevel: ReferenceLevelKey;
  testDurationSeconds: number;
  pinkNoiseLevelDBFS: number; // -20 dBFS standard
}

/**
 * SPL Calibration result
 */
export interface SPLCalibrationResult {
  measuredSPL: number; // dB SPL measured by user
  referenceLevel: number; // Target reference level (dB SPL)
  splOffsetDb: number; // Calculated offset (measured - reference)
  testDurationSeconds: number;
  timestamp: number;
  referenceLevelKey: ReferenceLevelKey;
}

/**
 * Generate pink noise buffer at specified level
 * Returns AudioBuffer with -20 dBFS RMS pink noise
 */
export function generatePinkNoiseBuffer(
  audioContext: AudioContext,
  durationSeconds: number = 3,
  levelDBFS: number = -20
): AudioBuffer {
  const sampleRate = audioContext.sampleRate;
  const length = sampleRate * durationSeconds;
  const buffer = audioContext.createBuffer(2, length, sampleRate);

  // Generate pink noise using Paul Kellet's algorithm
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let b0 = 0,
      b1 = 0,
      b2 = 0,
      b3 = 0,
      b4 = 0,
      b5 = 0,
      b6 = 0;

    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.969 * b2 + white * 0.153852;
      b3 = 0.8665 * b3 + white * 0.3104856;
      b4 = 0.55 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.016898;
      data[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362;
      b6 = white * 0.115926;
    }
  }

  // Normalize the generated signal to the requested RMS level. Scaling by
  // 0.1 alone does not guarantee -20 dBFS RMS for a random noise sequence.
  let sumSquares = 0;
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      sumSquares += data[i] * data[i];
    }
  }
  const currentRms = Math.sqrt(sumSquares / (length * 2));
  const targetRms = Math.pow(10, levelDBFS / 20);
  const normalization = currentRms > 0 ? targetRms / currentRms : 0;
  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      data[i] *= normalization;
    }
  }

  return buffer;
}

/**
 * Calculate SPL offset from measured value
 *
 * @param measuredSPL - User's SPL meter reading (dB SPL)
 * @param referenceLevelKey - Target reference level
 * @returns Offset in dB to apply to master gain
 */
export function calculateSPLOffset(
  measuredSPL: number,
  referenceLevelKey: ReferenceLevelKey = 'musicProduction'
): number {
  const targetSPL = REFERENCE_LEVELS[referenceLevelKey];
  // If measured SPL is higher than target, we need to reduce gain (negative offset)
  // Offset = measured - target (positive means we're too loud, need to reduce)
  return measuredSPL - targetSPL;
}

/**
 * Apply SPL offset as master gain adjustment
 *
 * @param offsetDb - SPL offset in dB (positive = too loud, reduce gain)
 * @returns Linear gain multiplier (0.0 - 1.0+)
 */
export function splOffsetToGain(offsetDb: number): number {
  // Apply inverse: if offset is +3dB (too loud), we need -3dB gain
  const gainDb = -offsetDb;
  return Math.pow(10, gainDb / 20);
}

/**
 * SPL Calibration step states for UI
 */
export type SPLCalibrationStep = 'instruction' | 'playing' | 'measurement' | 'result';

/**
 * SPL Calibration instructions for UI
 */
export const SPL_CALIBRATION_INSTRUCTIONS = {
  instruction: `
    We'll play pink noise at a known digital level (-20 dBFS).
    Measure the SPL at your ear position using an SPL meter app or hardware meter.
    
    Recommended apps:
    - NIOSH SLM (iOS) - free, calibrated
    - Decibel X (iOS/Android) - free
    - SPL Meter - various platforms
    
    Settings: C-weighting, Slow response
  `,
  playing: `
    Playing -20 dBFS pink noise for 10 seconds...
    Hold your SPL meter at ear position.
  `,
  measurement: `
    Enter the measured SPL value (dB SPL) from your meter:
  `,
  result: `
    Calibration complete! Your SPL offset has been calculated and applied.
  `,
};

/**
 * Validate measured SPL value
 */
export function validateMeasuredSPL(value: number): { valid: boolean; error?: string } {
  if (isNaN(value)) {
    return { valid: false, error: 'Please enter a number' };
  }
  if (value < 40 || value > 120) {
    return { valid: false, error: 'SPL value out of range (40-120 dB)' };
  }
  return { valid: true };
}

/**
 * Create default SPL calibration config
 */
export function createDefaultSPLConfig(): SPLCalibrationConfig {
  return {
    referenceLevel: 'musicProduction',
    testDurationSeconds: 10,
    pinkNoiseLevelDBFS: -20,
  };
}
