/**
 * Psychometric function utilities shared by all progression engines.
 *
 * Convention: stimulus "level" x in [0,1] where HIGHER x = HARDER.
 * P(correct | x) therefore DECREASES with x.
 *
 * P(correct | x) = guess + (1 - guess - lapse) * F(x)
 * where F is a logistic CDF centered at the threshold:
 *   F(x) = 1 / (1 + exp(slope * (x - threshold)))
 */

export interface PsychometricParams {
  threshold: number; // level at which F = 0.5
  slope: number; // steepness (> 0)
  guessRate: number; // lower asymptote (e.g. 0.5 for 2AFC, 1/3 for 3AFC, 0 for detection)
  lapseRate: number; // upper-end lapse rate
}

/** Logistic psychometric CDF: 1 at x << threshold, 0 at x >> threshold. */
export function logisticF(x: number, threshold: number, slope: number): number {
  // Numerically stable logistic
  const z = slope * (x - threshold);
  if (z >= 0) {
    const e = Math.exp(-z);
    return e / (1 + e);
  }
  const e = Math.exp(z);
  return 1 / (1 + e);
}

/** Full psychometric function including guess and lapse rates. */
export function probabilityCorrect(x: number, p: PsychometricParams): number {
  const f = logisticF(x, p.threshold, p.slope);
  return p.guessRate + (1 - p.guessRate - p.lapseRate) * f;
}

export interface TrialPoint {
  level: number;
  correct: boolean;
}

export interface MLEFit {
  threshold: number;
  slope: number;
  logLikelihood: number;
  /** Standard error of the threshold estimate from observed Fisher information. */
  thresholdSE: number;
}

const THRESHOLD_GRID_MIN = -0.5;
const THRESHOLD_GRID_MAX = 1.5;
const THRESHOLD_GRID_STEP = 0.005;
const SLOPE_GRID = [2, 3, 4, 6, 8, 10, 13, 16, 20, 26, 32];

/**
 * Maximum-likelihood fit of a logistic psychometric function to binary
 * trial data, with guess/lapse rates fixed. Grid search over threshold and
 * slope; SE of threshold from the observed Fisher information at the MLE.
 */
export function fitLogisticMLE(trials: TrialPoint[], guessRate: number, lapseRate: number): MLEFit {
  let best: MLEFit = {
    threshold: 0.5,
    slope: 10,
    logLikelihood: -Infinity,
    thresholdSE: Infinity,
  };

  for (let t = THRESHOLD_GRID_MIN; t <= THRESHOLD_GRID_MAX + 1e-9; t += THRESHOLD_GRID_STEP) {
    for (const s of SLOPE_GRID) {
      let ll = 0;
      let info = 0; // observed Fisher information for threshold
      for (const trial of trials) {
        const f = logisticF(trial.level, t, s);
        const p = guessRate + (1 - guessRate - lapseRate) * f;
        const pc = Math.min(1 - 1e-12, Math.max(1e-12, p));
        ll += trial.correct ? Math.log(pc) : Math.log(1 - pc);
        // d p / d t = -(1 - g - l) * s * f * (1 - f)
        const dpdt = -(1 - guessRate - lapseRate) * s * f * (1 - f);
        info += (dpdt * dpdt) / (pc * (1 - pc));
      }
      if (ll > best.logLikelihood) {
        best = {
          threshold: t,
          slope: s,
          logLikelihood: ll,
          thresholdSE: info > 0 ? 1 / Math.sqrt(info) : Infinity,
        };
      }
    }
  }

  return best;
}
