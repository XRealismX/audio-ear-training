# ADR 0005: Split the timbre diagnostic battery into Timbre Discrimination and Source Identification

## Status
Accepted

## Context
The diagnostic battery shipped a single `timbre` domain ("Timbre & Source
Identification") that ran a same/different 2AFC over an 8-item pool. It measured
nothing of the sort: `same` trials rendered bit-identical buffers, the `variation`
difficulty knob scaled both intervals equally, FSRS re-presented the same source
every trial within a session, and the user was never asked to identify anything.
ADR-0003 assigned Timbre/Source ID to FSRS on the assumption that it was one
categorical identification skill. It is two different skills with different
psychophysics.

## Decision
Split the domain in two:

- **Timbre Discrimination** — same/different 2AFC, `different` = a different source
  from the same category (mic-placement, amp-sim, synth-patch, instrument), picked
  from a per-category similarity ladder (subtle → blatant). QUEST staircase,
  guessRate 0.5, ~2 min. Produces a threshold estimate (discrimination rung with
  SE), not retention. Revises ADR-0003's FSRS assignment for this half only.
- **Source Identification** — 4AFC "which source was it?" over all 16 stems,
  FSRS-scheduled (ADR-0003 holds), guessRate 0.25, ~2 min, and within a session
  prefer unseen/due items over re-presenting (fixes the re-presentation bug).

Estimated diagnostic growth: ~+2 minutes first-run. New domain ids
`timbre-discrimination` and `source-identification` replace `timbre`; old stored
`timbre` thresholds are legacy-read only and re-derived on the next diagnostic.
No new audio assets (existing `public/stems/` pool).

## Considered Options
- Single combined battery measuring both — rejected: no honest single estimate;
  the two constructs need different engines (QUEST vs FSRS) and confound the
  result record either way.
- Parametric JND (same source, graded processing delta) — rejected: measures
  "did the render change?", not the ability to tell sources apart.
- ABX / odd-one-out — rejected: stronger statistics per trial but needs new UI;
  same/different matches the existing A/B diagnostic flow.
- Keeping FSRS for discrimination — rejected: FSRS models categorical retention,
  not discrimination thresholds; it was also the direct cause of the
  re-presentation defect.

## Consequences
- Diagnostic lengthens by ~2 minutes; `Diagnostic.tsx` special-casing, domain
  registration, `TRAINING_DOMAINS`, and the recommendations mapping
  (`timbre-discrimination` and `source-identification` both map to the timbre
  training module) must be updated together.
- Similarity ladders are hand-ranked per category (sign-off by the product owner,
  2026-12-24); they are a judgment call and should be revisited with data.
- ADR-0003 stays valid everywhere except the timbre row, which now reads
  "Timbre Discrimination → QUEST; Source Identification → FSRS".
