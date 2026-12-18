/** BS.1770-style K-weighted integrated loudness and oversampled peak analysis. */

export interface LoudnessMeasurement {
  integratedLUFS: number;
  truePeak: number;
  /** True peak minus integrated loudness, in dB. */
  crestFactor: number;
}

interface BiquadCoefficients {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

const ABSOLUTE_GATE_LUFS = -70;
const RELATIVE_GATE_LU = -10;
const LOUDNESS_OFFSET = -0.691;

function highShelfCoefficients(sampleRate: number): BiquadCoefficients {
  if (sampleRate === 48000) {
    return {
      b0: 1.53512485958697,
      b1: -2.69169618940638,
      b2: 1.19839281085285,
      a1: -1.69065929318241,
      a2: 0.73248077421585,
    };
  }

  const gainDb = 3.999843853973347;
  const frequency = 1681.974450955533;
  const q = 0.7071752369554196;
  const amplitude = 10 ** (gainDb / 40);
  const omega = (2 * Math.PI * frequency) / sampleRate;
  const cosine = Math.cos(omega);
  const alpha = Math.sin(omega) / (2 * q);
  const twoRootAmplitudeAlpha = 2 * Math.sqrt(amplitude) * alpha;
  const a0 = amplitude + 1 - (amplitude - 1) * cosine + twoRootAmplitudeAlpha;
  return {
    b0: (amplitude * (amplitude + 1 + (amplitude - 1) * cosine + twoRootAmplitudeAlpha)) / a0,
    b1: (-2 * amplitude * (amplitude - 1 + (amplitude + 1) * cosine)) / a0,
    b2: (amplitude * (amplitude + 1 + (amplitude - 1) * cosine - twoRootAmplitudeAlpha)) / a0,
    a1: (2 * (amplitude - 1 - (amplitude + 1) * cosine)) / a0,
    a2: (amplitude + 1 - (amplitude - 1) * cosine - twoRootAmplitudeAlpha) / a0,
  };
}

function highPassCoefficients(sampleRate: number): BiquadCoefficients {
  if (sampleRate === 48000) {
    return {
      b0: 1,
      b1: -2,
      b2: 1,
      a1: -1.99004745483398,
      a2: 0.99007225036621,
    };
  }

  const frequency = 38.13547087613982;
  const q = 0.5003270373253953;
  const omega = (2 * Math.PI * frequency) / sampleRate;
  const cosine = Math.cos(omega);
  const alpha = Math.sin(omega) / (2 * q);
  const a0 = 1 + alpha;
  return {
    b0: (1 + cosine) / (2 * a0),
    b1: -(1 + cosine) / a0,
    b2: (1 + cosine) / (2 * a0),
    a1: (-2 * cosine) / a0,
    a2: (1 - alpha) / a0,
  };
}

function filterInPlace(samples: Float32Array, coefficients: BiquadCoefficients): void {
  const { b0, b1, b2, a1, a2 } = coefficients;
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let index = 0; index < samples.length; index++) {
    const x0 = samples[index];
    const y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
    samples[index] = y0;
  }
}

function channelWeight(channel: number): number {
  return channel === 3 || channel === 4 ? 1.41 : 1;
}

function energyToLUFS(energy: number): number {
  return energy > 0 ? LOUDNESS_OFFSET + 10 * Math.log10(energy) : Number.NEGATIVE_INFINITY;
}

/** Integrated loudness using 400 ms blocks, 75% overlap, and both BS.1770 gates. */
export function calculateIntegratedLUFS(
  channels: readonly Float32Array[],
  sampleRate: number
): number {
  if (channels.length === 0 || !Number.isFinite(sampleRate) || sampleRate <= 0) {
    return Number.NEGATIVE_INFINITY;
  }
  const length = Math.min(...channels.map((channel) => channel.length));
  const blockSize = Math.round(0.4 * sampleRate);
  const hopSize = Math.round(0.1 * sampleRate);
  if (!Number.isFinite(length) || length < blockSize || blockSize <= 0 || hopSize <= 0) {
    return Number.NEGATIVE_INFINITY;
  }

  const weighted = channels.map((channel) => {
    const copy = channel.slice(0, length);
    filterInPlace(copy, highShelfCoefficients(sampleRate));
    filterInPlace(copy, highPassCoefficients(sampleRate));
    return copy;
  });
  const blockEnergies: number[] = [];
  for (let start = 0; start + blockSize <= length; start += hopSize) {
    let energy = 0;
    for (let channel = 0; channel < weighted.length; channel++) {
      const samples = weighted[channel];
      let squareSum = 0;
      for (let index = start; index < start + blockSize; index++) {
        squareSum += samples[index] * samples[index];
      }
      energy += channelWeight(channel) * (squareSum / blockSize);
    }
    blockEnergies.push(energy);
  }

  const absoluteGated = blockEnergies.filter((energy) => energyToLUFS(energy) > ABSOLUTE_GATE_LUFS);
  if (absoluteGated.length === 0) return Number.NEGATIVE_INFINITY;
  const ungatedMean = absoluteGated.reduce((sum, energy) => sum + energy, 0) / absoluteGated.length;
  const relativeGate = energyToLUFS(ungatedMean) + RELATIVE_GATE_LU;
  const gated = absoluteGated.filter(
    (energy) => energyToLUFS(energy) > Math.max(ABSOLUTE_GATE_LUFS, relativeGate)
  );
  if (gated.length === 0) return Number.NEGATIVE_INFINITY;
  return energyToLUFS(gated.reduce((sum, energy) => sum + energy, 0) / gated.length);
}

