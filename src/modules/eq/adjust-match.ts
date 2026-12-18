import type { AudioBufferSpec } from '@/audio/types';

export type EQAdjustFilterType = 'peaking' | 'lowshelf' | 'highshelf';

const FILTER_TYPES: readonly EQAdjustFilterType[] = ['peaking', 'lowshelf', 'highshelf'];

/** One user-controlled band in Adjust & Match. Legacy bands default to peaking. */
export interface EQAdjustBand {
  freq: number;
  gain: number;
  q: number;
  filterType?: EQAdjustFilterType;
}

export function adjustBandsToResponseParams(bands: EQAdjustBand[]): Record<string, number> {
  return Object.fromEntries(
    bands.flatMap((band, index) => [
      [`band${index + 1}Freq`, band.freq],
      [`band${index + 1}Gain`, band.gain],
      [`band${index + 1}Q`, band.q],
      [`band${index + 1}FilterType`, FILTER_TYPES.indexOf(band.filterType ?? 'peaking')],
    ])
  );
}

export function responseParamsToAdjustBands(params: Record<string, number>): EQAdjustBand[] | null {
  const usesBandParams = Object.keys(params).some((key) => /^band[123](Freq|Gain|Q)$/.test(key));
  if (!usesBandParams) return null;

  const bands: EQAdjustBand[] = [];
  for (let index = 1; index <= 3; index++) {
    const freq = params[`band${index}Freq`];
    const gain = params[`band${index}Gain`];
    const q = params[`band${index}Q`];
    const filterTypeCode = params[`band${index}FilterType`] ?? 0;
    if (freq === undefined || gain === undefined || q === undefined) return [];
    if (
      !Number.isInteger(filterTypeCode) ||
      filterTypeCode < 0 ||
      filterTypeCode >= FILTER_TYPES.length
    ) {
      return [];
    }
    bands.push({ freq, gain, q, filterType: FILTER_TYPES[filterTypeCode] });
  }
  return bands;
}

/** Render the user's three-band EQ onto the exercise's flat reference source. */
export function createAdjustMatchSpec(
  reference: AudioBufferSpec,
  bands: EQAdjustBand[]
): AudioBufferSpec {
  return {
    ...reference,
    processingChain: bands.map((band) => ({
      type: 'biquad' as const,
      params: {
        type: band.filterType ?? 'peaking',
        frequency: band.freq,
        Q: band.q,
        gain: band.gain,
      },
    })),
  };
}
