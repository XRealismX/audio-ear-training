# Audio Engineering Ear Training Platform — Architecture

This document describes the system as currently implemented. Product rationale
and normative decisions remain in `docs/adr/`; domain vocabulary is defined in
`GLOSSARY.md`.

## System overview

The app is a static React 18 + TypeScript single-page application built with
Vite. There is no application server, account system, analytics pipeline, or
cloud database.

```text
React routes and providers
        │
        ├── Diagnostic battery ───────────────┐
        ├── Training module registry ─────────┤
        │      EQ / Dynamics / Spatial / Level│
        │                                     ▼
        │                         QUEST / Staircase / AFC
        │                                     │
        ├── Calibration provider              ▼
        │      AutoEQ / SPL / REW      Deterministic exercises
        │                                     │
        ▼                                     ▼
AudioContext manager                  IndexedDB repositories
  ├── AudioWorklet + Rust/WASM        user / modules / trials
  ├── native Web Audio fallback       sessions / exerciseSeeds
  └── output device + gain            calibrationProfiles
        │
        ▼
Workbox service worker: static app/audio cache for offline use
```

## Runtime and routing

`src/main.tsx` composes:

1. `BrowserRouter`
2. A top-level `ErrorBoundary`
3. `AudioProvider`
4. `CalibrationProvider` and `CalibrationAudioSync`
5. `UserProvider`
6. `App`, with a second boundary around lazy route content

`src/ui/app/App.tsx` lazy-loads every page. Route guards enforce:

```text
Landing → Onboarding → Diagnostic → Dashboard ↔ ModuleTraining
                                            ↕
                                         Settings
```

`/offline` is available independently. Unknown routes return to `/`. A route
announcer updates the document title, announces navigation, and focuses the new
page heading. Loading, startup-error, empty, and retry states are explicit.

### Provider responsibilities

- **AudioProvider:** AudioContext lifecycle, output devices, master volume,
  backend state, sample rate, and fatal initialization errors.
- **CalibrationProvider:** named profiles, active profile, persisted onboarding
  draft, AutoEQ/SPL/manual curve updates, and profile persistence.
- **UserProvider:** user/preferences, diagnostic result, trials, module
  progress, import/export, theme, reduced motion, and high contrast.
- **CalibrationAudioSync:** applies the active profile whenever the profile or
  audio graph changes and selects that profile's output device on activation or
  restoration. Settings writes device changes back into the persisted profile.

IndexedDB is the primary data store. Calibration profile and onboarding-draft
mirrors in localStorage support restoration and migration of earlier data.

## Audio engine

### Primary graph

`src/audio/graph/audio-context.ts` owns the singleton audio graph:

```text
AudioBufferSource / oscillator
              │
              ▼
     AudioWorkletNode
     (Rust/WASM DSP)
              │
              ▼
          outputGain ─── analyser
              │
              ▼
        AudioDestination
```

The worklet is compiled from `src/audio/worklets/`. Rust source in
`src/audio/dsp/rust/` is compiled with `wasm-pack` to `public/wasm/`. The main
thread fetches WASM bytes and sends them through the typed worklet message
protocol; the worklet global scope does not perform the fetch.

Exercise generators return deterministic `ExerciseInstance` values. Renderers in
`src/audio/render/` and `src/diagnostic/audio.ts` synthesize reference/test
`AudioBuffer`s. TypeScript DSP in `src/audio/dsp/typescript/` supports level,
dynamics, spatial, RBJ filtering, FFT convolution/reverb, modulation, and
waveshaping. Multitrack sources support relative gains, stereo pans, and
per-track frequency-conflict EQ. The output device sample rate is configurable
at 48 or 96 kHz; browser buffers use floating-point samples and final device
resolution is hardware/browser dependent.

Sixteen original mono source stems live in `public/stems/` at 48 kHz/24-bit.
`stem-library.ts` fetches and decodes them during audio initialization, while
`source-generators.ts` applies seeded variations and retains a deterministic
procedural fallback when recordings cannot be loaded. Sixteen additional CC0 /
Public domain everyday recordings live in `public/stems/everyday/` at
48 kHz/24-bit (with provenance in `public/stems/everyday/MANIFEST.json`) and
power the Source Identification diagnostic independently of `TIMBRE_SOURCES`.
The WAV assets are copied into the production artifact and precached by the
service worker.

### Compatibility graph

Failure to load AudioWorklet or WASM is non-fatal:

