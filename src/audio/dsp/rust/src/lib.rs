//! DSP Primitives for Ear Training Platform
//! Compiled to WASM for AudioWorklet execution

use wasm_bindgen::prelude::*;

// Enable panic hook for better error messages in browser
#[cfg(feature = "console_error_panic_hook")]
use console_error_panic_hook;

// Use wee_alloc for smaller WASM size
#[cfg(feature = "wee_alloc")]
#[global_allocator]
static ALLOC: wee_alloc::WeeAlloc = wee_alloc::WeeAlloc::INIT;

/// Initialize panic hook (call once at startup)
#[wasm_bindgen]
pub fn init_panic_hook() {
    #[cfg(feature = "console_error_panic_hook")]
    console_error_panic_hook::set_once();
}

/// Biquad filter coefficients
#[wasm_bindgen]
#[derive(Clone, Copy, Debug)]
pub struct BiquadCoeffs {
    pub b0: f32, pub b1: f32, pub b2: f32,
    pub a1: f32, pub a2: f32,
}

#[wasm_bindgen]
impl BiquadCoeffs {
    #[wasm_bindgen(constructor)]
    pub fn new() -> BiquadCoeffs {
        BiquadCoeffs { b0: 1.0, b1: 0.0, b2: 0.0, a1: 0.0, a2: 0.0 }
    }

    /// Create peaking EQ coefficients
    pub fn peaking(sample_rate: f32, frequency: f32, q: f32, gain_db: f32) -> BiquadCoeffs {
        let a = 10f32.powf(gain_db / 40.0);
        let w0 = 2.0 * std::f32::consts::PI * frequency / sample_rate;
        let cos_w0 = w0.cos();
        let sin_w0 = w0.sin();
        let alpha = sin_w0 / (2.0 * q);

        let b0 = 1.0 + alpha * a;
        let b1 = -2.0 * cos_w0;
        let b2 = 1.0 - alpha * a;
        let a1 = b1;
        let a2 = 1.0 - alpha * a;

        // Normalize
        BiquadCoeffs {
            b0: b0 / (1.0 + alpha / a),
            b1: b1 / (1.0 + alpha / a),
            b2: b2 / (1.0 + alpha / a),
            a1: a1 / (1.0 + alpha / a),
            a2: a2 / (1.0 + alpha / a),
        }
    }

    /// Create lowpass filter coefficients
    pub fn lowpass(sample_rate: f32, frequency: f32, q: f32) -> BiquadCoeffs {
        let w0 = 2.0 * std::f32::consts::PI * frequency / sample_rate;
        let cos_w0 = w0.cos();
        let sin_w0 = w0.sin();
        let alpha = sin_w0 / (2.0 * q);

        let b0 = (1.0 - cos_w0) / 2.0;
        let b1 = 1.0 - cos_w0;
        let b2 = b0;
        let a0 = 1.0 + alpha;
        let a1 = -2.0 * cos_w0;
        let a2 = 1.0 - alpha;

        BiquadCoeffs {
            b0: b0 / a0,
            b1: b1 / a0,
            b2: b2 / a0,
            a1: a1 / a0,
            a2: a2 / a0,
        }
    }

    /// Create highpass filter coefficients
    pub fn highpass(sample_rate: f32, frequency: f32, q: f32) -> BiquadCoeffs {
        let w0 = 2.0 * std::f32::consts::PI * frequency / sample_rate;
        let cos_w0 = w0.cos();
        let sin_w0 = w0.sin();
        let alpha = sin_w0 / (2.0 * q);

        let b0 = (1.0 + cos_w0) / 2.0;
        let b1 = -(1.0 + cos_w0);
        let b2 = b0;
        let a0 = 1.0 + alpha;
        let a1 = -2.0 * cos_w0;
        let a2 = 1.0 - alpha;

        BiquadCoeffs {
            b0: b0 / a0,
            b1: b1 / a0,
            b2: b2 / a0,
            a1: a1 / a0,
            a2: a2 / a0,
        }
    }

