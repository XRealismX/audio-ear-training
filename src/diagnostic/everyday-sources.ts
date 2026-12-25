/** Independent 16-sound everyday catalog for Source Identification (Issue #56). */

import type { EverydaySourceCategory } from '@/audio/types';

export const EVERYDAY_CATEGORIES = [
  'household',
  'animal',
  'vehicle',
  'environment',
] as const satisfies readonly EverydaySourceCategory[];

export interface EverydaySource {
  itemId: string;
  stemId: string;
  label: string;
  category: EverydaySourceCategory;
}

const SOURCE_GROUPS: Record<EverydaySourceCategory, readonly { slug: string; label: string }[]> = {
  household: [
    { slug: 'doorbell', label: 'Doorbell' },
    { slug: 'door-knock', label: 'Door knock' },
    { slug: 'alarm-clock-ticking', label: 'Alarm clock ticking' },
    { slug: 'telephone', label: 'Telephone' },
  ],
  animal: [
    { slug: 'dog-bark', label: 'Dog barking' },
    { slug: 'cat-meow', label: 'Cat meow' },
    { slug: 'rooster-crow', label: 'Rooster crow' },
    { slug: 'bird-singing', label: 'Bird singing' },
  ],
  vehicle: [
    { slug: 'car-horn', label: 'Car horn' },
    { slug: 'train-horn', label: 'Train air horn' },
    { slug: 'bicycle-bell', label: 'Bicycle bell' },
    { slug: 'emergency-siren', label: 'Emergency siren' },
  ],
  environment: [
    { slug: 'thunder', label: 'Thunder' },
    { slug: 'water-waves', label: 'Water waves' },
    { slug: 'rain', label: 'Rain' },
    { slug: 'church-bells', label: 'Church bells' },
  ],
};

export const EVERYDAY_SOURCES: readonly EverydaySource[] = EVERYDAY_CATEGORIES.flatMap((category) =>
  SOURCE_GROUPS[category].map(({ slug, label }) => ({
    itemId: `${category}:${slug}`,
    stemId: `everyday/${slug}`,
    label,
    category,
  }))
);

export const EVERYDAY_CATEGORY_LABELS: Record<EverydaySourceCategory, string> = {
  household: 'household sound',
  animal: 'animal sound',
  vehicle: 'vehicle & transit sound',
  environment: 'environment & weather sound',
};

/**
 * Round-robin interleave all 16 everyday sounds across the 4 categories so an
 * 8-trial session hits every category twice and all 16 appear before repeating.
 */
export const INTERLEAVED_EVERYDAY_POOL: readonly string[] = (() => {
  const grouped = EVERYDAY_CATEGORIES.map((category) =>
    EVERYDAY_SOURCES.filter((source) => source.category === category).map((source) => source.itemId)
  );
  const maxLen = Math.max(...grouped.map((items) => items.length));
  const pool: string[] = [];
  for (let slot = 0; slot < maxLen; slot++) {
    for (const group of grouped) {
      if (slot < group.length) pool.push(group[slot]);
    }
  }
  return pool;
})();
