import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('pre-recorded stem assets', () => {
  it('ships 16 mono WAV recordings at the required 48 kHz / 24-bit source quality', () => {
    const directory = join(process.cwd(), 'public', 'stems');
    const files = readdirSync(directory).filter((file) => file.endsWith('.wav'));
    expect(files).toHaveLength(16);
    for (const file of files) {
      const wav = readFileSync(join(directory, file));
      expect(wav.toString('ascii', 0, 4)).toBe('RIFF');
      expect(wav.toString('ascii', 8, 12)).toBe('WAVE');
      expect(wav.readUInt16LE(22)).toBe(1);
      expect(wav.readUInt32LE(24)).toBe(48000);
      expect(wav.readUInt16LE(34)).toBe(24);
    }
  });
});
