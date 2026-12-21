# Accessibility validation

Target: **WCAG 2.1 AA**, with text alternatives for every audio-only task.

## Automated coverage

Run:

```bash
npm run test -- --run
npx playwright test e2e/accessibility.spec.ts
```

The current suite checks:

- Vitest/user-event keyboard operation for exercises, settings tabs, mobile
  navigation, and dialogs
- Modal focus trapping, Escape dismissal, and focus restoration to the invoking
  control
- Route titles, live announcements, heading focus, and a skip link
- Playwright + axe WCAG 2 A/AA and 2.1 A/AA scans of:
  - Landing and onboarding
  - Diagnostic assessment
  - Dashboard
  - Training setup and active exercise UI
  - Audio, Calibration, Data, and Preferences settings tabs
  - Add Profile dialog
  - Offline page
- Reduced-motion behavior through browser media emulation and the in-app
  override
- High-contrast rendering through the persisted in-app preference
- Secondary text and control contrast after animations have settled

No automated WCAG 2.1 AA violations remain in these scans. Automated results do
not establish full conformance: screen-reader pronunciation, audible stimulus
quality, and forced-colors behavior still require human review.

## Manual validation checklist

Record browser, OS, assistive-technology versions, date, and results with any
pull request that changes these flows.

### Keyboard only

- [ ] Start at the browser address bar and reach every interactive control
      without a pointer.
- [ ] Use **Skip to main content** on every route.
- [ ] Complete onboarding, the diagnostic, one session in every interaction
      mode, and settings changes.
- [ ] Confirm visible focus is never hidden behind the mobile sidebar, dialogs,
      install prompt, or offline notice.
- [ ] Open the mobile navigation; verify Tab and Shift+Tab wrap and Escape
      restores the menu button.
- [ ] Open every settings dialog; verify Tab and Shift+Tab wrap and Escape
      restores its trigger.
- [ ] Use Arrow keys, Home, and End on settings tabs.
- [ ] Verify A/B, 1–3, Space, Enter, sliders, and knobs do not interfere with
      text entry or links.

### NVDA (Windows, required manual pass)

- [ ] Test current NVDA with current Chrome and Firefox.
- [ ] Confirm route title and page-heading announcements are useful and not
      duplicated.
- [ ] Confirm onboarding step names and progress are announced.
- [ ] Confirm each Play control and answer radio has a distinct accessible name
      (transport buttons are grouped separately from the response radio group).
- [ ] Confirm correct/incorrect feedback, target descriptions, thresholds, and
      session completion are announced.
- [ ] Confirm tab, tabpanel, dialog, radio, slider, progressbar, status, and
      alert semantics.
- [ ] Confirm errors identify the failed action and recovery path.

**Status:** manual NVDA pass not performed in this development environment.

### VoiceOver (macOS/iOS, required manual pass)

- [ ] Test current VoiceOver with Safari on macOS; smoke-test iOS if the PWA is
      offered there.
- [ ] Repeat the route, wizard, exercise, feedback, dialog, and
      error-announcement checks above.
- [ ] Verify Web Audio playback starts after an intentional user gesture.
- [ ] Verify standalone/PWA navigation does not lose focus or local data.

**Status:** manual VoiceOver pass not performed in this development environment.

### Contrast and reflow

- [ ] Inspect normal text at 4.5:1 minimum and large text/non-text controls at
      3:1 minimum.
- [ ] Test the in-app High contrast preference and OS `prefers-contrast: more`.
- [ ] Test Windows forced-colors mode; ensure focus, selected answers, errors,
      and progress do not rely on background color.
- [ ] Zoom to 200% and reflow at 320 CSS px without two-dimensional scrolling or
      clipped controls.
- [ ] Verify selected/correct/incorrect states also include text or icons, not
      color alone.

### Motion and audio alternatives

- [ ] Enable OS reduced motion and confirm animations/transitions effectively
      stop.
- [ ] Enable in-app Reduced motion independently and confirm the same behavior
      after reload.
- [ ] Complete each module using only the visible interval labels, instructions,
      parameter values, and feedback descriptions.
- [ ] Confirm visualizer canvases have accessible labels and are not required to
      answer an exercise.
- [ ] Confirm compatibility mode reports that native calibration is active
      instead of claiming WASM is running.

## Known validation boundary

Audio descriptions expose the identity and parameters of stimuli, but they
cannot substitute for the perceptual act being trained. Manual review must
ensure descriptions do not reveal an answer before feedback while still making
every control and result understandable.
