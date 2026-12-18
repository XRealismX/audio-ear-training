# Audio Engineering Ear Training Platform

An adaptive, local-first ear training platform for audio engineers. It diagnoses
hearing and skill across seven domains, builds a personalized training path, and
delivers deterministic EQ, dynamics, spatial, and level exercises with device
calibration.

## What is built

- **Complete user journey:** Landing → Onboarding → Diagnostic → Dashboard →
  Training → Settings
- **Seven-domain diagnostic:** adaptive trials, threshold estimates, confidence
  intervals, and module recommendations
- **Four MVP training modules:** EQ, Dynamics, Spatial, and Level/Loudness
- **Professional audio path:** 48/96 kHz AudioContext, AudioWorklet, and
  Rust/WASM DSP
- **Compatibility mode:** native Web Audio playback and calibration filters if
  AudioWorklet or WASM cannot load
- **Calibration:** output selection, AutoEQ matching, SPL offset, REW import,
  and manual EQ profiles
- **Local data ownership:** IndexedDB persistence, JSON export/import, and
  complete data deletion
- **Installable PWA:** standalone manifest, icons, Workbox offline cache,
  offline page, and install prompt
- **Accessibility:** keyboard operation, focus management, live regions, reduced
  motion, high contrast, and automated WCAG 2.1 AA scans

## Quick start

### Prerequisites

- Node.js **20.19+** and npm
- A modern browser with Web Audio support
- Rust and `wasm-pack` only if rebuilding the bundled DSP (not required for
  normal UI development)

Prebuilt AudioWorklet and WASM assets are included in `public/`.

```bash
npm ci
npm run dev
```

Open **http://localhost:3000**. The development server supplies COOP/COEP
headers for audio isolation.

### Production

```bash
npm run build
npm run preview
```

`npm run build` typechecks, builds the app and PWA, and enforces compressed
asset budgets. Current budgets are:

| Asset               |           Limit |
| ------------------- | --------------: |
| Initial JavaScript  | 200 KiB gzipped |
| Initial CSS         |  50 KiB gzipped |
| AudioWorklet + WASM | 500 KiB gzipped |

Run the same artifact check independently with `npm run check:budgets`.

## Rebuild the audio engine

Normal application development uses the prebuilt files in `public/worklets/` and
`public/wasm/`.

To rebuild the AudioWorklet JavaScript:

```bash
npm run build:worklet
```

To rebuild the Rust DSP and WASM bindings:

```bash
rustup target add wasm32-unknown-unknown
cargo install wasm-pack
npm run audio:worklet
```

The Rust source is `src/audio/dsp/rust/`; generated browser assets are written
to `public/wasm/`.

## Tests and quality checks

```bash
npm run lint                 # ESLint
npx tsc --noEmit             # TypeScript
npx prettier --check "src/**/*.{ts,tsx,css,md}"
npm run test -- --run        # Vitest unit/integration tests
npm run test:e2e             # Playwright journey, accessibility, and performance tests
npm run test:pwa             # Production build + service worker/offline/install tests
```

Playwright tests use Chromium. Install it once on a new machine:

```bash
npx playwright install chromium
```

The E2E suite covers the full user journey, state persistence, all MVP modules,
settings, WCAG scans, exercise-generation time, audio initialization time, and
UI responsiveness during playback. `test:pwa` runs against `vite preview`, not
the development server, so service-worker behavior is tested in production mode.

## Audio compatibility and recovery

The preferred playback graph is:

```text
Rendered exercise → AudioWorklet/WASM calibration → output gain → audio device
```

If the worklet or WASM fails to load, the app keeps exercising through:

```text
Rendered exercise → native biquad calibration chain → output gain → audio device
```

The Settings page reports the active backend explicitly. First-time landing does
not create an AudioContext or fetch WASM until the user starts; playback resumes
a suspended context from intentional user actions under normal autoplay policy.
Output-device changes are saved in the active calibration profile and restored
when that profile is activated or reloaded.

