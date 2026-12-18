/**
 * AutoEQ Database - Embedded headphone frequency response compensation curves
 *
 * This is a minimal subset. In production, load from a JSON file or CDN.
 * Full database available at: https://github.com/jaakkopasanen/AutoEq
 */

import type { AutoEQEntry } from '@/audio/types';

export const DEFAULT_AUTOEQ_INDEX: AutoEQEntry[] = [
  {
    name: 'Sennheiser HD 600',
    brand: 'Sennheiser',
    model: 'HD 600',
    year: 1997,
    compensation: [
      { type: 'peaking', frequency: 100, Q: 0.5, gain: -2.5 },
      { type: 'peaking', frequency: 3500, Q: 2.5, gain: -4 },
      { type: 'peaking', frequency: 6000, Q: 3, gain: 3 },
      { type: 'peaking', frequency: 10000, Q: 2, gain: -2 },
    ],
    source: 'oratory1990',
    confidence: 0.95,
  },
  {
    name: 'Sennheiser HD 650',
    brand: 'Sennheiser',
    model: 'HD 650',
    year: 2003,
    compensation: [
      { type: 'peaking', frequency: 100, Q: 0.5, gain: -3 },
      { type: 'peaking', frequency: 3500, Q: 2.5, gain: -4 },
      { type: 'peaking', frequency: 6000, Q: 3, gain: 2 },
      { type: 'peaking', frequency: 10000, Q: 2, gain: -3 },
    ],
    source: 'oratory1990',
    confidence: 0.95,
  },
  {
    name: 'Beyerdynamic DT 770 Pro 80Ω',
    brand: 'Beyerdynamic',
    model: 'DT 770 Pro',
    year: 2001,
    compensation: [
      { type: 'peaking', frequency: 80, Q: 0.7, gain: 3 },
      { type: 'peaking', frequency: 3000, Q: 2, gain: -5 },
      { type: 'peaking', frequency: 9000, Q: 2.5, gain: 6 },
    ],
    source: 'oratory1990',
    confidence: 0.9,
  },
  {
    name: 'Audio-Technica ATH-M50x',
    brand: 'Audio-Technica',
    model: 'ATH-M50x',
    year: 2014,
    compensation: [
      { type: 'peaking', frequency: 100, Q: 0.5, gain: 2 },
      { type: 'peaking', frequency: 1000, Q: 1.5, gain: -2 },
      { type: 'peaking', frequency: 8000, Q: 2, gain: 4 },
    ],
    source: 'oratory1990',
    confidence: 0.9,
  },
  {
    name: 'Sony MDR-7506',
    brand: 'Sony',
    model: 'MDR-7506',
    year: 1991,
    compensation: [
      { type: 'peaking', frequency: 100, Q: 0.5, gain: 1.5 },
      { type: 'peaking', frequency: 2000, Q: 2, gain: -3 },
      { type: 'peaking', frequency: 10000, Q: 2, gain: 5 },
    ],
    source: 'oratory1990',
    confidence: 0.85,
  },
  {
    name: 'AKG K702',
    brand: 'AKG',
    model: 'K702',
    year: 2010,
    compensation: [
      { type: 'peaking', frequency: 2000, Q: 2, gain: -3 },
      { type: 'peaking', frequency: 5000, Q: 2.5, gain: 2 },
      { type: 'peaking', frequency: 10000, Q: 2, gain: -2 },
    ],
    source: 'oratory1990',
    confidence: 0.9,
  },
  {
    name: 'Sennheiser HD 560S',
    brand: 'Sennheiser',
    model: 'HD 560S',
    year: 2020,
    compensation: [
      { type: 'peaking', frequency: 100, Q: 0.5, gain: -2 },
      { type: 'peaking', frequency: 3500, Q: 2.5, gain: -3 },
      { type: 'peaking', frequency: 6000, Q: 3, gain: 2 },
      { type: 'peaking', frequency: 10000, Q: 2, gain: -2 },
    ],
    source: 'oratory1990',
    confidence: 0.95,
  },
  {
    name: 'Beyerdynamic DT 990 Pro 250Ω',
    brand: 'Beyerdynamic',
    model: 'DT 990 Pro',
    year: 2004,
    compensation: [
      { type: 'peaking', frequency: 100, Q: 0.5, gain: -2 },
      { type: 'peaking', frequency: 2000, Q: 2, gain: -4 },
      { type: 'peaking', frequency: 6000, Q: 2.5, gain: 4 },
      { type: 'peaking', frequency: 10000, Q: 2, gain: -3 },
    ],
    source: 'oratory1990',
    confidence: 0.9,
  },
  {
    name: 'Audio-Technica ATH-R70x',
    brand: 'Audio-Technica',
    model: 'ATH-R70x',
    year: 2015,
    compensation: [
      { type: 'peaking', frequency: 100, Q: 0.5, gain: -1 },
      { type: 'peaking', frequency: 3500, Q: 2.5, gain: -3 },
      { type: 'peaking', frequency: 6000, Q: 3, gain: 2 },
      { type: 'peaking', frequency: 10000, Q: 2, gain: -2 },
    ],
    source: 'oratory1990',
    confidence: 0.9,
  },
  {
    name: 'Sony MDR-7506',
    brand: 'Sony',
    model: 'MDR-7506',
    year: 1991,
    compensation: [
      { type: 'peaking', frequency: 100, Q: 0.5, gain: 1.5 },
      { type: 'peaking', frequency: 2000, Q: 2, gain: -3 },
      { type: 'peaking', frequency: 10000, Q: 2, gain: 5 },
    ],
    source: 'oratory1990',
    confidence: 0.85,
  },
];

