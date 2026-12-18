/**
 * REW Import - Room EQ Wizard measurement file parser
 *
 * Supports parsing .frd (Frequency Response Data) and .txt exports
 * from Room EQ Wizard (REW) to generate compensation curves
 */

import type { BiquadParams } from '@/audio/types';

/**
 * REW .frd file format:
 * Each line: frequency magnitude phase
 * Example:
 * 20.00  85.5  -45.2
 * 21.00  85.3  -44.8
 * ...
 */

export interface REWMeasurementPoint {
  frequency: number; // Hz
  magnitude: number; // dB SPL
  phase: number; // degrees
}

export interface REWParseResult {
  points: REWMeasurementPoint[];
  sampleRate?: number;
  channelCount?: number;
  metadata: Record<string, string>;
}

/**
 * Parse REW .frd file content
 */
export function parseFRD(content: string): REWParseResult {
  const lines = content.trim().split('\n');
  const points: REWMeasurementPoint[] = [];
  const metadata: Record<string, string> = {};

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('*') || trimmed.startsWith('#')) {
      // Comment or metadata line
      if (trimmed.startsWith('*') || trimmed.startsWith('#')) {
        const metaMatch = trimmed.match(/^[*#]\s*(\w+)\s*[=:]\s*(.+)$/);
        if (metaMatch) {
          metadata[metaMatch[1].toLowerCase()] = metaMatch[2].trim();
        }
      }
      continue;
    }

    // Parse data line: frequency magnitude phase
    const parts = trimmed.split(/\s+/);
    if (parts.length >= 3) {
      const frequency = parseFloat(parts[0]);
      const magnitude = parseFloat(parts[1]);
      const phase = parseFloat(parts[2]);

      if (!isNaN(frequency) && !isNaN(magnitude) && !isNaN(phase)) {
        points.push({ frequency, magnitude, phase });
      }
    }
  }

  return { points, metadata };
}

/**
 * Parse REW .txt export (generic text format)
 */
