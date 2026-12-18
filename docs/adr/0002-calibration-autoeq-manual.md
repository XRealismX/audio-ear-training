# ADR 0002: Calibration — AutoEQ Database + Device Enumeration + Manual SPL Fallback

## Status
Accepted

## Context
Accurate ear training requires compensating for:
1. **Headphone frequency response** — Varies wildly between models (10-20 dB deviations common)
2. **Audio interface output gain/impedance** — Affects level and frequency response
3. **Absolute SPL at ear** — Required for hearing threshold tests and loudness exercises

Options:
1. **AutoEQ only** — Database of 2000+ headphone profiles, applies inverse EQ. No absolute level.
2. **SPL meter calibration only** — User measures pink noise with calibrated mic/phone app. Accurate level, no freq correction.
3. **REW measurement import** — User runs Room EQ Wizard, imports .frd/.txt. Most accurate, high friction.
4. **Hybrid: AutoEQ + device enum + manual SPL + REW import** — Best coverage, progressive disclosure.

## Decision
**Hybrid approach with progressive disclosure:**

1. **Automatic (zero-effort):**
   - Enumerate audio devices via `navigator.mediaDevices.enumerateDevices()`
   - Match device labels to AutoEQ database (fuzzy match on model name)
   - Apply compensation curve if match found
   - Default to flat if no match

2. **Guided SPL Calibration (recommended):**
   - Play calibrated pink noise at known digital level (-20 dBFS RMS)
   - User measures with SPL meter app (e.g., NIOSH SLM, Decibel X) or hardware meter
   - Enter measured dB SPL → calculate gain offset
   - Store per-device profile

3. **Advanced: REW Import (optional):**
   - Accept .frd (frequency response data) or .txt exports
   - Parse and generate compensation curve
   - Override AutoEQ if provided

4. **Manual Override (always available):**
   - User can adjust compensation EQ manually
   - User can set custom gain offset
   - "Reset to auto" button

## Consequences
**Positive:**
- Works out-of-box for popular headphones (Sony MDR-7506, Sennheiser HD600, etc.)
- Accurate absolute level for hearing tests
- Power users get full control
- No required hardware purchase

**Negative:**
- AutoEQ match may be wrong (similar model names)
- SPL meter apps vary in accuracy (±2-3 dB typical)
- Device labels generic on some OSes (e.g., "USB Audio Device")

**Mitigation:**
- Confidence scoring on AutoEQ matches; prompt user to verify
- Recommend specific SPL meter apps with known accuracy
- Allow manual model selection from AutoEQ list
- Store multiple profiles per user (studio vs mobile headphones)