    /// Create low shelf filter coefficients
    pub fn lowshelf(sample_rate: f32, frequency: f32, gain_db: f32) -> BiquadCoeffs {
        let a = 10f32.powf(gain_db / 40.0);
        let w0 = 2.0 * std::f32::consts::PI * frequency / sample_rate;
        let cos_w0 = w0.cos();
        let sin_w0 = w0.sin();
        let sqrt_a = a.sqrt();
        let two_sqrt_a = 2.0 * sqrt_a;

        let b0 = a * ((a + 1.0) - (a - 1.0) * cos_w0 + two_sqrt_a * sin_w0);
        let b1 = 2.0 * a * ((a - 1.0) - (a + 1.0) * cos_w0);
        let b2 = a * ((a + 1.0) - (a - 1.0) * cos_w0 - two_sqrt_a * sin_w0);
        let a0 = (a + 1.0) + (a - 1.0) * cos_w0 + two_sqrt_a * sin_w0;
        let a1 = -2.0 * ((a - 1.0) + (a + 1.0) * cos_w0);
        let a2 = (a + 1.0) + (a - 1.0) * cos_w0 - two_sqrt_a * sin_w0;

        BiquadCoeffs {
            b0: b0 / a0,
            b1: b1 / a0,
            b2: b2 / a0,
            a1: a1 / a0,
            a2: a2 / a0,
        }
    }

    /// Create high shelf filter coefficients
    pub fn highshelf(sample_rate: f32, frequency: f32, gain_db: f32) -> BiquadCoeffs {
        let a = 10f32.powf(gain_db / 40.0);
        let w0 = 2.0 * std::f32::consts::PI * frequency / sample_rate;
        let cos_w0 = w0.cos();
        let sin_w0 = w0.sin();
        let sqrt_a = a.sqrt();
        let two_sqrt_a = 2.0 * sqrt_a;

        let b0 = a * ((a + 1.0) + (a - 1.0) * cos_w0 + two_sqrt_a * sin_w0);
        let b1 = -2.0 * a * ((a - 1.0) + (a + 1.0) * cos_w0);
        let b2 = a * ((a + 1.0) + (a - 1.0) * cos_w0 - two_sqrt_a * sin_w0);
        let a0 = (a + 1.0) - (a - 1.0) * cos_w0 + two_sqrt_a * sin_w0;
        let a1 = 2.0 * ((a - 1.0) - (a + 1.0) * cos_w0);
        let a2 = (a + 1.0) - (a - 1.0) * cos_w0 - two_sqrt_a * sin_w0;

        BiquadCoeffs {
            b0: b0 / a0,
            b1: b1 / a0,
            b2: b2 / a0,
            a1: a1 / a0,
            a2: a2 / a0,
        }
    }
}

/// Biquad filter state (per channel)
#[derive(Clone, Copy, Debug)]
struct BiquadState {
    x1: f32, x2: f32,
    y1: f32, y2: f32,
}

impl BiquadState {
    fn new() -> Self { Self { x1: 0.0, x2: 0.0, y1: 0.0, y2: 0.0 } }
    fn process(&mut self, input: f32, coeffs: &BiquadCoeffs) -> f32 {
        let y = coeffs.b0 * input + coeffs.b1 * self.x1 + coeffs.b2 * self.x2
            - coeffs.a1 * self.y1 - coeffs.a2 * self.y2;
        self.x2 = self.x1;
        self.x1 = input;
        self.y2 = self.y1;
        self.y1 = y;
        y
    }
    fn reset(&mut self) { self.x1 = 0.0; self.x2 = 0.0; self.y1 = 0.0; self.y2 = 0.0; }
}

/// Process a single channel through a biquad filter
/// state must be a slice of length 4: [x1, x2, y1, y2]
#[wasm_bindgen]
pub fn process_biquad(input: &mut [f32], coeffs: &BiquadCoeffs, state: &mut [f32]) {
    // state = [x1, x2, y1, y2]
    let mut x1 = state[0];
    let mut x2 = state[1];
    let mut y1 = state[2];
    let mut y2 = state[3];

    for sample in input.iter_mut() {
        let input_val = *sample;
        let y = coeffs.b0 * input_val + coeffs.b1 * x1 + coeffs.b2 * x2
            - coeffs.a1 * y1 - coeffs.a2 * y2;
        let x2_new = x1;
        let x1_new = input_val;
        let y2_new = y1;
        let y1_new = y;
        *sample = y;
        x1 = x1_new;
        x2 = x2_new;
        y1 = y1_new;
        y2 = y2_new;
    }

    state[0] = x1;
    state[1] = x2;
    state[2] = y1;
    state[3] = y2;
}

/// Biquad filter state wrapper for JS
#[wasm_bindgen]
pub struct BiquadFilter {
    state: [f32; 4],
    coeffs: BiquadCoeffs,
}