/**
 * Fuzzy match a device label against the AutoEQ database
 * Returns the best matching entry with confidence score
 */
export interface AutoEQMatchResult {
  entry: AutoEQEntry;
  confidence: number;
  matchedTerm: string;
}

export function matchAutoEQ(
  deviceLabel: string,
  database: AutoEQEntry[] = DEFAULT_AUTOEQ_INDEX
): AutoEQMatchResult | null {
  const normalized = deviceLabel.toLowerCase();
  let bestMatch: AutoEQMatchResult | null = null;
  let bestScore = 0;

  for (const entry of database) {
    const searchTerms = [
      { term: entry.brand.toLowerCase(), weight: 1.0 },
      { term: entry.model.toLowerCase(), weight: 1.2 },
      { term: `${entry.brand} ${entry.model}`.toLowerCase(), weight: 1.5 },
    ];

    for (const { term, weight } of searchTerms) {
      if (normalized.includes(term)) {
        const score = term.length * entry.confidence * weight;
        if (score > bestScore) {
          bestScore = score;
          bestMatch = {
            entry,
            confidence: Math.min(1.0, score / (term.length * 1.5)),
            matchedTerm: term,
          };
        }
      }
    }
  }

  return bestMatch;
}

/**
 * Get all unique brands in the database
 */
export function getAutoEQBrands(database: AutoEQEntry[] = DEFAULT_AUTOEQ_INDEX): string[] {
  const brands = new Set(database.map((entry) => entry.brand));
  return Array.from(brands).sort();
}

/**
 * Get models for a specific brand
 */
export function getAutoEQModelsForBrand(
  brand: string,
  database: AutoEQEntry[] = DEFAULT_AUTOEQ_INDEX
): AutoEQEntry[] {
  return database.filter((entry) => entry.brand.toLowerCase() === brand.toLowerCase());
}

/**
 * Load full AutoEQ database from JSON file (async)
 * In production, this would fetch from a CDN or local file
 */
export function loadAutoEQDatabase(): Promise<AutoEQEntry[]> {
  // In production: return fetch('/autoeq-database.json').then((response) => response.json());
  return Promise.resolve(DEFAULT_AUTOEQ_INDEX);
}
