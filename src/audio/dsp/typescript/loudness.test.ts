import { describe, expect, it } from 'vitest';
import { analyzeLoudness, calculateIntegratedLUFS, measureTruePeakDbTP } from './loudness';

function sine(amplitude: number, seconds = 3, sampleRate = 48000): Float32Array {
  const samples = new Float32Array(Math.round(seconds * sampleRate));
  for (let index = 0; index < samples.length; index++) {
    samples[index] = amplitude * Math.sin((2 * Math.PI * 1000 * index) / sampleRate);
  }
  return samples;
}

describe('BS.1770 loudness analysis', () => {
  it('measures a known sine, channel summation, gain changes, true peak, and silence', () => {
    const mono = sine(0.5);
    const monoMeasurement = analyzeLoudness([mono], 48000);

    // -9.0309 dBFS RMS + 0.6977 dB K-weighting at 1 kHz - 0.691 LU offset.
    expect(monoMeasurement.integratedLUFS).toBeCloseTo(-9.0242, 3);
    expect(monoMeasurement.truePeak).toBeCloseTo(-6.0206, 1);
    expect(monoMeasurement.crestFactor).toBeCloseTo(
      monoMeasurement.truePeak - monoMeasurement.integratedLUFS,
      10
    );

    const stereoLUFS = calculateIntegratedLUFS([mono, mono], 48000);
    expect(stereoLUFS - monoMeasurement.integratedLUFS).toBeCloseTo(3.0103, 2);

    const quieter = mono.map((sample) => sample * 0.5);
    const quieterMeasurement = analyzeLoudness([quieter], 48000);
    expect(quieterMeasurement.integratedLUFS - monoMeasurement.integratedLUFS).toBeCloseTo(
      -6.0206,
      2
    );
    expect(quieterMeasurement.truePeak - monoMeasurement.truePeak).toBeCloseTo(-6.0206, 2);
    expect(measureTruePeakDbTP([quieter], 48000)).toBeCloseTo(-12.0412, 1);

    const silence = analyzeLoudness([new Float32Array(48000)], 48000);
    expect(silence.integratedLUFS).toBe(Number.NEGATIVE_INFINITY);
    expect(silence.truePeak).toBe(Number.NEGATIVE_INFINITY);
    expect(silence.crestFactor).toBe(0);
  });
});