#[wasm_bindgen]
impl BiquadFilter {
    #[wasm_bindgen(constructor)]
    pub fn new() -> BiquadFilter {
        BiquadFilter {
            state: [0.0, 0.0, 0.0, 0.0],
            coeffs: BiquadCoeffs::new(),
        }
    }

    pub fn set_coeffs(&mut self, coeffs: &BiquadCoeffs) {
        self.coeffs = *coeffs;
    }

    pub fn process(&mut self, input: &mut [f32]) {
        process_biquad(input, &self.coeffs, &mut self.state);
    }

    pub fn reset(&mut self) {
        self.state = [0.0, 0.0, 0.0, 0.0];
    }
}

/// Compressor state
struct CompressorState {
    envelope: f32,
    sample_rate: f32,
}

impl CompressorState {
    fn new(sample_rate: f32) -> Self { Self { envelope: 1.0, sample_rate } }
    fn process(&mut self, input: f32, threshold_db: f32, ratio: f32, attack_ms: f32, release_ms: f32, knee_db: f32, mode: u8) -> f32 {
        let input_db = 20.0 * input.abs().max(1e-10).log10();
        let ratio = ratio.max(1.0);

        // 0 = compressor, 1 = limiter, 2 = expander, 3 = gate.
        // The gain computer returns positive attenuation in every mode.
        let reduction_db = if mode <= 1 {
            let over = input_db - threshold_db;
            if over <= 0.0 {
                0.0
            } else if knee_db > 0.0 && over < knee_db {
                over * over / (2.0 * knee_db) * (1.0 - 1.0 / ratio)
            } else {
                over * (1.0 - 1.0 / ratio)
            }
        } else {
            let under = threshold_db - input_db;
            if under <= 0.0 {
                0.0
            } else if knee_db > 0.0 && under < knee_db {
                under * under / (2.0 * knee_db) * (ratio - 1.0)
            } else {
                under * (ratio - 1.0)
            }
        };

        let attack_coeff = (-1.0 / (attack_ms.max(0.001) * self.sample_rate / 1000.0)).exp();
        let release_coeff = (-1.0 / (release_ms.max(0.001) * self.sample_rate / 1000.0)).exp();
        let target_gain = 10f32.powf(-reduction_db.min(80.0) / 20.0);
        if target_gain < self.envelope {
            self.envelope = attack_coeff * self.envelope + (1.0 - attack_coeff) * target_gain;
        } else {
            self.envelope = release_coeff * self.envelope + (1.0 - release_coeff) * target_gain;
        }

        input * self.envelope
    }
    fn reset(&mut self) { self.envelope = 1.0; }
}

/// Compressor wrapper for JS
#[wasm_bindgen]
pub struct Compressor {
    left: CompressorState,
    right: CompressorState,
}

#[wasm_bindgen]
impl Compressor {
    #[wasm_bindgen(constructor)]
    pub fn new(sample_rate: f32) -> Compressor {
        Compressor {
            left: CompressorState::new(sample_rate),
            right: CompressorState::new(sample_rate),
        }
    }

    pub fn process(&mut self, input_l: &mut [f32], input_r: &mut [f32],
                   threshold: f32, ratio: f32, attack: f32, release: f32, knee: f32, mode: u8) {
        for i in 0..input_l.len() {
            input_l[i] = self.left.process(input_l[i], threshold, ratio, attack, release, knee, mode);
            input_r[i] = self.right.process(input_r[i], threshold, ratio, attack, release, knee, mode);
        }
    }

    pub fn reset(&mut self) {
        self.left.reset();
        self.right.reset();
    }
}

/// Delay line with modulation
struct DelayLine {
    buffer: Vec<f32>,
    write_pos: usize,
    read_pos: f32,
    max_len: usize,
    feedback: f32,
    modulation_phase: f32,
    modulation_rate: f32,
    modulation_depth: f32,
    sample_rate: f32,
}

impl DelayLine {
    fn new(max_delay_ms: f32, sample_rate: f32) -> Self {
        let max_len = ((max_delay_ms / 1000.0) * sample_rate) as usize + 1;
        Self {
            buffer: vec![0.0; max_len],
            write_pos: 0,
            read_pos: 0.0,
            max_len,
            feedback: 0.0,
            modulation_phase: 0.0,
            modulation_rate: 0.0,
            modulation_depth: 0.0,
            sample_rate,
        }
    }

