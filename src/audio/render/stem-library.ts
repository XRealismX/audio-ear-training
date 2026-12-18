export const PRERECORDED_STEM_IDS = [
  'close-mic',
  'off-axis',
  'far-room',
  'ambient-rear',
  'clean-warm',
  'edge-crunch',
  'bright-lead',
  'fuzz-square',
  'warm-pad',
  'soft-pluck',
  'bright-supersaw',
  'bass-square',
  'instrument-piano',
  'instrument-guitar',
  'instrument-bass',
  'instrument-drums',
] as const;

export interface PrerecordedStem {
  samples: Float32Array;
  sampleRate: number;
}

const cache = new Map<string, PrerecordedStem>();
let loading: Promise<void> | null = null;

export function getPrerecordedStem(stemId: string): PrerecordedStem | undefined {
  return cache.get(stemId);
}

/** Fetch and decode the original local WAV recordings once per app session. */
export function preloadPrerecordedStems(context: AudioContext): Promise<void> {
  if (loading) return loading;
  loading = Promise.all(
    PRERECORDED_STEM_IDS.map(async (stemId) => {
      const response = await fetch(`/stems/${stemId}.wav`);
      if (response.ok === false) throw new Error(`Unable to load source stem: ${stemId}`);
      const encoded = await response.arrayBuffer();
      const decoded = await context.decodeAudioData(encoded.slice(0));
      cache.set(stemId, {
        samples: decoded.getChannelData(0).slice(),
        sampleRate: decoded.sampleRate,
      });
    })
  )
    .then(() => undefined)
    .catch((error: unknown) => {
      // Procedural source rendering remains available when assets are blocked.
      loading = null;
      console.warn('Pre-recorded stems unavailable; using deterministic source models.', error);
    });
  return loading;
}
