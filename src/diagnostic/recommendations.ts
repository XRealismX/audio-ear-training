/**
 * Module recommendations from diagnostic thresholds.
 *
 * Threshold semantics (shared with @progression): the estimate is the
 * difficulty LEVEL at which the user hits the target performance, where
 * higher level = harder stimulus. So a HIGHER threshold value = BETTER skill
 * (can discriminate smaller JNDs), and a LOWER value = weaker domain.
 *
 * Recommendations therefore prioritize the domains/modules with the LOWEST
 * threshold estimates (biggest opportunity for improvement).
 */

import type {
  DiagnosticDomain,
  ModuleRecommendation,
  ThresholdEstimate,
  TrainingDomain,
} from '@/audio/types';
import { DOMAIN_SPEC, type DomainTestSpec } from './domain-tests';

/** Primary module used for workload estimates and backward-compatible lookups. */
export const DOMAIN_TO_MODULE: Record<DiagnosticDomain, string> = {
  frequency: 'eq',
  spectral: 'eq',
  pitch: 'pitch',
  dynamics: 'dynamics',
  temporal: 'delay',
  spatial: 'spatial',
  level: 'level',
  'timbre-discrimination': 'timbre',
  'source-identification': 'timbre',
  mix: 'mix-balance',
};

/** A domain may recommend complementary modules that train the same skill. */
export const DOMAIN_TO_MODULES: Record<DiagnosticDomain, readonly string[]> = {
  frequency: ['eq'],
  spectral: ['eq', 'distortion'],
  pitch: ['pitch'],
  dynamics: ['dynamics'],
  temporal: ['delay', 'reverb'],
  spatial: ['spatial'],
  level: ['level'],
  'timbre-discrimination': ['timbre'],
  'source-identification': ['timbre'],
  mix: ['mix-balance'],
};

export const MODULE_DISPLAY_NAMES: Record<string, string> = {
  eq: 'EQ Trainer',
  dynamics: 'Dynamics Trainer',
  spatial: 'Spatial Imaging',
  level: 'Level / Loudness',
  reverb: 'Reverb & Space Trainer',
  delay: 'Delay & Modulation Trainer',
  distortion: 'Distortion & Saturation Trainer',
  pitch: 'Pitch & Tuning Trainer',
  timbre: 'Timbre & Source ID Trainer',
  'mix-balance': 'Mix Balance Trainer',
};

/** Skill level (normalized) we aim for in the diagnostic. */
export const TARGET_SKILL_LEVEL = 0.75;

/** Expected normalized-level improvement per training session. */
export const IMPROVEMENT_PER_SESSION = 0.08;

/** Maximum number of modules recommended at once across the expanded battery. */
export const MAX_RECOMMENDATIONS = 6;

export interface RecommendationOptions {
  targetLevel?: number;
  improvementPerSession?: number;
  maxRecommendations?: number;
}

/**
 * Build priority-ranked module recommendations from domain thresholds.
 * priority 1 = highest (weakest module). Each module's score is the minimum
 * threshold across its mapped domains (its weakest link).
 */
export function recommendModules(
  thresholds: Record<string, ThresholdEstimate>,
  options: RecommendationOptions = {}
): ModuleRecommendation[] {
  const target = options.targetLevel ?? TARGET_SKILL_LEVEL;
  const perSession = options.improvementPerSession ?? IMPROVEMENT_PER_SESSION;
  const maxRecs = options.maxRecommendations ?? MAX_RECOMMENDATIONS;

  // Aggregate domains per module
  const byModule = new Map<
    string,
    { score: number; domain: DiagnosticDomain; estimate: ThresholdEstimate }
  >();
  for (const [domain, estimate] of Object.entries(thresholds)) {
    const spec = DOMAIN_SPEC[domain as DiagnosticDomain];
    if (!spec) continue;
    const moduleIds = DOMAIN_TO_MODULES[domain as DiagnosticDomain] ?? [];
    for (const moduleId of moduleIds) {
      const existing = byModule.get(moduleId);
      if (!existing || estimate.value < existing.score) {
        byModule.set(moduleId, {
          score: estimate.value,
          domain: domain as DiagnosticDomain,
          estimate,
        });
      }
    }
  }

  // Weakest first
  const ranked = [...byModule.entries()].sort((a, b) => a[1].score - b[1].score);

  return ranked.slice(0, maxRecs).map(([moduleId, { score, domain, estimate }], i) => {
    const spec: DomainTestSpec = DOMAIN_SPEC[domain];
    const physical = spec.levelToPhysical(score);
    const targetPhysical = spec.levelToPhysical(target);
    const sessions = Math.max(1, Math.ceil((target - score) / perSession));
    const confidencePct = Math.round(estimate.confidence * 100);
    const atTarget = score >= target;
    return {
      moduleId,
      priority: i + 1,
      reason:
        `${spec.name}: ${physical.label} ≈ ${physical.value} ${physical.unit} ` +
        `(target ${targetPhysical.value} ${targetPhysical.unit}, ${confidencePct}% confidence) — ` +
        (atTarget
          ? `${MODULE_DISPLAY_NAMES[moduleId] ?? moduleId} already at/above target (maintenance)`
          : `${MODULE_DISPLAY_NAMES[moduleId] ?? moduleId} targets this gap`),
      estimatedSessionsToImprove: sessions,
    };
  });
}

/** Human-readable summary of a domain threshold in physical units. */
export function describeThreshold(domain: TrainingDomain, estimate: ThresholdEstimate): string {
  const spec = DOMAIN_SPEC[domain as DiagnosticDomain];
  if (!spec) return `${domain}: ${estimate.value.toFixed(2)}`;
  const p = spec.levelToPhysical(estimate.value);
  return `${spec.name}: ${p.label} ≈ ${p.value} ${p.unit} (±${spec.levelToPhysical(estimate.value + estimate.standardError).value} ${p.unit}, ${estimate.trials} trials)`;
}
