import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EVERYDAY_STEM_IDS } from './stem-library';

interface EverydayManifestAsset {
  file: string;
  stemId: string;
  sourceUrl: string;
  license: string;
}

interface EverydayManifest {
  dateAccessed: string;
  assets: EverydayManifestAsset[];
}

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

  it('ships 16 CC0/public-domain everyday WAVs with valid headers and provenance manifest', () => {
    const directory = join(process.cwd(), 'public', 'stems', 'everyday');
    const files = readdirSync(directory)
      .filter((file) => file.endsWith('.wav'))
      .sort();
    const expectedFiles = EVERYDAY_STEM_IDS.map(
      (id) => `${id.replace(/^everyday\//, '')}.wav`
    ).sort();
    expect(files).toEqual(expectedFiles);

    const manifest = JSON.parse(
      readFileSync(join(directory, 'MANIFEST.json'), 'utf8')
    ) as EverydayManifest;
    expect(manifest.dateAccessed).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(manifest.assets).toHaveLength(16);

    const byFile = new Map(manifest.assets.map((entry) => [entry.file, entry]));
    for (const file of files) {
      const filePath = join(directory, file);
      expect(statSync(filePath).size).toBeLessThan(3_000_000);
      const wav = readFileSync(filePath);
      expect(wav.toString('ascii', 0, 4)).toBe('RIFF');
      expect(wav.toString('ascii', 8, 12)).toBe('WAVE');
      expect(wav.readUInt16LE(22)).toBe(1);
      expect(wav.readUInt32LE(24)).toBe(48000);
      expect(wav.readUInt16LE(34)).toBe(24);
      const dataSize = wav.readUInt32LE(40);
      expect(dataSize).toBeGreaterThan(0);
      expect(wav.subarray(44, 44 + dataSize).some((byte) => byte !== 0)).toBe(true);

      const entry = byFile.get(file);
      expect(entry, `missing manifest entry for ${file}`).toBeDefined();
      expect(entry!.sourceUrl).toMatch(/^https:\/\//);
      expect(['CC0 1.0', 'Public domain']).toContain(entry!.license);
    }
  });
});
