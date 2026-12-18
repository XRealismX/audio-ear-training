/* tslint:disable */
/* eslint-disable */

/**
 * Biquad filter coefficients
 */
export class BiquadCoeffs {
    free(): void;
    [Symbol.dispose](): void;
    /**
     * Create highpass filter coefficients
     */
    static highpass(sample_rate: number, frequency: number, q: number): BiquadCoeffs;
    /**
     * Create high shelf filter coefficients
     */
    static highshelf(sample_rate: number, frequency: number, gain_db: number): BiquadCoeffs;
    /**
     * Create lowpass filter coefficients
     */
    static lowpass(sample_rate: number, frequency: number, q: number): BiquadCoeffs;
    /**
     * Create low shelf filter coefficients
     */
    static lowshelf(sample_rate: number, frequency: number, gain_db: number): BiquadCoeffs;
    constructor();
    /**
     * Create peaking EQ coefficients
     */
    static peaking(sample_rate: number, frequency: number, q: number, gain_db: number): BiquadCoeffs;
    a1: number;
    a2: number;
    b0: number;
    b1: number;
    b2: number;
}

/**
 * Biquad filter state wrapper for JS
 */
export class BiquadFilter {
    free(): void;
    [Symbol.dispose](): void;
    constructor();
    process(input: Float32Array): void;
    reset(): void;
    set_coeffs(coeffs: BiquadCoeffs): void;
}

/**
 * Compressor wrapper for JS
 */
export class Compressor {
    free(): void;
    [Symbol.dispose](): void;
    constructor(sample_rate: number);
    process(input_l: Float32Array, input_r: Float32Array, threshold: number, ratio: number, attack: number, release: number, knee: number, mode: number): void;
    reset(): void;
}

/**
 * Convolver wrapper for JS
 */
export class ConvolverWrapper {
    free(): void;
    [Symbol.dispose](): void;
    load_ir(ir: Float32Array | number[]): void;
    constructor(max_ir_len: number);
    process(input_l: Float32Array, input_r: Float32Array, wet: number, dry: number): void;
    reset(): void;
}

/**
 * Delay wrapper for JS
 */
export class Delay {
    free(): void;
    [Symbol.dispose](): void;
    constructor(sample_rate: number);
    process(input_l: Float32Array, input_r: Float32Array, delay_ms: number, feedback: number, wet: number, dry: number, mod_rate_hz: number, mod_depth_ms: number): void;
    reset(): void;
}

export function compute_loudness_lufs(buffer: Float32Array | number[], _sample_rate: number): number;

export function compute_peak(buffer: Float32Array | number[]): number;

/**
 * Audio analysis helpers
 */
export function compute_rms(buffer: Float32Array | number[]): number;

export function compute_true_peak(buffer: Float32Array | number[]): number;

/**
 * Pink noise generator
 */
export function generate_pink_noise(buffer: Float32Array): void;

/**
 * Initialize panic hook (call once at startup)
 */
export function init_panic_hook(): void;

/**
 * Process a single channel through a biquad filter
 * state must be a slice of length 4: [x1, x2, y1, y2]
 */
export function process_biquad(input: Float32Array, coeffs: BiquadCoeffs, state: Float32Array): void;

/**
 * Process buffer through waveshaper
 */
export function process_distortion(input: Float32Array, drive: number, mix: number, dtype: number): void;

/**
 * Distortion / Waveshaper
 */
export function waveshape(input: number, drive: number, dtype: number): number;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_biquadcoeffs_free: (a: number, b: number) => void;
    readonly __wbg_biquadfilter_free: (a: number, b: number) => void;
    readonly __wbg_compressor_free: (a: number, b: number) => void;
    readonly __wbg_convolverwrapper_free: (a: number, b: number) => void;
    readonly __wbg_delay_free: (a: number, b: number) => void;
    readonly __wbg_get_biquadcoeffs_a1: (a: number) => number;
    readonly __wbg_get_biquadcoeffs_a2: (a: number) => number;
    readonly __wbg_get_biquadcoeffs_b0: (a: number) => number;
    readonly __wbg_get_biquadcoeffs_b1: (a: number) => number;
    readonly __wbg_get_biquadcoeffs_b2: (a: number) => number;
    readonly __wbg_set_biquadcoeffs_a1: (a: number, b: number) => void;
    readonly __wbg_set_biquadcoeffs_a2: (a: number, b: number) => void;
    readonly __wbg_set_biquadcoeffs_b0: (a: number, b: number) => void;
    readonly __wbg_set_biquadcoeffs_b1: (a: number, b: number) => void;
    readonly __wbg_set_biquadcoeffs_b2: (a: number, b: number) => void;
    readonly biquadcoeffs_highpass: (a: number, b: number, c: number) => number;
    readonly biquadcoeffs_highshelf: (a: number, b: number, c: number) => number;
    readonly biquadcoeffs_lowpass: (a: number, b: number, c: number) => number;
    readonly biquadcoeffs_lowshelf: (a: number, b: number, c: number) => number;
    readonly biquadcoeffs_new: () => number;
    readonly biquadcoeffs_peaking: (a: number, b: number, c: number, d: number) => number;
    readonly biquadfilter_new: () => number;
    readonly biquadfilter_process: (a: number, b: number, c: number, d: number) => void;
    readonly biquadfilter_reset: (a: number) => void;
    readonly biquadfilter_set_coeffs: (a: number, b: number) => void;
    readonly compressor_new: (a: number) => number;
    readonly compressor_process: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number, k: number, l: number, m: number) => void;
    readonly compressor_reset: (a: number) => void;
    readonly compute_loudness_lufs: (a: number, b: number, c: number) => number;
    readonly compute_peak: (a: number, b: number) => number;
    readonly compute_rms: (a: number, b: number) => number;
    readonly compute_true_peak: (a: number, b: number) => number;
    readonly convolverwrapper_load_ir: (a: number, b: number, c: number) => void;
    readonly convolverwrapper_new: (a: number) => number;
    readonly convolverwrapper_process: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number) => void;
    readonly convolverwrapper_reset: (a: number) => void;
    readonly delay_new: (a: number) => number;
    readonly delay_process: (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number, i: number, j: number, k: number, l: number, m: number) => void;
    readonly delay_reset: (a: number) => void;
    readonly generate_pink_noise: (a: number, b: number, c: number) => void;
    readonly init_panic_hook: () => void;
    readonly process_biquad: (a: number, b: number, c: number, d: number, e: number, f: number, g: number) => void;
    readonly process_distortion: (a: number, b: number, c: number, d: number, e: number, f: number) => void;
    readonly waveshape: (a: number, b: number, c: number) => number;
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