```text
AudioBufferSource
              │
              ▼
  eight native BiquadFilterNodes
  (active calibration curve)
              │
              ▼
          outputGain
              │
              ▼
        AudioDestination
```

`getPlaybackNode()` selects the calibrated worklet when ready and otherwise
selects the native filter chain. `setBiquad()` updates both backends. Rendered
exercise DSP therefore remains available even when the real-time WASM backend
cannot initialize. Settings displays **Web Audio (main-thread)** rather than
claiming WASM is active.

An AudioContext construction failure is different: no safe playback graph
exists, so the app presents a retry screen. Initialization never awaits a
pre-gesture `resume()`; one-shot sources use `startAudioBufferSource()` to
resume from intentional playback actions. Browser `Performance` marks named
`audio-worklet-load-start` and `audio-worklet-load-end` produce the
`audio-worklet-load` diagnostic measure. A second `audio-worklet-wasm-ready`
measure is recorded only after actual worklet/WASM readiness and is the entry
used by E2E budget checks.

## Calibration

`src/calibration/` contains:

- `autoeq-database.ts`: bundled AutoEQ entries, fuzzy matching, and compensation
  data
- `spl-calibration.ts`: reference levels, pink-noise generation, and SPL offset
  validation/calculation
- `rew-import.ts`: REW parsing, validation, and compensation generation
- `manual-eq-editor.ts`: eight-band editing and curve conversion
- `onboarding-flow.ts`: wizard-step state and guards

A `CalibrationProfile` binds a device to a compensation curve, SPL offset,
measurement time, optional headphone model, and confidence method. Profiles are
stored in IndexedDB and mirrored for restoration. Onboarding state is persisted
across reloads.

## Diagnostic and progression

`src/diagnostic/` implements ten adaptive domain tests:

- Frequency
- Dynamics
- Spatial
- Temporal
- Spectral
- Level
- Pitch
- Timbre discrimination
- Source identification
- Mix balance and masking

`DiagnosticBattery` controls domain order, trial submission, completion,
threshold estimates, and result construction. `recommendations.ts` ranks core
and advanced modules, including complementary temporal and spectral training.
Results are stored on the user profile and used by dashboard guards and
recommendations.

`src/progression/` exposes shared progression types and the module-appropriate
engines:

| Module/domain                     | Engine                 |
| --------------------------------- | ---------------------- |
| EQ, Reverb, and Delay             | QUEST                  |
| Dynamics, Level, and Pitch        | Staircase              |
| Spatial and Distortion            | AFC                    |
| Timbre discrimination             | QUEST                  |
| Source identification             | FSRS                   |
| Mix balance and frequency masking | Custom Pareto frontier |

Training pages own complete `ModuleProgress` records, including serialized
engine state, threshold history, accuracy, streak, and current difficulty.
Trials and sessions use separate stores so diagnostic trials do not appear as
active module training.

## Module contract

`src/modules/registry.ts` resolves ten built-in modules: EQ, Dynamics, Spatial,
Level, Reverb, Delay, Distortion, Pitch, Timbre, and Mix Balance. Each module
provides:

```typescript
interface TrainingModule {
  id: string;
  domain: TrainingDomain;
  name: string;
  description: string;
  generateExercise(
    difficulty: DifficultyParams,
    seed: number
  ): ExerciseInstance;
  getInteractionModes(): InteractionMode[];
  createProgressionEngine(): ProgressionEngine;
  validateResponse(exercise: ExerciseInstance, response: UserResponse): boolean;
  estimateThreshold(history: Trial[]): ThresholdEstimate;
}
```

A seed plus difficulty produces reproducible exercise parameters and audio. UI
interaction modes include A/B, adjust-and-match (including multi-fader mix
controls), 2AFC/3AFC, multiple choice, and explicit mix track/issue
identification. Feedback exposes perceptual and exact parameter descriptions
only after submission. Restored sessions use the serialized engine's complete
next difficulty, including FSRS item IDs and Pareto objectives.

## Persistence

`src/storage/db.ts` uses `idb` and schema version 2:

| Store                 | Key                    | Purpose                               |
| --------------------- | ---------------------- | ------------------------------------- |
| `user`                | profile ID             | Preferences, goals, diagnostic result |
| `modules`             | module ID              | Adaptive progress and thresholds      |
| `trials`              | auto-increment ID      | Individual responses                  |
| `sessions`            | session ID             | Completed ten-trial sessions          |
| `exerciseSeeds`       | module/difficulty/seed | Reproducibility records               |
| `calibrationProfiles` | profile ID             | Named device calibration              |