/** Four-times oversampled peak using cubic interpolation between adjacent samples. */
export function measureTruePeakDbTP(channels: readonly Float32Array[], sampleRate: number): number {
  void sampleRate;
  let peak = 0;
  for (const samples of channels) {
    for (let index = 0; index < samples.length; index++) {
      peak = Math.max(peak, Math.abs(samples[index]));
      if (index + 1 >= samples.length) continue;
      const p0 = samples[Math.max(0, index - 1)];
      const p1 = samples[index];
      const p2 = samples[index + 1];
      const p3 = samples[Math.min(samples.length - 1, index + 2)];
      for (let phase = 1; phase < 4; phase++) {
        const t = phase / 4;
        const t2 = t * t;
        const t3 = t2 * t;
        const interpolated =
          0.5 *
          (2 * p1 +
            (-p0 + p2) * t +
            (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
            (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
        peak = Math.max(peak, Math.abs(interpolated));
      }
    }
  }
  return peak > 0 ? 20 * Math.log10(peak) : Number.NEGATIVE_INFINITY;
}

function scaleChannels(channels: Float32Array[], gain: number): void {
  for (const samples of channels) {
    for (let index = 0; index < samples.length; index++) samples[index] *= gain;
  }
}

/** Normalize program loudness, then bound or introduce a short deterministic peak. */
export function normalizeLevel(
  channels: Float32Array[],
  sampleRate: number,
  targetLUFS: number,
  targetTruePeak: number
): void {
  if (channels.length === 0 || channels[0].length === 0) return;
  const desiredPeak = 10 ** (targetTruePeak / 20) * 0.97;
  const peakIndex = Math.floor(channels[0].length / 2);

  for (let iteration = 0; iteration < 4; iteration++) {
    const loudness = calculateIntegratedLUFS(channels, sampleRate);
    if (Number.isFinite(loudness)) {
      scaleChannels(channels, 10 ** ((targetLUFS - loudness) / 20));
    }

    let samplePeak = 0;
    for (const samples of channels) {
      for (let index = 0; index < samples.length; index++) {
        const magnitude = Math.abs(samples[index]);
        if (magnitude > desiredPeak) samples[index] = Math.sign(samples[index]) * desiredPeak;
        samplePeak = Math.max(samplePeak, Math.min(magnitude, desiredPeak));
      }
    }

    if (samplePeak < desiredPeak * 0.995) {
      for (const samples of channels) {
        for (let offset = -4; offset <= 4; offset++) {
          const index = peakIndex + offset;
          if (index < 0 || index >= samples.length) continue;
          const envelope = Math.cos((offset / 9) * Math.PI) ** 2;
          samples[index] = desiredPeak * envelope;
        }
      }
    }
  }

  // Cubic interpolation scales linearly with the buffer, so this final trim
  // removes the deliberate headroom and any residual inter-sample peak error.
  const renderedTruePeak = measureTruePeakDbTP(channels, sampleRate);
  if (Number.isFinite(renderedTruePeak)) {
    scaleChannels(channels, 10 ** ((targetTruePeak - renderedTruePeak) / 20));
  }
}

export function analyzeLoudness(
  channels: readonly Float32Array[],
  sampleRate: number
): LoudnessMeasurement {
  const integratedLUFS = calculateIntegratedLUFS(channels, sampleRate);
  const truePeak = measureTruePeakDbTP(channels, sampleRate);
  return {
    integratedLUFS,
    truePeak,
    crestFactor:
      Number.isFinite(integratedLUFS) && Number.isFinite(truePeak) ? truePeak - integratedLUFS : 0,
  };
}
