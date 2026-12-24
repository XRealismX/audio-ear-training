# ADR 0003: Module-Specific Adaptive Progression Algorithms

## Status
Accepted

## Context
Different training domains require different progression strategies:

| Domain | Primary Metric | Best Algorithm |
|--------|----------------|----------------|
| Frequency/EQ | Discrimination threshold (Hz, dB, Q) | QUEST staircase |
| Dynamics | Threshold detection (ratio, attack, release) | 1-up/1-down staircase |
| Spatial/Imaging | Angular resolution, width discrimination | 2AFC/3AFC staircase |
| Level/Loudness | JND in LUFS/dB | Adaptive staircase |
| Reverb/Delay | Temporal discrimination (ms, %) | QUEST staircase |
| Distortion | Harmonic content detection | 2AFC staircase |
| Pitch/Tuning | Cents deviation threshold | 1-up/1-down staircase |
| Timbre Discrimination | Same/different within-category rung | QUEST staircase (per ADR-0005) |
| Source Identification | Categorical accuracy (4AFC, 16 stems) | FSRS (retention, per ADR-0005) |
| Mix Balance | Multi-parameter interaction | Custom (Pareto frontier) |

## Decision
**Module-specific algorithms with a unified `ProgressionEngine` interface:**

```typescript
interface ProgressionEngine {
  nextDifficulty(history: Trial[]): DifficultyParams;
  estimateThreshold(history: Trial[]): ThresholdEstimate;
  shouldAdvance(history: Trial[]): boolean;
  serialize(): State;
  deserialize(state: State): void;
}
```

**Algorithm assignments:**
- **Frequency/EQ, Reverb, Delay** → `QUESTEngine` (Bayesian, fast convergence)
- **Dynamics, Level, Pitch** → `StaircaseEngine` (1-up/1-down, simple, robust)
- **Spatial, Distortion** → `AFCEngine` (2AFC/3AFC, psychophysics standard)
- **Timbre ID, Mix Balance** → `FRSSEngine` (long-term retention scheduling)
- **Custom modules** → Implement `ProgressionEngine`

**Shared infrastructure:**
- `Trial` record: `{ timestamp, params, response, correct, rt, difficulty }`
- `DifficultyParams` per module (typed)
- Persistence in IndexedDB per module
- Cross-module "session" coordinator for mixed practice

## Consequences
**Positive:**
- Each domain uses scientifically appropriate method
- QUEST converges in ~20-30 trials vs 50+ for simple staircase
- FSRS optimizes long-term retention for categorical skills
- Extensible: new modules declare their engine

**Negative:**
- More implementation complexity than single algorithm
- Need to validate each engine's parameters
- Cross-module progress comparison non-trivial

**Mitigation:**
- Start with `StaircaseEngine` (simplest) for MVP modules
- Add `QUESTEngine` for Frequency/EQ (highest impact)
- Add `FRSSEngine` for Timbre ID later
- Shared test harness with simulated observers