Repository methods are the public persistence seam. JSON export includes the
versioned local bundle; import validates and merges records. **Clear All Data**
requires confirmation and clears every store plus local preference mirrors.

## Accessibility and resilient UI

Shared behavior is implemented at the DOM boundary:

- Native controls and global exercise shortcuts
- `Modal`: initial focus, Tab/Shift+Tab trap, Escape close, scroll lock,
  trigger-focus restoration
- Responsive sidebar focus trap and Escape close
- Roving settings tabs with Arrow/Home/End and associated tabpanels
- Route titles, heading focus, live feedback, progressbar values, and error
  alerts
- Visible focus and a skip link
- `prefers-reduced-motion` and independent persisted reduced-motion override
- `prefers-contrast`, forced-colors rules, and persisted high-contrast override
- Text descriptions for audio stimuli and labelled visualizer canvases

Error boundaries preserve local data and offer view retry. Dashboard and module
loading have dedicated loading/error/empty states; settings operations expose
success/error toast messages.

`docs/accessibility.md` separates automated coverage from required manual
NVDA/VoiceOver validation.

## PWA and offline behavior

`vite-plugin-pwa` generates a standalone manifest and Workbox service worker.
Production registration is injected into `index.html` with automatic updates.

- Static JS, CSS, HTML, SVG, PNG, worklet, WASM, and source-stem WAV assets are
  precached.
- Audio assets also have a cache-first runtime route.
- SPA navigations fall back to the cached `index.html`.
- There are no API routes, so no network-first API strategy is required.
- `NetworkStatus` announces offline state without obscuring saved local work.
- `/offline` explains that training data is saved locally.
- `InstallPrompt` captures `beforeinstallprompt`, invokes the browser prompt,
  and clears on `appinstalled`.

Offline use requires one successful online production visit before
disconnecting.

## Performance model

- Every page is lazy-loaded; only shared startup code is in the entry chunk.
- WASM is fetched as an audio-engine asset, not bundled into the JavaScript
  entry. A first-time Landing visit creates no AudioContext and fetches no WASM;
  the start action initializes audio, while saved sessions initialize when their
  routes require it.
- Exercise generation and rendering are deterministic and measured in browser
  tests.
- Audio runs on Web Audio/worklet threads while React updates remain
  event-driven.
- Visualizers schedule `requestAnimationFrame` work only while mounted/playing.
- `scripts/check-budgets.mjs` reads Vite’s build manifest and recursively
  measures the initial static imports.

Build-enforced gzipped limits:

| Asset               |   Limit |
| ------------------- | ------: |
| Initial JavaScript  | 200 KiB |
| Initial CSS         |  50 KiB |
| AudioWorklet + WASM | 500 KiB |

Playwright also checks average generation under 50 ms, audio initialization
under 1 second in the local test environment, and frame responsiveness during
playback. These are regression checks, not guarantees for every device.

## Deployment and security

The production artifact is `dist/`, suitable for any static hosting provider.
Provider-specific configuration is excluded until a host is selected. The host
must provide an SPA fallback to `index.html` without shadowing existing assets,
plus COOP, COEP, CORP, CSP, and related security policies. Vite configures these
headers for local development and production previews.

CSP allows same-origin scripts/assets and WebAssembly evaluation without
allowing remote application code. The app requires no external runtime services.

GitHub Actions runs lint, formatting, typechecking, Vitest, production budgets,
Playwright, and PWA tests, and uploads the build artifact without deploying it.

## Testing boundaries

Tests use the public seams documented in the specification:

- Pure generators and progression engines
- Storage repositories and export/import
- Calibration parsing/matching/calculation
- Typed audio behavior with browser API mocks
- Rendered React provider and DOM behavior
- Real Chromium journeys, offline installation behavior, WCAG scans, and
  performance measurements

Real NVDA/VoiceOver output, subjective stimulus quality, interface-dependent
latency, and device-specific install behavior remain manual validation
boundaries.

## Current scope boundary

Reverb, Delay, Distortion, Pitch, Timbre, and Mix Balance are not registered
training modules. Accounts, cloud sync, coach dashboards, native mobile apps,
collaborative training, and plugin export are outside the MVP architecture.
