import type { ConvolverParams, ReverbParams } from '../../types';
import { mulberry32 } from '@/progression/rng';

/** Radix-2 in-place FFT used for offline, non-real-time convolution. */
function fft(real: Float64Array, imaginary: Float64Array, inverse = false): void {
  const length = real.length;
  for (let index = 1, reversed = 0; index < length; index++) {
    let bit = length >> 1;
    while (reversed & bit) {
      reversed ^= bit;
      bit >>= 1;
    }
    reversed ^= bit;
    if (index < reversed) {
      [real[index], real[reversed]] = [real[reversed], real[index]];
      [imaginary[index], imaginary[reversed]] = [imaginary[reversed], imaginary[index]];
    }
  }

  for (let blockLength = 2; blockLength <= length; blockLength <<= 1) {
    const angle = ((inverse ? 2 : -2) * Math.PI) / blockLength;
    const stepReal = Math.cos(angle);
    const stepImaginary = Math.sin(angle);
    for (let block = 0; block < length; block += blockLength) {
      let twiddleReal = 1;
      let twiddleImaginary = 0;
      for (let offset = 0; offset < blockLength / 2; offset++) {
        const even = block + offset;
        const odd = even + blockLength / 2;
        const oddReal = real[odd] * twiddleReal - imaginary[odd] * twiddleImaginary;
        const oddImaginary = real[odd] * twiddleImaginary + imaginary[odd] * twiddleReal;
        real[odd] = real[even] - oddReal;
        imaginary[odd] = imaginary[even] - oddImaginary;
        real[even] += oddReal;
        imaginary[even] += oddImaginary;
        const nextTwiddleReal = twiddleReal * stepReal - twiddleImaginary * stepImaginary;
        twiddleImaginary = twiddleReal * stepImaginary + twiddleImaginary * stepReal;
        twiddleReal = nextTwiddleReal;
      }
    }
  }

  if (inverse) {
    for (let index = 0; index < length; index++) {
      real[index] /= length;
      imaginary[index] /= length;
    }
  }
}

/** Convolve only the portion audible inside the source buffer. */
export function applyImpulseResponse(
  samples: Float32Array,
  impulseResponse: Float32Array
): Float32Array {
  if (impulseResponse.length === 0) return new Float32Array(samples.length);
  const convolutionLength = samples.length + impulseResponse.length - 1;
  let fftLength = 1;
  while (fftLength < convolutionLength) fftLength <<= 1;

  const signalReal = new Float64Array(fftLength);
  const signalImaginary = new Float64Array(fftLength);
  const irReal = new Float64Array(fftLength);
  const irImaginary = new Float64Array(fftLength);
  signalReal.set(samples);
  irReal.set(impulseResponse);
  fft(signalReal, signalImaginary);
  fft(irReal, irImaginary);

  for (let index = 0; index < fftLength; index++) {
    const real = signalReal[index] * irReal[index] - signalImaginary[index] * irImaginary[index];
    const imaginary =
      signalReal[index] * irImaginary[index] + signalImaginary[index] * irReal[index];
    signalReal[index] = real;
    signalImaginary[index] = imaginary;
  }
  fft(signalReal, signalImaginary, true);

  const output = new Float32Array(samples.length);
  for (let index = 0; index < output.length; index++) output[index] = signalReal[index];
  return output;
}

/** Build a deterministic room IR with early reflections and a damped -60 dB tail. */
export function generateRoomImpulseResponse(
  params: ReverbParams,
  sampleRate: number
): Float32Array {
  const preDelaySamples = Math.max(0, Math.round(params.preDelay * sampleRate));
  const decaySamples = Math.max(1, Math.round(params.decayTime * sampleRate));
  const impulseResponse = new Float32Array(preDelaySamples + decaySamples);
  const rng = mulberry32(params.seed ?? 1);
  const dampingCoefficient = Math.max(0.01, 1 - Math.min(1, Math.max(0, params.damping)) * 0.97);
  let dampedNoise = 0;

  for (let index = 0; index < decaySamples; index++) {
    const white = rng() * 2 - 1;
    dampedNoise += dampingCoefficient * (white - dampedNoise);
    const envelope = Math.exp((-6.907755 * index) / decaySamples);
    impulseResponse[preDelaySamples + index] = dampedNoise * envelope * 0.2;
  }

  const earlyTimes = [0, 0.007, 0.013, 0.023, 0.037];
  earlyTimes.forEach((time, index) => {
    const roomScale = 0.5 + Math.min(1, Math.max(0, params.roomSize));
    const offset = preDelaySamples + Math.round(time * roomScale * sampleRate);
    if (offset >= impulseResponse.length) return;
    const reflection = params.earlyReflectionLevel * (index === 0 ? 1 : 0.7 / index);
    impulseResponse[offset] += index % 2 === 0 ? reflection : -reflection;
  });

  let energy = 0;
  for (const sample of impulseResponse) energy += sample * sample;
  if (energy > 0) {
    const normalization = 0.35 / Math.sqrt(energy);
    for (let index = 0; index < impulseResponse.length; index++) {
      impulseResponse[index] *= normalization;
    }
  }
  return impulseResponse;
}

export function applyReverb(
  samples: Float32Array,
  params: ReverbParams,
  sampleRate: number
): Float32Array {
  const impulseResponse = generateRoomImpulseResponse(params, sampleRate);
  const wet = applyImpulseResponse(samples, impulseResponse);
  // FFT round-off can leave tiny values before the first causal IR tap.
  const preDelaySamples = Math.min(
    wet.length,
    Math.max(0, Math.round(params.preDelay * sampleRate))
  );
  wet.fill(0, 0, preDelaySamples);
  const output = new Float32Array(samples.length);
  for (let index = 0; index < samples.length; index++) {
    output[index] = samples[index] * params.dryLevel + wet[index] * params.wetLevel;
  }
  return output;
}

export function applyConvolver(samples: Float32Array, params: ConvolverParams): Float32Array {
  const wet = applyImpulseResponse(samples, params.impulseResponse);
  const output = new Float32Array(samples.length);
  for (let index = 0; index < samples.length; index++) {
    output[index] = samples[index] * params.dryLevel + wet[index] * params.wetLevel;
  }
  return output;
}