export function parseREWTXT(content: string): REWParseResult {
  const lines = content.trim().split('\n');
  const points: REWMeasurementPoint[] = [];
  const metadata: Record<string, string> = {};

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    // Skip header/comment lines
    if (trimmed.startsWith('!') || trimmed.startsWith('#') || trimmed.startsWith('*')) {
      const metaMatch = trimmed.match(/^[#!*]\s*(\w+)\s*[=:]\s*(.+)$/);
      if (metaMatch) {
        metadata[metaMatch[1].toLowerCase()] = metaMatch[2].trim();
      }
      continue;
    }

    // Try parsing as tab/comma/space separated values
    const parts = trimmed.split(/[\t,\s]+/);
    if (parts.length >= 3) {
      const frequency = parseFloat(parts[0]);
      const magnitude = parseFloat(parts[1]);
      const phase = parseFloat(parts[2]);

      if (!isNaN(frequency) && !isNaN(magnitude) && !isNaN(phase)) {
        points.push({ frequency, magnitude, phase });
      }
    }
  }

  return { points, metadata };
}

/**
 * Auto-detect and parse REW file
 */
export function parseREWFile(content: string, filename: string): REWParseResult {
  const ext = filename.toLowerCase().split('.').pop();

  if (ext === 'frd') {
    return parseFRD(content);
  } else if (ext === 'txt') {
    return parseREWTXT(content);
  } else {
    // Try both parsers
    const frdResult = parseFRD(content);
    if (frdResult.points.length > 0) return frdResult;
    return parseREWTXT(content);
  }
}

/**
 * Generate compensation curve (inverse EQ) from REW measurement
 *
 * @param measurement - REW measurement points
 * @param targetCurve - Optional target response (flat by default)
 * @param maxBands - Maximum number of EQ bands to generate
 * @returns Array of biquad filter parameters for compensation
 */
export function generateCompensationCurve(
  measurement: REWParseResult,
  targetCurve: 'flat' | 'harman' | 'diffuse' = 'flat',
  maxBands: number = 8
): BiquadParams[] {
  const { points } = measurement;
  if (points.length < 10) {
    console.warn('Insufficient measurement points for compensation curve');
    return [];
  }

  // Sort by frequency
  points.sort((a, b) => a.frequency - b.frequency);

  // REW magnitudes are absolute dB SPL. Normalize around the median measured
  // level before inverting deviations; otherwise an 88 dB peak would produce
  // an invalid -88 dB filter instead of an -8 dB correction.
  const sortedMagnitudes = points.map((point) => point.magnitude).sort((a, b) => a - b);
  const middle = Math.floor(sortedMagnitudes.length / 2);
  const referenceDb =
    sortedMagnitudes.length % 2 === 0
      ? (sortedMagnitudes[middle - 1] + sortedMagnitudes[middle]) / 2
      : sortedMagnitudes[middle];
  const targetAdjustedPoints = applyTargetCurve(points, targetCurve);
  const deviations = targetAdjustedPoints.map((p) => ({
    frequency: p.frequency,
    deviation: p.magnitude - referenceDb,
  }));

  // Find significant peaks/dips using simple peak detection
  const significantPoints = findSignificantDeviations(deviations, 2.0); // 2dB threshold

  // Limit to max bands
  const selectedPoints = significantPoints.slice(0, maxBands);

  // Generate EQ bands to compensate
  const compensationBands: BiquadParams[] = selectedPoints.map((point) => ({
    type: 'peaking' as const,
    frequency: point.frequency,
    Q: calculateOptimalQ(point.frequency),
    gain: -point.deviation, // Invert to compensate
  }));

  return compensationBands;
}

/**
 * Find significant peaks and dips in frequency response
 */
function findSignificantDeviations(
  deviations: { frequency: number; deviation: number }[],
  thresholdDb: number
): { frequency: number; deviation: number }[] {
  const significant: { frequency: number; deviation: number }[] = [];

  for (let i = 1; i < deviations.length - 1; i++) {
    const prev = deviations[i - 1];
    const curr = deviations[i];
    const next = deviations[i + 1];

    // Check if this is a local peak or dip
    const isPeak = curr.deviation > prev.deviation && curr.deviation > next.deviation;
    const isDip = curr.deviation < prev.deviation && curr.deviation < next.deviation;

    if ((isPeak || isDip) && Math.abs(curr.deviation) >= thresholdDb) {
      significant.push({ frequency: curr.frequency, deviation: curr.deviation });
    }
  }

  // Sort by absolute deviation (most significant first)
  return significant.sort((a, b) => Math.abs(b.deviation) - Math.abs(a.deviation));
}

/**
 * Calculate optimal Q for a given frequency based on critical bands
 */
function calculateOptimalQ(frequency: number): number {
  // Use critical band rate approximation
  // Lower frequencies need lower Q, higher frequencies can use higher Q
  if (frequency < 200) return 0.5;
  if (frequency < 500) return 1.0;
  if (frequency < 1000) return 1.5;
  if (frequency < 2000) return 2.0;
  if (frequency < 5000) return 2.5;
  if (frequency < 10000) return 3.0;
  return 3.5;
}

/**
 * Apply target curve offset (Harman, Diffuse Field, etc.)
 */
function applyTargetCurve(
  points: REWMeasurementPoint[],
  targetCurve: string
): REWMeasurementPoint[] {
  // Simplified - in production, apply actual target curve data
  return points.map((p) => ({
    ...p,
    magnitude: p.magnitude - getTargetOffset(p.frequency, targetCurve),
  }));
}

function getTargetOffset(frequency: number, curve: string): number {
  // Simplified target curves
  switch (curve) {
    case 'harman':
      if (frequency < 100) return 3;
      if (frequency < 1000) return 1;
      if (frequency < 5000) return 0;
      return -2;
    case 'diffuse':
      if (frequency < 200) return 1;
      return -1;
    default:
      return 0;
  }
}

/**
 * Validate REW file content
 */
export function validateREWFile(
  content: string,
  filename: string
): { valid: boolean; error?: string } {
  if (!content || content.trim().length === 0) {
    return { valid: false, error: 'File is empty' };
  }

  const result = parseREWFile(content, filename);
  if (result.points.length < 5) {
    return { valid: false, error: 'Insufficient data points (minimum 5 required)' };
  }

  // Check frequency range
  const freqs = result.points.map((p) => p.frequency);
  const minFreq = Math.min(...freqs);
  const maxFreq = Math.max(...freqs);

  if (minFreq > 100) {
    return {
      valid: false,
      error: 'Measurement does not cover low frequencies (need data below 100 Hz)',
    };
  }
  if (maxFreq < 5000) {
    return {
      valid: false,
      error: 'Measurement does not cover high frequencies (need data above 5 kHz)',
    };
  }

  return { valid: true };
}

/**
 * Convert compensation curve to human-readable description
 */
export function describeCompensationCurve(bands: BiquadParams[]): string {
  if (bands.length === 0) return 'No compensation needed';

  const descriptions = bands.map((band) => {
    const dir = band.gain > 0 ? 'boost' : 'cut';
    const freq =
      band.frequency >= 1000
        ? `${(band.frequency / 1000).toFixed(1)} kHz`
        : `${Math.round(band.frequency)} Hz`;
    return `${Math.abs(band.gain).toFixed(1)} dB ${dir} at ${freq} (Q=${band.Q.toFixed(1)})`;
  });

  return descriptions.join('; ');
}