    fn process(&mut self, input: f32, delay_ms: f32, feedback: f32, wet: f32, dry: f32,
               mod_rate_hz: f32, mod_depth_ms: f32) -> f32 {
        self.feedback = feedback;
        self.modulation_rate = mod_rate_hz;
        self.modulation_depth = mod_depth_ms;

        // Update modulation
        self.modulation_phase += 2.0 * std::f32::consts::PI * self.modulation_rate / self.sample_rate;
        if self.modulation_phase > 2.0 * std::f32::consts::PI { self.modulation_phase -= 2.0 * std::f32::consts::PI; }

        let mod_delay = self.modulation_depth * self.modulation_phase.sin();
        let delay_samples = ((delay_ms + mod_delay) / 1000.0 * self.sample_rate) as usize;
        let delay_samples = delay_samples.min(self.max_len - 1);

        self.read_pos = (self.write_pos as f32 - delay_samples as f32) % self.max_len as f32;
        if self.read_pos < 0.0 { self.read_pos += self.max_len as f32; }

        // Linear interpolation
        let read_idx = self.read_pos as usize;
        let read_frac = self.read_pos - read_idx as f32;
        let next_idx = (read_idx + 1) % self.max_len;
        let delayed = self.buffer[read_idx] * (1.0 - read_frac) + self.buffer[next_idx] * read_frac;

        // Write input + feedback
        self.buffer[self.write_pos] = input + delayed * self.feedback;
        self.write_pos = (self.write_pos + 1) % self.max_len;

        input * dry + delayed * wet
    }

    fn process_buffer(&mut self, input: &mut [f32], delay_ms: f32, feedback: f32, wet: f32, dry: f32,
               mod_rate_hz: f32, mod_depth_ms: f32) {
        for sample in input.iter_mut() {
            *sample = self.process(*sample, delay_ms, feedback, wet, dry, mod_rate_hz, mod_depth_ms);
        }
    }

    fn reset(&mut self) { self.buffer.fill(0.0); self.write_pos = 0; self.read_pos = 0.0; }
}

/// Delay wrapper for JS
#[wasm_bindgen]
pub struct Delay {
    left: DelayLine,
    right: DelayLine,
}

#[wasm_bindgen]
impl Delay {
    #[wasm_bindgen(constructor)]
    pub fn new(sample_rate: f32) -> Delay {
        Delay {
            left: DelayLine::new(2000.0, sample_rate),
            right: DelayLine::new(2000.0, sample_rate),
        }
    }

    pub fn process(&mut self, input_l: &mut [f32], input_r: &mut [f32], 
                   delay_ms: f32, feedback: f32, wet: f32, dry: f32,
                   mod_rate_hz: f32, mod_depth_ms: f32) {
        self.left.process_buffer(input_l, delay_ms, feedback, wet, dry, 0.0, 0.0);
        self.right.process_buffer(input_r, delay_ms, feedback, wet, dry, 0.0, 0.0);
    }

    pub fn reset(&mut self) {
        self.left.reset();
        self.right.reset();
    }
}

/// Convolver (simple direct convolution for short IRs)
struct Convolver {
    ir: Vec<f32>,
    ir_len: usize,
    input_buffer: Vec<f32>,
    buffer_pos: usize,
}

impl Convolver {
    fn new(ir: &[f32], max_ir_len: usize) -> Self {
        let mut convolver = Self {
            ir: ir.to_vec(),
            ir_len: ir.len().min(max_ir_len),
            input_buffer: vec![0.0; max_ir_len],
            buffer_pos: 0,
        };
        convolver.ir.resize(max_ir_len, 0.0);
        convolver
    }

    fn process(&mut self, input: f32, wet: f32, dry: f32) -> f32 {
        self.input_buffer[self.buffer_pos] = input;
        let mut output = 0.0;
        for i in 0..self.ir_len {
            let idx = (self.buffer_pos + self.ir_len - i) % self.ir_len;
            output += self.input_buffer[idx] * self.ir[i];
        }
        self.buffer_pos = (self.buffer_pos + 1) % self.ir_len;
        input * dry + output * wet
    }

    fn process_buffer(&mut self, input: &mut [f32], wet: f32, dry: f32) {
        for sample in input.iter_mut() {
            *sample = self.process(*sample, wet, dry);
        }
    }

    fn load_ir(&mut self, ir: &[f32]) {
        self.ir_len = ir.len().min(self.ir.len());
        self.ir[..self.ir_len].copy_from_slice(&ir[..self.ir_len]);
    }

    fn reset(&mut self) { self.input_buffer.fill(0.0); self.buffer_pos = 0; }
}

/// Convolver wrapper for JS
#[wasm_bindgen]
pub struct ConvolverWrapper {
    left: Convolver,
    right: Convolver,
}

