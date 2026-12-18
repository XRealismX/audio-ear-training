/**
 * Manual EQ Editor - Parametric EQ with frequency/gain/Q controls
 *
 * Provides a programmatic interface for an 8-band parametric EQ editor
 * with frequency, gain, Q, and filter type controls per band.
 */

import type { BiquadFilterType, BiquadParams } from '@/audio/types';

export const DEFAULT_EQ_BANDS = 8;

export interface EQBandConfig {
  index: number; // 0-7
  enabled: boolean;
  type: BiquadFilterType;
  frequency: number; // Hz
  gain: number; // dB
  Q: number; // Quality factor
}

export interface EQEditorState {
  bands: EQBandConfig[];
  masterBypass: boolean;
  soloBand: number | null;
}

/**
 * Default EQ band configurations (spread across frequency spectrum)
 */
export function createDefaultEQBands(): EQBandConfig[] {
  const defaultFrequencies = [60, 170, 350, 1000, 3500, 6000, 10000, 16000];

  return defaultFrequencies.map((freq, index) => ({
    index,
    enabled: false,
    type: 'peaking',
    frequency: freq,
    gain: 0,
    Q: 1.0,
  }));
}

/**
 * Frequency bounds for each filter type
 */
export const FREQUENCY_BOUNDS: Record<BiquadFilterType, { min: number; max: number }> = {
  lowpass: { min: 20, max: 20000 },
  highpass: { min: 20, max: 20000 },
  bandpass: { min: 20, max: 20000 },
  lowshelf: { min: 20, max: 20000 },
  highshelf: { min: 20, max: 20000 },
  peaking: { min: 20, max: 20000 },
  notch: { min: 20, max: 20000 },
  allpass: { min: 20, max: 20000 },
};

/**
 * Gain bounds
 */
export const GAIN_BOUNDS = { min: -24, max: 24 };

/**
 * Q bounds
 */
export const Q_BOUNDS = { min: 0.1, max: 30 };

/**
 * Validate and clamp EQ band parameters
 */
export function validateEQBand(band: Partial<EQBandConfig>): EQBandConfig {
  const validated: EQBandConfig = {
    index: band.index ?? 0,
    enabled: band.enabled ?? false,
    type: band.type ?? 'peaking',
    frequency: Math.max(
      FREQUENCY_BOUNDS[band.type ?? 'peaking'].min,
      Math.min(FREQUENCY_BOUNDS[band.type ?? 'peaking'].max, band.frequency ?? 1000)
    ),
    gain: Math.max(GAIN_BOUNDS.min, Math.min(GAIN_BOUNDS.max, band.gain ?? 0)),
    Q: Math.max(Q_BOUNDS.min, Math.min(Q_BOUNDS.max, band.Q ?? 1.0)),
  };

  return validated;
}

/**
 * Convert EQ bands to compensation curve format for audio engine
 */
export function eqBandsToCompensationCurve(bands: EQBandConfig[]): Array<{
  type: BiquadFilterType;
  frequency: number;
  Q: number;
  gain: number;
}> {
  return bands
    .filter((band) => band.enabled)
    .map((band) => ({
      type: band.type,
      frequency: band.frequency,
      Q: band.Q,
      gain: band.gain,
    }));
}

/**
 * Convert compensation curve to EQ bands
 */
export function compensationCurveToEQBands(curve: BiquadParams[]): EQBandConfig[] {
  const bands = createDefaultEQBands();

  curve.forEach((band, index) => {
    if (index < bands.length) {
      bands[index] = {
        ...bands[index],
        enabled: true,
        type: band.type,
        frequency: band.frequency,
        Q: band.Q,
        gain: band.gain,
      };
    }
  });

  return bands;
}

/**
 * Calculate combined frequency response of all enabled bands
 * Returns array of { frequency, magnitude } points for visualization
 */
export function calculateCombinedResponse(
  bands: EQBandConfig[],
  frequencies: number[] = generateLogFrequencies(20, 20000, 200)
): Array<{ frequency: number; magnitude: number }> {
  return frequencies.map((freq) => {
    let magnitude = 0;

    for (const band of bands) {
      if (!band.enabled) continue;

      const response = calculateBiquadResponse(freq, band);
      magnitude += response;
    }

    return { frequency: freq, magnitude };
  });
}

/**
 * Calculate single biquad filter response at a given frequency
 */
