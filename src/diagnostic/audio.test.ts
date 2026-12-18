import { describe, expect, it } from 'vitest';
import { calculateIntegratedLUFS } from '@/audio/dsp/typescript/loudness';
import { renderDiagnosticExercise } from './audio';
import { getDomainSpec, type DiagnosticExercise } from './domain-tests';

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

  it('renders coherent timbre matches and multitrack balance changes', () => {
    const context = new AudioContext();
    for (let seed = 1; seed <= 8; seed++) {
      const exercise = getDomainSpec('timbre').generateExercise(0.5, seed);
      const buffers = renderDiagnosticExercise(context, exercise);
      const sameAudio = channels(buffers.A!).every((channel, index) =>
        channel.every(
          (sample, sampleIndex) => sample === buffers.B!.getChannelData(index)[sampleIndex]
        )
      );
      expect(sameAudio).toBe(exercise.stimulus.match === 'same');
      expect(exercise.correctAnswer).toBe(sameAudio ? 'A' : 'B');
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
});