#[wasm_bindgen]
impl ConvolverWrapper {
    #[wasm_bindgen(constructor)]
    pub fn new(max_ir_len: usize) -> ConvolverWrapper {
        ConvolverWrapper {
            left: Convolver::new(&[], max_ir_len),
            right: Convolver::new(&[], max_ir_len),
        }
    }

    pub fn load_ir(&mut self, ir: &[f32]) {
        self.left.load_ir(ir);
        self.right.load_ir(ir);
    }

    pub fn process(&mut self, input_l: &mut [f32], input_r: &mut [f32], wet: f32, dry: f32) {
        self.left.process_buffer(input_l, wet, dry);
        self.right.process_buffer(input_r, wet, dry);
    }

    pub fn reset(&mut self) {
        self.left.reset();
        self.right.reset();
    }
}

/// Distortion / Waveshaper
#[wasm_bindgen]
pub fn waveshape(input: f32, drive: f32, dtype: u8) -> f32 {
    let x = (input * drive).tanh(); // Soft clip base
    match dtype {
        0 => x, // Soft clip
        1 => x.clamp(-0.8, 0.8), // Hard clip
        2 => (input * drive).atan() * 0.6366, // Tube-like (arctan)
        3 => (input * drive).tanh() * (1.0 + 0.5 * (input * drive).tanh().powi(2)), // Tape-like
        _ => x,
    }
}

/// Process buffer through waveshaper
#[wasm_bindgen]
pub fn process_distortion(input: &mut [f32], drive: f32, mix: f32, dtype: u8) {
    for sample in input.iter_mut() {
        let clean = *sample;
        let distorted = waveshape(*sample, drive, dtype);
        *sample = distorted * mix + clean * (1.0 - mix);
    }
}

/// Audio analysis helpers
#[wasm_bindgen]
pub fn compute_rms(buffer: &[f32]) -> f32 {
    let sum_sq: f32 = buffer.iter().map(|x| x * x).sum();
    (sum_sq / buffer.len() as f32).sqrt()
}

#[wasm_bindgen]
pub fn compute_peak(buffer: &[f32]) -> f32 {
    buffer.iter().map(|x| x.abs()).fold(0.0, f32::max)
}

#[wasm_bindgen]
pub fn compute_loudness_lufs(buffer: &[f32], _sample_rate: f32) -> f32 {
    let rms = compute_rms(buffer);
    20.0 * rms.log10() - 0.691
}

#[wasm_bindgen]
pub fn compute_true_peak(buffer: &[f32]) -> f32 {
    compute_peak(buffer) * 1.25
}

/// Pink noise generator
#[wasm_bindgen]
pub fn generate_pink_noise(buffer: &mut [f32]) {
    let mut b0 = 0.0; let mut b1 = 0.0; let mut b2 = 0.0; 
    let mut b3 = 0.0; let mut b4 = 0.0; let mut b5 = 0.0; let mut b6 = 0.0;
    
    // Simple LCG for deterministic noise
    let mut seed: u64 = 1;
    
    for sample in buffer.iter_mut() {
        seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        let white = ((seed >> 32) as f32 / u32::MAX as f32) * 2.0 - 1.0;
        
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        let out = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362;
        b6 = white * 0.115926;
        *sample = out * 0.11;
    }
}

#[cfg(test)]
mod tests {
    use super::Compressor;

    fn settled_peak(input: f32, ratio: f32, mode: u8) -> f32 {
        let mut compressor = Compressor::new(48_000.0);
        let mut left = vec![input; 9_600];
        let mut right = vec![input; 9_600];
        compressor.process(&mut left, &mut right, -20.0, ratio, 1.0, 50.0, 0.0, mode);
        left[4_800..].iter().map(|sample| sample.abs()).fold(0.0, f32::max)
    }

    #[test]
    fn dynamics_modes_apply_the_expected_gain_laws() {
        let compressed = settled_peak(0.5, 4.0, 0);
        let limited = settled_peak(0.5, 20.0, 1);
        let expanded = settled_peak(0.01, 2.0, 2);
        let gated = settled_peak(0.01, 8.0, 3);

        assert!(compressed < 0.25 && compressed > 0.01, "compressor peak: {compressed}");
        assert!(limited < compressed, "limiter peak: {limited}, compressor peak: {compressed}");
        assert!(expanded < 0.0025, "expander peak: {expanded}");
        assert!(gated < expanded * 0.1, "gate peak: {gated}, expander peak: {expanded}");
    }
}