function calculateBiquadResponse(freq: number, band: EQBandConfig): number {
  const { type, frequency, Q, gain } = band;
  const w0 = (2 * Math.PI * frequency) / 48000;
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const A = Math.pow(10, gain / 40);
  const alpha = sinW0 / (2 * Q);

  let b0, b1, b2, a0, a1, a2;

  switch (type) {
    case 'peaking':
      b0 = 1 + alpha * A;
      b1 = -2 * cosW0;
      b2 = 1 - alpha * A;
      a0 = 1 + alpha / A;
      a1 = -2 * cosW0;
      a2 = 1 - alpha / A;
      break;
    case 'lowshelf':
      b0 = A * (A + 1 - (A - 1) * cosW0 + 2 * Math.sqrt(A) * alpha);
      b1 = 2 * A * (A - 1 - (A + 1) * cosW0);
      b2 = A * (A + 1 - (A - 1) * cosW0 - 2 * Math.sqrt(A) * alpha);
      a0 = A + 1 + (A - 1) * cosW0 + 2 * Math.sqrt(A) * alpha;
      a1 = -2 * (A - 1 + (A + 1) * cosW0);
      a2 = A + 1 - (A - 1) * cosW0 - 2 * Math.sqrt(A) * alpha;
      break;
    case 'highshelf':
      b0 = A * (A + 1 + (A - 1) * cosW0 + 2 * Math.sqrt(A) * alpha);
      b1 = -2 * A * (A - 1 + (A + 1) * cosW0);
      b2 = A * (A + 1 + (A - 1) * cosW0 - 2 * Math.sqrt(A) * alpha);
      a0 = A + 1 - (A - 1) * cosW0 + 2 * Math.sqrt(A) * alpha;
      a1 = 2 * (A - 1 - (A + 1) * cosW0);
      a2 = A + 1 - (A - 1) * cosW0 - 2 * Math.sqrt(A) * alpha;
      break;
    case 'lowpass':
      b0 = (1 - cosW0) / 2;
      b1 = 1 - cosW0;
      b2 = b0;
      a0 = 1 + alpha;
      a1 = -2 * cosW0;
      a2 = 1 - alpha;
      break;
    case 'highpass':
      b0 = (1 + cosW0) / 2;
      b1 = -(1 + cosW0);
      b2 = b0;
      a0 = 1 + alpha;
      a1 = -2 * cosW0;
      a2 = 1 - alpha;
      break;
    default:
      return 0;
  }

  // Normalize
  b0 /= a0;
  b1 /= a0;
  b2 /= a0;
  a1 /= a0;
  a2 /= a0;

  // Calculate magnitude response at freq
  const w = (2 * Math.PI * freq) / 48000;
  const cosW = Math.cos(w);
  const cos2W = Math.cos(2 * w);
  const sinW = Math.sin(w);
  const sin2W = Math.sin(2 * w);

  const numReal = b0 + b1 * cosW + b2 * cos2W;
  const numImag = -(b1 * sinW + b2 * sin2W);
  const denReal = 1 + a1 * cosW + a2 * cos2W;
  const denImag = -(a1 * sinW + a2 * sin2W);

  const numMag = Math.sqrt(numReal * numReal + numImag * numImag);
  const denMag = Math.sqrt(denReal * denReal + denImag * denImag);

  return 20 * Math.log10(numMag / denMag);
}

/**
 * Generate logarithmically spaced frequencies
 */
function generateLogFrequencies(min: number, max: number, count: number): number[] {
  const result: number[] = [];
  const logMin = Math.log(min);
  const logMax = Math.log(max);

  for (let i = 0; i < count; i++) {
    const logFreq = logMin + (logMax - logMin) * (i / (count - 1));
    result.push(Math.exp(logFreq));
  }

  return result;
}

/**
 * Export EQ state for saving
 */
export interface EQEditorExport {
  version: number;
  exportedAt: number;
  bands: EQBandConfig[];
  masterBypass: boolean;
}

export function exportEQState(state: EQEditorState): EQEditorExport {
  return {
    version: 1,
    exportedAt: Date.now(),
    bands: state.bands,
    masterBypass: state.masterBypass,
  };
}

export function importEQState(data: EQEditorExport): EQEditorState {
  return {
    bands: data.bands.map(validateEQBand),
    masterBypass: data.masterBypass ?? false,
    soloBand: null,
  };
}

/**
 * Frequency formatter for UI display
 */
export function formatFrequency(hz: number): string {
  if (hz >= 1000) {
    return `${(hz / 1000).toFixed(hz % 1000 === 0 ? 0 : 1)} kHz`;
  }
  return `${Math.round(hz)} Hz`;
}

/**
 * Gain formatter for UI display
 */
export function formatGain(db: number): string {
  const sign = db > 0 ? '+' : '';
  return `${sign}${db.toFixed(1)} dB`;
}

/**
 * Q formatter for UI display
 */
export function formatQ(q: number): string {
  return q.toFixed(q % 1 === 0 ? 0 : 1);
}
