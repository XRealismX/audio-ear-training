# Glossary — Audio Engineering Ear Training Platform

## Core Domain Terms

**Adaptive Training Path** : A personalized, non-linear sequence of training
modules generated from diagnostic results and user goals. Unlike a fixed
curriculum, the path reorders, adds, or removes modules based on ongoing
performance data.

**Audio Interface** : Hardware that converts analog audio signals to/from
digital (ADC/DAC), connecting microphones, instruments, and monitors to a
computer. Critical for calibration accuracy.

**Calibration Profile** : A data structure capturing the frequency response,
gain staging, and latency characteristics of a specific headphone/interface
combination. Used to normalize exercise playback.

**Diagnostic Battery** : The complete set of assessment exercises administered
on first use (and periodically) to establish baseline proficiency across all
training domains.

**Discrimination Threshold** : The smallest perceivable difference in a
parameter (frequency, gain, time, etc.) that a user can reliably detect.
Measured via adaptive staircase procedures.

**Timbre Discrimination** : The ability to detect whether two sounds originate
from the same or different sources, especially when the sources are acoustically
similar. Measured by the **Timbre Discrimination** diagnostic battery.

**Source Identification** : The ability to label which of a known set of sources
produced a sound. Measured by the **Source Identification** diagnostic battery.

**Exercise Module** : A self-contained training unit targeting a specific audio
engineering skill (e.g., "EQ Trainer," "Dynamics Trainer"). Modules are
composable and can be completed in any order.

**Generative Exercise** : An exercise instance created algorithmically at
runtime from parameter ranges rather than selected from a fixed pool. Ensures
infinite variation and precise difficulty control.

**Headphone Compensation** : An inverse EQ curve applied to flatten the
frequency response of a specific headphone model, derived from measurement
databases (e.g., AutoEQ) or user measurements.

**Interaction Mode** : The user interface paradigm for an exercise: A/B
comparison, adjust-and-match, multiple choice, or forced-choice discrimination
(2AFC/3AFC).

**Module-Specific Algorithm** : A difficulty progression strategy tailored to a
training domain (e.g., QUEST staircase for threshold finding, FSRS for
retention, custom for mix balance).

**Perceptual Parameter** : A parameter mapped to human perception (e.g.,
"brightness" → high-shelf gain, "punch" → transient shape) rather than raw DSP
values.

**Psychoacoustic Validation** : Verification that exercise stimuli produce the
intended perceptual effect at the intended threshold, using established
psychoacoustic models (ISO 226, Moore-Glasberg).

**SPL Calibration** : The process of establishing absolute sound pressure level
at the listener's ear using a reference signal and calibrated measurement
device.

**Training Domain** : A high-level category of audio engineering hearing skill
(Frequency, Dynamics, Spatial, Temporal, Spectral, Level, Pitch, Timbre, Mix).