AudioContext and IndexedDB startup failures show recoverable error screens
instead of leaving a permanent loading spinner. Unexpected view errors are
contained by error boundaries without clearing local data.

## PWA and offline use

1. Visit the production app online once so Workbox can cache the shell, route
   chunks, icons, worklet, and WASM.
2. Use **Install app** when the browser exposes `beforeinstallprompt`.
3. Reopen or navigate while offline. Static resources use cache-first loading;
   there is no API or backend.
4. The offline page and status notice confirm: **“You're offline. Training data
   saved locally.”**

User profiles, progress, trials, sessions, settings, and calibration data remain
in browser storage. A first visit cannot be loaded offline before a successful
online cache has completed.

## Deployment

Build with `npm run build` and publish `dist/` on any static hosting provider.
Provider-specific configuration is not committed while the hosting choice is
undecided.

The selected host must provide an SPA fallback to `index.html` without shadowing
existing assets, along with the required audio/security headers:

- `Cross-Origin-Opener-Policy: same-origin`
- `Cross-Origin-Embedder-Policy: require-corp`
- `Cross-Origin-Resource-Policy: same-origin`
- CSP with same-origin assets and `'wasm-unsafe-eval'` for WebAssembly
- MIME sniffing protection, restrictive referrer policy, and permissions policy

The Vite development and preview servers supply their respective headers
locally. Add the equivalent production configuration when a hosting provider is
selected.

`.github/workflows/ci.yml` runs lint, formatting, typechecking, unit tests,
production build/budgets, E2E tests, and PWA tests. It uploads the production
build as an artifact but does not deploy it.

## Accessibility validation

Automated Playwright + axe checks cover landing, onboarding, diagnostic,
dashboard, active training, every settings tab, dialogs, and the offline page.
Reduced-motion emulation is tested, and dialogs have unit-tested focus trapping,
Escape handling, and trigger-focus restoration.

See [docs/accessibility.md](docs/accessibility.md) for the manual NVDA,
VoiceOver, keyboard, forced-colors, and audio-description checklist. Automated
scans do not replace screen-reader or listening validation.

## Project structure

```text
src/
├── audio/                 # Audio graph, renderers, TypeScript and Rust DSP, worklets
├── calibration/           # AutoEQ, onboarding state, SPL, REW, manual EQ
├── diagnostic/            # Adaptive battery, domain tests, recommendations, audio
├── modules/               # EQ, Dynamics, Spatial, Level and module registry
├── progression/           # QUEST, Staircase, AFC, FSRS and streak logic
├── storage/               # IndexedDB schema, repositories, export/import
├── ui/
│   ├── app/               # Routes and Audio/Calibration/User providers
│   ├── components/        # Layout, audio controls, accessible common components
│   ├── pages/             # All routed pages, including Offline
│   └── styles/            # Global styles, motion and contrast preferences
└── test/                  # Vitest browser API mocks

e2e/                       # Journeys, accessibility and performance checks
e2e/pwa/                   # Production offline and install tests
public/                    # PWA icons, worklet and WASM assets
scripts/check-budgets.mjs  # Compressed production budget enforcement
```

## Documentation

- [Architecture](ARCHITECTURE.md)
- [Glossary](GLOSSARY.md)
- [Accessibility checklist](docs/accessibility.md)
- [ADR 0001: Web Audio platform](docs/adr/0001-platform-web-audio-worklet.md)
- [ADR 0002: Calibration](docs/adr/0002-calibration-autoeq-manual.md)
- [ADR 0003: Progression](docs/adr/0003-adaptive-progression-module-specific.md)
- [ADR 0004: Local-first storage](docs/adr/0004-local-first-indexeddb.md)

## License

This project is licensed under the [GNU General Public License v3.0](LICENSE).

## Privacy

There are no accounts, analytics, cloud sync, or application servers. Training
never leaves the browser unless the user explicitly exports a JSON backup.
Clearing browser storage or using **Clear All Data** permanently removes local
progress.
