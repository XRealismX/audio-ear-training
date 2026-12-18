# ADR 0001: Web Platform with AudioWorklet + WASM DSP

## Status
Accepted

## Context
The platform must:
- Run in browsers (accessibility requirement)
- Deliver DAW-grade audio fidelity (48kHz/24-bit minimum, 96kHz support)
- Support real-time DSP for generative exercises and effects
- Enable low-latency monitoring for audio interface users
- Allow future extension to effects authoring

Options considered:
1. **Tone.js / Web Audio API native nodes** — Fastest MVP, but limited DSP flexibility, no sample-accurate scheduling for complex effects chains
2. **RNBO (Cycling '74)** — Visual patching, exports WASM AudioWorklet, excellent for effects authoring, but commercial licensing ($$$)
3. **FAUST → WASM** — Free, powerful functional DSP language, steep learning curve, no visual authoring
4. **AudioWorklet + custom TypeScript→WASM DSP** — Full control, no licensing, maximum flexibility for effects, requires DSP implementation effort

## Decision
**AudioWorklet + custom DSP (TypeScript compiled to WASM via wasm-bindgen/wasm-pack)** with a lightweight DSP framework (e.g., `fundamental` or custom).

Rationale:
- **No licensing costs** — Critical for sustainable project
- **Full DSP control** — Can implement any effect, analyzer, or generator
- **Sample-accurate scheduling** — AudioWorklet runs on audio thread
- **Effects authoring ready** — Architecture supports node graph building
- **TypeScript → WASM** — Shared types with frontend, single language
- **Future-proof** — Can swap DSP backend (RNBO/FAUST) without UI changes

## Consequences
**Positive:**
- Zero runtime licensing
- Pro-grade audio quality achievable
- Extensible to full effects rack
- Single language (TypeScript) across stack

**Negative:**
- Higher initial DSP implementation effort
- Need WASM toolchain expertise
- AudioWorklet browser support (all modern browsers, Safari 14.1+)

**Mitigation:**
- Start with core DSP primitives (biquad, compressor, convolver, delay, oscillator)
- Use `wasm-bindgen` + `wasm-pack` for smooth TS↔WASM interop
- Implement DSP in Rust (via `wasm-bindgen`) for performance-critical paths, TS for glue