/**
 * Browser API extensions exercised by the E2E specs.
 *
 * Chrome/Edge expose setSinkId() on AudioContext as a non-standard extension
 * for routing audio to a chosen output device. The specs stub it on the
 * prototype to simulate device selection, so declare it here to keep the
 * spec type-check in sync with the real browser. The application itself
 * feature-detects the method at runtime (see audio-context.ts), so this
 * declaration affects tests only.
 */
interface AudioContext {
  setSinkId(sinkId: string): Promise<void>;
}