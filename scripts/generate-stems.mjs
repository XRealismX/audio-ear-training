// Regenerate the small, original mono source recordings used by Timbre training.
// The app fetches these WAV files at audio initialization; no remote assets are used.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const SAMPLE_RATE = 48000;
const DURATION = 0.75;
const STEMS = [
  ['close-mic', 'mic-placement', 146.83],
  ['off-axis', 'mic-placement', 146.83],
  ['far-room', 'mic-placement', 146.83],
  ['ambient-rear', 'mic-placement', 146.83],
  ['clean-warm', 'amp-sim', 110],
  ['edge-crunch', 'amp-sim', 123.47],
  ['bright-lead', 'amp-sim', 130.81],
  ['fuzz-square', 'amp-sim', 98],
  ['warm-pad', 'synth-patch', 220],
  ['soft-pluck', 'synth-patch', 246.94],
  ['bright-supersaw', 'synth-patch', 261.63],
  ['bass-square', 'synth-patch', 82.41],
  ['instrument-piano', 'instrument', 261.63],
  ['instrument-guitar', 'instrument', 196],
  ['instrument-bass', 'instrument', 82.41],
  ['instrument-drums', 'instrument', 65],
];

function random(seed) {
  return () => {
    let value = (seed += 0x6d2b79f5);
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function renderSamples(stem, index) {
  const [id, category, frequency] = stem;
  const rng = random(index * 7919 + 17);
  const length = Math.round(SAMPLE_RATE * DURATION);
  const samples = new Float32Array(length);
  let phase = rng() * Math.PI * 2;
  let filteredNoise = 0;
  for (let sampleIndex = 0; sampleIndex < length; sampleIndex++) {
    const time = sampleIndex / SAMPLE_RATE;
    const attack = Math.min(1, time / (category === 'synth-patch' ? 0.025 : 0.004));
    const release = Math.min(1, (DURATION - time) / 0.08);
    const envelope = attack * release * (category === 'amp-sim' ? 0.9 : Math.exp(-time * 0.8));
    let sample = 0;
    const harmonicCount = id.includes('bass') ? 5 : 10;
    for (let harmonic = 1; harmonic <= harmonicCount; harmonic++) {
      let weight = 1 / Math.pow(harmonic, id.includes('warm') ? 1.5 : 1.05);
      if (id.includes('clean') && harmonic % 2 === 0) weight *= 0.35;
      if (id.includes('square') && harmonic % 2 === 0) weight = 0;
      if (
        (id.includes('off-axis') || id.includes('far') || id.includes('ambient')) &&
        harmonic > 3
      ) {
        weight *= 0.25;
      }
      const detune = id.includes('supersaw') ? 1 + ((harmonic % 3) - 1) * 0.003 : 1;
      sample += Math.sin(phase * harmonic * detune + harmonic * 0.04) * weight;
    }
    filteredNoise += 0.02 * (rng() * 2 - 1 - filteredNoise);
    if (id.includes('drums')) {
      sample = filteredNoise * 8 * Math.exp(-time * 14) + Math.sin(phase) * Math.exp(-time * 9) * 2;
    } else if (id.includes('fuzz') || id.includes('lead') || id.includes('crunch')) {
      sample = Math.tanh(sample * (id.includes('fuzz') ? 3.5 : 1.8));
    } else {
      sample = Math.tanh(sample * 0.65) + filteredNoise * (id.includes('ambient') ? 0.8 : 0.15);
    }
    samples[sampleIndex] = sample * envelope * 0.5;
    phase += (2 * Math.PI * frequency) / SAMPLE_RATE;
  }
  return samples;
}

function wav(samples) {
  const bytesPerSample = 3;
  const buffer = Buffer.alloc(44 + samples.length * bytesPerSample);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(buffer.length - 8, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(SAMPLE_RATE, 24);
  buffer.writeUInt32LE(SAMPLE_RATE * bytesPerSample, 28);
  buffer.writeUInt16LE(bytesPerSample, 32);
  buffer.writeUInt16LE(24, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(samples.length * bytesPerSample, 40);
  samples.forEach((sample, index) => {
    const value = Math.max(-1, Math.min(1, sample));
    const quantized = Math.round(value * 8388607);
    buffer.writeUIntLE(quantized < 0 ? quantized + 0x1000000 : quantized, 44 + index * 3, 3);
  });
  return buffer;
}

const output = join(process.cwd(), 'public', 'stems');
mkdirSync(output, { recursive: true });
for (const [index, stem] of STEMS.entries()) {
  writeFileSync(join(output, `${stem[0]}.wav`), wav(renderSamples(stem, index)));
}
console.log(`Generated ${STEMS.length} source stems in public/stems`);
