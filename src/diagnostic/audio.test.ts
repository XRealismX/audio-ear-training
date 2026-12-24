import { describe, expect, it } from 'vitest';
import { calculateIntegratedLUFS } from '@/audio/dsp/typescript/loudness';
import {
  DIAGNOSTIC_EXAMPLE_SEED,
  deriveSourceCharacter,
  renderDiagnosticExercise,
  renderDiagnosticReference,
} from './audio';
import {
  DOMAIN_TESTS,
  getDomainSpec,
  getReferenceInterval,
  type DiagnosticExercise,
} from './domain-tests';

function channels(buffer: AudioBuffer): Float32Array[] {
  return Array.from({ length: buffer.numberOfChannels }, (_, channel) =>
    buffer.getChannelData(channel)
  );
}

function gainReductionDb(exercise: DiagnosticExercise): number {
  const context = new AudioContext();
  const buffers = renderDiagnosticExercise(context, exercise);
  const reference = buffers[exercise.correctAnswer === 'A' ? 'B' : 'A']!;
  const test = buffers[exercise.correctAnswer]!;
  return (
    calculateIntegratedLUFS(channels(reference), context.sampleRate) -
    calculateIntegratedLUFS(channels(test), context.sampleRate)
  );
}

describe('diagnostic audio', () => {
  it('renders the requested dynamics gain-reduction JND', () => {
    const spec = getDomainSpec('dynamics');
    for (const level of [0.1, 0.5, 0.9]) {
      const exercise = spec.generateExercise(level, 42);
      const renderedReduction = gainReductionDb(exercise);
      expect(Math.abs(renderedReduction - Number(exercise.stimulus.gainReductionDb))).toBeLessThan(
        0.25
      );
    }
  });

  it('renders coherent timbre-discrimination matches, single-buffer source-id, and multitrack balance changes', () => {
    const context = new AudioContext();
    for (const level of [0, 0.5, 1]) {
      for (let seed = 1; seed <= 8; seed++) {
        const exercise = getDomainSpec('timbre-discrimination').generateExercise(level, seed);
        const buffers = renderDiagnosticExercise(context, exercise);
        const sameAudio = channels(buffers.A!).every((channel, index) =>
          channel.every(
            (sample, sampleIndex) => sample === buffers.B!.getChannelData(index)[sampleIndex]
          )
        );
        expect(sameAudio).toBe(exercise.stimulus.match === 'same');
        expect(exercise.correctAnswer).toBe(sameAudio ? 'A' : 'B');
      }
    }

    const sourceId = getDomainSpec('source-identification').generateExercise(0.5, 7);
    const idBuffers = renderDiagnosticExercise(context, sourceId);
    expect(Object.keys(idBuffers)).toEqual(['1']);
    const idPreview = renderDiagnosticReference(context, 'source-identification', 7);
    const idChannels = channels(idBuffers['1']!);
    const idPreviewChannels = channels(idPreview);
    expect(idChannels.some((channel) => channel.some((sample) => sample !== 0))).toBe(true);
    for (let c = 0; c < idChannels.length; c++) {
      expect(idChannels[c].every((s, i) => s === idPreviewChannels[c][i])).toBe(true);
    }

    const mix = getDomainSpec('mix').generateExercise(0.5, 42, {
      balanceLevel: 0.3,
      maskingLevel: 0.7,
      focus: 'balance',
    });
    const buffers = renderDiagnosticExercise(context, mix);
    expect(buffers.A).not.toEqual(buffers.B);
    expect(channels(buffers.A!).some((channel) => channel.some((sample) => sample !== 0))).toBe(
      true
    );
  });

  it('matches pitch direction to the detuned oscillator', () => {
    const spec = getDomainSpec('pitch');
    for (let seed = 1; seed <= 20; seed++) {
      const exercise = spec.generateExercise(0.5, seed);
      const base = Number(exercise.stimulus.baseFreq);
      const detuned = Number(exercise.stimulus.detunedFreq);
      if (exercise.testDescription.endsWith('flat)')) {
        expect(detuned).toBeLessThan(base);
      } else {
        expect(detuned).toBeGreaterThan(base);
      }
    }
  });

  it('varies source character between consecutive trials', () => {
    // Battery seeds for consecutive trials within one domain differ by 1
    // (seedBase + domainIndex * 10000 + trialCounter).
    let sameCharacter = 0;
    let prev = deriveSourceCharacter(10001);
    for (let trial = 2; trial <= 25; trial++) {
      const next = deriveSourceCharacter(10000 + trial);
      if (next.color === prev.color && next.duration === prev.duration) {
        sameCharacter++;
      }
      prev = next;
    }
    // Weighted color + stepped duration: most consecutive pairs should differ.
    expect(sameCharacter).toBeLessThan(8);
  });

  it('renders a non-silent reference preview matching the exercise reference buffer for every domain', () => {
    const context = new AudioContext();
    for (const spec of DOMAIN_TESTS) {
      const preview = renderDiagnosticReference(context, spec.domain, DIAGNOSTIC_EXAMPLE_SEED);
      expect(preview.numberOfChannels, `${spec.domain} channels`).toBe(2);
      expect(preview.length, `${spec.domain} length`).toBeGreaterThan(0);
      const previewChannels = channels(preview);
      expect(
        previewChannels.some((channel) => channel.some((sample) => sample !== 0)),
        `${spec.domain} should not be silent`
      ).toBe(true);

      const exercise = spec.generateExercise(0.15, DIAGNOSTIC_EXAMPLE_SEED);
      const buffers = renderDiagnosticExercise(context, exercise);
      const refKey = getReferenceInterval(exercise) ?? '1';
      const expectedRef = buffers[refKey]!;
      const expectedChannels = channels(expectedRef);
      expect(preview.length, `${spec.domain} matches reference length`).toBe(expectedRef.length);
      for (let c = 0; c < previewChannels.length; c++) {
        expect(previewChannels[c].every((s, i) => s === expectedChannels[c][i])).toBe(true);
      }
    }
  });
});