**User Goal** : A declared learning objective (e.g., "improve compression
hearing," "master EQ matching") that influences module selection and progression
weighting.

## Technical Terms

**AudioWorklet** : A Web Audio API feature enabling sample-accurate, low-latency
audio processing in a dedicated worker thread. Required for professional-grade
DSP.

**AutoEQ Database** : Community-maintained repository of headphone frequency
response measurements and corresponding compensation curves.

**IndexedDB** : Browser-native transactional database for client-side
persistence. Used for local-only progress storage.

**WASM (WebAssembly)** : Binary instruction format enabling near-native
performance for DSP code compiled from Rust/C++/TypeScript in the browser.

**Web Audio API** : Browser API for audio routing, processing, and synthesis.
Foundation for all audio engine work.

## Calibration Terms

**Device Enumeration** : Querying available audio input/output devices via
`navigator.mediaDevices.enumerateDevices()` to identify interface/headphone
models.

**Measurement Microphone** : Calibrated microphone (e.g., miniDSP UMIK-1) used
for acoustic measurements of headphone/room response.

**Pink Noise** : Signal with equal energy per octave, used for SPL calibration
and frequency response measurement.

**Reference Level** : Standard monitoring level (e.g., 83 dB SPL C-weighted for
film, 79 dB for music) used as calibration target.

**Room EQ Wizard (REW)** : Free acoustic measurement software. Export formats
(.frd, .txt) supported for custom calibration import.

## Progress Terms

**FSRS (Free Spaced Repetition Scheduler)** : Modern spaced repetition algorithm
optimizing review intervals for long-term retention.

**QUEST (Quick Estimation of Sequential Thresholds)** : Bayesian adaptive
staircase procedure for efficient threshold estimation.

**SM-2 (SuperMemo 2)** : Classic spaced repetition algorithm used in Anki and
similar systems.

**Staircase Procedure** : Adaptive method adjusting difficulty up/down based on
correct/incorrect responses to converge on threshold.

**AFC (Alternative Forced Choice)** : A response method in which the listener
selects the different stimulus from two or more labelled intervals (2AFC/3AFC).

**Threshold Estimate** : The estimated discrimination threshold with its method,
trial count, standard error, and confidence. Diagnostic results also expose a
95% confidence interval.

**Exercise Seed** : A numeric value combined with difficulty parameters to
create a deterministic Generative Exercise. The same seed and parameters
reproduce the same stimulus.

**Training Session** : A group of ten completed training trials in one module
and interaction mode. Completed sessions are persisted separately from
individual Trials for dashboard statistics.

**Streak** : Consecutive calendar days with completed training activity, derived
from sessions and module progress rather than merely opening the app.

## Audio Measurement Terms

**LUFS (Loudness Units Full Scale)** : Perceptually weighted loudness units used
by the Level module for gain matching and loudness discrimination.

**True Peak** : The estimated maximum level between digital samples, expressed
in dBTP. It can exceed the largest individual sample value.

**Crest Factor** : The difference between peak and RMS level, used to describe a
signal's dynamic range.

**Q (Quality Factor)** : A parametric filter's center-frequency-to-bandwidth
ratio. Higher Q produces a narrower EQ band.

**Stereo Width** : The perceived breadth of a stereo signal, controlled by the
relationship between mid and side content.

**Inter-channel Correlation** : A measure of similarity between left and right
channels. Values near +1 indicate mono-compatible content; values near -1
indicate substantial out-of-phase content.

## Platform and Delivery Terms

**PWA (Progressive Web App)** : An installable web application with a manifest,
standalone display mode, and offline-capable service worker.

**Service Worker** : A browser-managed script that intercepts network requests
and serves cached application and audio assets when offline.

**Workbox** : The service-worker tooling used by `vite-plugin-pwa` to precache
the application shell and apply cache-first audio routing.

**Cache First** : A fetch strategy that returns a cached response when available
and uses the network otherwise. Static app and audio assets use this strategy;
the app has no API.

**Compatibility Mode** : The native Web Audio playback path used when
AudioWorklet or WASM cannot initialize. Rendered exercises and biquad/SPL
calibration remain available and Settings reports the fallback explicitly.

**COOP/COEP** : Cross-Origin-Opener-Policy and Cross-Origin-Embedder-Policy
headers that isolate the application origin and require cross-origin resources
to opt in. Production uses `same-origin` and `require-corp` respectively.

**Content Security Policy (CSP)** : A response header that restricts executable
code and resource origins. The production policy permits same-origin assets and
WebAssembly evaluation without remote application scripts.

**Before Install Prompt** : A browser event that lets the app defer and invoke
its native PWA installation prompt. The `appinstalled` event confirms
installation and clears the prompt.

## Accessibility Terms

**WCAG 2.1 AA** : The accessibility conformance target covering perceivable,
operable, understandable, and robust UI. Automated scans are supplemented by
manual assistive-technology checks.

**Live Region** : An ARIA-enabled DOM region that announces changes such as
route transitions, answer feedback, errors, and offline status to screen
readers.

**Reduced Motion** : An OS preference or in-app override that effectively
disables nonessential animations and transitions.

**High Contrast** : An OS or in-app display mode that strengthens text, border,
and focus contrast. Windows forced-colors mode is handled separately with system
colors.

**Audio Description** : Text identifying audio controls, interval roles,
stimulus parameters, and feedback. Descriptions are revealed before or after
answering as appropriate so they do not disclose the correct answer prematurely.
