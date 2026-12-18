/* @ts-self-types="./ear_training_dsp.d.ts" */

/**
 * Biquad filter coefficients
 */
export class BiquadCoeffs {
    static __wrap(ptr) {
        const obj = Object.create(BiquadCoeffs.prototype);
        obj.__wbg_ptr = ptr;
        BiquadCoeffsFinalization.register(obj, obj.__wbg_ptr, obj);
        return obj;
    }
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        BiquadCoeffsFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_biquadcoeffs_free(ptr, 0);
    }
    /**
     * Create highpass filter coefficients
     * @param {number} sample_rate
     * @param {number} frequency
     * @param {number} q
     * @returns {BiquadCoeffs}
     */
    static highpass(sample_rate, frequency, q) {
        const ret = wasm.biquadcoeffs_highpass(sample_rate, frequency, q);
        return BiquadCoeffs.__wrap(ret);
    }
    /**
     * Create high shelf filter coefficients
     * @param {number} sample_rate
     * @param {number} frequency
     * @param {number} gain_db
     * @returns {BiquadCoeffs}
     */
    static highshelf(sample_rate, frequency, gain_db) {
        const ret = wasm.biquadcoeffs_highshelf(sample_rate, frequency, gain_db);
        return BiquadCoeffs.__wrap(ret);
    }
    /**
     * Create lowpass filter coefficients
     * @param {number} sample_rate
     * @param {number} frequency
     * @param {number} q
     * @returns {BiquadCoeffs}
     */
    static lowpass(sample_rate, frequency, q) {
        const ret = wasm.biquadcoeffs_lowpass(sample_rate, frequency, q);
        return BiquadCoeffs.__wrap(ret);
    }
    /**
     * Create low shelf filter coefficients
     * @param {number} sample_rate
     * @param {number} frequency
     * @param {number} gain_db
     * @returns {BiquadCoeffs}
     */
    static lowshelf(sample_rate, frequency, gain_db) {
        const ret = wasm.biquadcoeffs_lowshelf(sample_rate, frequency, gain_db);
        return BiquadCoeffs.__wrap(ret);
    }
    constructor() {
        const ret = wasm.biquadcoeffs_new();
        this.__wbg_ptr = ret;
        BiquadCoeffsFinalization.register(this, this.__wbg_ptr, this);
        return this;
    }
    /**
     * Create peaking EQ coefficients
     * @param {number} sample_rate
     * @param {number} frequency
     * @param {number} q
     * @param {number} gain_db
     * @returns {BiquadCoeffs}
     */
    static peaking(sample_rate, frequency, q, gain_db) {
        const ret = wasm.biquadcoeffs_peaking(sample_rate, frequency, q, gain_db);
        return BiquadCoeffs.__wrap(ret);
    }
    /**
     * @returns {number}
     */
    get a1() {
        const ret = wasm.__wbg_get_biquadcoeffs_a1(this.__wbg_ptr);
        return ret;
    }
    /**
     * @returns {number}
     */
    get a2() {
        const ret = wasm.__wbg_get_biquadcoeffs_a2(this.__wbg_ptr);
        return ret;
    }
    /**
     * @returns {number}
     */
    get b0() {
        const ret = wasm.__wbg_get_biquadcoeffs_b0(this.__wbg_ptr);
        return ret;
    }
    /**
     * @returns {number}
     */
    get b1() {
        const ret = wasm.__wbg_get_biquadcoeffs_b1(this.__wbg_ptr);
        return ret;
    }
    /**
     * @returns {number}
     */
    get b2() {
        const ret = wasm.__wbg_get_biquadcoeffs_b2(this.__wbg_ptr);
        return ret;
    }
    /**
     * @param {number} arg0
     */
    set a1(arg0) {
        wasm.__wbg_set_biquadcoeffs_a1(this.__wbg_ptr, arg0);
    }
    /**
     * @param {number} arg0
     */
    set a2(arg0) {
        wasm.__wbg_set_biquadcoeffs_a2(this.__wbg_ptr, arg0);
    }
    /**
     * @param {number} arg0
     */
    set b0(arg0) {
        wasm.__wbg_set_biquadcoeffs_b0(this.__wbg_ptr, arg0);
    }
    /**
     * @param {number} arg0
     */
    set b1(arg0) {
        wasm.__wbg_set_biquadcoeffs_b1(this.__wbg_ptr, arg0);
    }
    /**
     * @param {number} arg0
     */
    set b2(arg0) {
        wasm.__wbg_set_biquadcoeffs_b2(this.__wbg_ptr, arg0);
    }
}
if (Symbol.dispose) BiquadCoeffs.prototype[Symbol.dispose] = BiquadCoeffs.prototype.free;

/**
 * Biquad filter state wrapper for JS
 */
export class BiquadFilter {
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        BiquadFilterFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_biquadfilter_free(ptr, 0);
    }
    constructor() {
        const ret = wasm.biquadfilter_new();
        this.__wbg_ptr = ret;
        BiquadFilterFinalization.register(this, this.__wbg_ptr, this);
        return this;
    }
    /**
     * @param {Float32Array} input
     */
    process(input) {
        var ptr0 = passArrayF32ToWasm0(input, wasm.__wbindgen_malloc);
        var len0 = WASM_VECTOR_LEN;
        wasm.biquadfilter_process(this.__wbg_ptr, ptr0, len0, addHeapObject(input));
    }
    reset() {
        wasm.biquadfilter_reset(this.__wbg_ptr);
    }
    /**
     * @param {BiquadCoeffs} coeffs
     */
    set_coeffs(coeffs) {
        _assertClass(coeffs, BiquadCoeffs);
        wasm.biquadfilter_set_coeffs(this.__wbg_ptr, coeffs.__wbg_ptr);
    }
}
if (Symbol.dispose) BiquadFilter.prototype[Symbol.dispose] = BiquadFilter.prototype.free;

/**
 * Compressor wrapper for JS
 */
export class Compressor {
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        CompressorFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_compressor_free(ptr, 0);
    }
    /**
     * @param {number} sample_rate
     */
    constructor(sample_rate) {
        const ret = wasm.compressor_new(sample_rate);
        this.__wbg_ptr = ret;
        CompressorFinalization.register(this, this.__wbg_ptr, this);
        return this;
    }
    /**
     * @param {Float32Array} input_l
     * @param {Float32Array} input_r
     * @param {number} threshold
     * @param {number} ratio
     * @param {number} attack
     * @param {number} release
     * @param {number} knee
     * @param {number} mode
     */
    process(input_l, input_r, threshold, ratio, attack, release, knee, mode) {
        const val3 = +threshold;
        const val4 = +ratio;
        const val5 = +attack;
        const val6 = +release;
        const val7 = +knee;
        const val8 = +mode;
        let ptr0, len0, ptr1, len1;
        try {
            ptr0 = passArrayF32ToWasm0(input_l, wasm.__wbindgen_malloc);
            len0 = WASM_VECTOR_LEN;
            ptr1 = passArrayF32ToWasm0(input_r, wasm.__wbindgen_malloc);
            len1 = WASM_VECTOR_LEN;
        } catch (e) {
            if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 4, 4); }
            if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 4, 4); }
            throw e;
        }
        wasm.compressor_process(this.__wbg_ptr, ptr0, len0, addHeapObject(input_l), ptr1, len1, addHeapObject(input_r), val3, val4, val5, val6, val7, val8);
    }
    reset() {
        wasm.compressor_reset(this.__wbg_ptr);
    }
}
if (Symbol.dispose) Compressor.prototype[Symbol.dispose] = Compressor.prototype.free;

/**
 * Convolver wrapper for JS
 */
export class ConvolverWrapper {
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        ConvolverWrapperFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_convolverwrapper_free(ptr, 0);
    }
    /**
     * @param {Float32Array | number[]} ir
     */
    load_ir(ir) {
        const ptr0 = passArrayF32ToWasm0(ir, wasm.__wbindgen_malloc);
        const len0 = WASM_VECTOR_LEN;
        wasm.convolverwrapper_load_ir(this.__wbg_ptr, ptr0, len0);
    }
    /**
     * @param {number} max_ir_len
     */
    constructor(max_ir_len) {
        const ret = wasm.convolverwrapper_new(max_ir_len);
        this.__wbg_ptr = ret;
        ConvolverWrapperFinalization.register(this, this.__wbg_ptr, this);
        return this;
    }
    /**
     * @param {Float32Array} input_l
     * @param {Float32Array} input_r
     * @param {number} wet
     * @param {number} dry
     */
    process(input_l, input_r, wet, dry) {
        const val3 = +wet;
        const val4 = +dry;
        let ptr0, len0, ptr1, len1;
        try {
            ptr0 = passArrayF32ToWasm0(input_l, wasm.__wbindgen_malloc);
            len0 = WASM_VECTOR_LEN;
            ptr1 = passArrayF32ToWasm0(input_r, wasm.__wbindgen_malloc);
            len1 = WASM_VECTOR_LEN;
        } catch (e) {
            if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 4, 4); }
            if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 4, 4); }
            throw e;
        }
        wasm.convolverwrapper_process(this.__wbg_ptr, ptr0, len0, addHeapObject(input_l), ptr1, len1, addHeapObject(input_r), val3, val4);
    }
    reset() {
        wasm.convolverwrapper_reset(this.__wbg_ptr);
    }
}
if (Symbol.dispose) ConvolverWrapper.prototype[Symbol.dispose] = ConvolverWrapper.prototype.free;

/**
 * Delay wrapper for JS
 */
export class Delay {
    __destroy_into_raw() {
        const ptr = this.__wbg_ptr;
        this.__wbg_ptr = 0;
        DelayFinalization.unregister(this);
        return ptr;
    }
    free() {
        const ptr = this.__destroy_into_raw();
        wasm.__wbg_delay_free(ptr, 0);
    }
    /**
     * @param {number} sample_rate
     */
    constructor(sample_rate) {
        const ret = wasm.delay_new(sample_rate);
        this.__wbg_ptr = ret;
        DelayFinalization.register(this, this.__wbg_ptr, this);
        return this;
    }
    /**
     * @param {Float32Array} input_l
     * @param {Float32Array} input_r
     * @param {number} delay_ms
     * @param {number} feedback
     * @param {number} wet
     * @param {number} dry
     * @param {number} mod_rate_hz
     * @param {number} mod_depth_ms
     */
    process(input_l, input_r, delay_ms, feedback, wet, dry, mod_rate_hz, mod_depth_ms) {
        const val3 = +delay_ms;
        const val4 = +feedback;
        const val5 = +wet;
        const val6 = +dry;
        const val7 = +mod_rate_hz;
        const val8 = +mod_depth_ms;
        let ptr0, len0, ptr1, len1;
        try {
            ptr0 = passArrayF32ToWasm0(input_l, wasm.__wbindgen_malloc);
            len0 = WASM_VECTOR_LEN;
            ptr1 = passArrayF32ToWasm0(input_r, wasm.__wbindgen_malloc);
            len1 = WASM_VECTOR_LEN;
        } catch (e) {
            if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 4, 4); }
            if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 4, 4); }
            throw e;
        }
        wasm.delay_process(this.__wbg_ptr, ptr0, len0, addHeapObject(input_l), ptr1, len1, addHeapObject(input_r), val3, val4, val5, val6, val7, val8);
    }
    reset() {
        wasm.delay_reset(this.__wbg_ptr);
    }
}
if (Symbol.dispose) Delay.prototype[Symbol.dispose] = Delay.prototype.free;

/**
 * @param {Float32Array | number[]} buffer
 * @param {number} _sample_rate
 * @returns {number}
 */
export function compute_loudness_lufs(buffer, _sample_rate) {
    const val2 = +_sample_rate;
    const ptr0 = passArrayF32ToWasm0(buffer, wasm.__wbindgen_malloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.compute_loudness_lufs(ptr0, len0, val2);
    return ret;
}

/**
 * @param {Float32Array | number[]} buffer
 * @returns {number}
 */
export function compute_peak(buffer) {
    const ptr0 = passArrayF32ToWasm0(buffer, wasm.__wbindgen_malloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.compute_peak(ptr0, len0);
    return ret;
}

/**
 * Audio analysis helpers
 * @param {Float32Array | number[]} buffer
 * @returns {number}
 */
export function compute_rms(buffer) {
    const ptr0 = passArrayF32ToWasm0(buffer, wasm.__wbindgen_malloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.compute_rms(ptr0, len0);
    return ret;
}

/**
 * @param {Float32Array | number[]} buffer
 * @returns {number}
 */
export function compute_true_peak(buffer) {
    const ptr0 = passArrayF32ToWasm0(buffer, wasm.__wbindgen_malloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.compute_true_peak(ptr0, len0);
    return ret;
}

/**
 * Pink noise generator
 * @param {Float32Array} buffer
 */
export function generate_pink_noise(buffer) {
    var ptr0 = passArrayF32ToWasm0(buffer, wasm.__wbindgen_malloc);
    var len0 = WASM_VECTOR_LEN;
    wasm.generate_pink_noise(ptr0, len0, addHeapObject(buffer));
}

/**
 * Initialize panic hook (call once at startup)
 */
export function init_panic_hook() {
    wasm.init_panic_hook();
}

/**
 * Process a single channel through a biquad filter
 * state must be a slice of length 4: [x1, x2, y1, y2]
 * @param {Float32Array} input
 * @param {BiquadCoeffs} coeffs
 * @param {Float32Array} state
 */
export function process_biquad(input, coeffs, state) {
    _assertClass(coeffs, BiquadCoeffs);
    let ptr0, len0, ptr1, len1;
    try {
        ptr0 = passArrayF32ToWasm0(input, wasm.__wbindgen_malloc);
        len0 = WASM_VECTOR_LEN;
        ptr1 = passArrayF32ToWasm0(state, wasm.__wbindgen_malloc);
        len1 = WASM_VECTOR_LEN;
    } catch (e) {
        if (ptr1) { wasm.__wbindgen_free(ptr1, len1 * 4, 4); }
        if (ptr0) { wasm.__wbindgen_free(ptr0, len0 * 4, 4); }
        throw e;
    }
    wasm.process_biquad(ptr0, len0, addHeapObject(input), coeffs.__wbg_ptr, ptr1, len1, addHeapObject(state));
}

/**
 * Process buffer through waveshaper
 * @param {Float32Array} input
 * @param {number} drive
 * @param {number} mix
 * @param {number} dtype
 */
export function process_distortion(input, drive, mix, dtype) {
    const val2 = +drive;
    const val3 = +mix;
    const val4 = +dtype;
    var ptr0 = passArrayF32ToWasm0(input, wasm.__wbindgen_malloc);
    var len0 = WASM_VECTOR_LEN;
    wasm.process_distortion(ptr0, len0, addHeapObject(input), val2, val3, val4);
}

/**
 * Distortion / Waveshaper
 * @param {number} input
 * @param {number} drive
 * @param {number} dtype
 * @returns {number}
 */
export function waveshape(input, drive, dtype) {
    const ret = wasm.waveshape(input, drive, dtype);
    return ret;
}
function __wbg_get_imports() {
    const import0 = {
        __proto__: null,
        __wbg___wbindgen_copy_to_typed_array_680b191e71920dc1: function(arg0, arg1, arg2) {
            new Uint8Array(getObject(arg2).buffer, getObject(arg2).byteOffset, getObject(arg2).byteLength).set(getArrayU8FromWasm0(arg0, arg1));
        },
        __wbg___wbindgen_throw_4c88d8bf264fd984: function(arg0, arg1) {
            throw new Error(getStringFromWasm0(arg0, arg1));
        },
        __wbindgen_object_drop_ref: function(arg0) {
            takeObject(arg0);
        },
    };
    return {
        __proto__: null,
        "./ear_training_dsp_bg.js": import0,
    };
}

const BiquadCoeffsFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_biquadcoeffs_free(ptr, 1));
const BiquadFilterFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_biquadfilter_free(ptr, 1));
const CompressorFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_compressor_free(ptr, 1));
const ConvolverWrapperFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_convolverwrapper_free(ptr, 1));
const DelayFinalization = (typeof FinalizationRegistry === 'undefined')
    ? { register: () => {}, unregister: () => {} }
    : new FinalizationRegistry(ptr => wasm.__wbg_delay_free(ptr, 1));

function addHeapObject(obj) {
    if (heap_next === heap.length) heap.push(heap.length + 1);
    const idx = heap_next;
    heap_next = heap[idx];

    heap[idx] = obj;
    return idx;
}

function _assertClass(instance, klass) {
    if (!(instance instanceof klass)) {
        throw new Error(`expected instance of ${klass.name}`);
    }
}

function dropObject(idx) {
    if (idx < 1028) return;
    heap[idx] = heap_next;
    heap_next = idx;
}

function getArrayU8FromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return getUint8ArrayMemory0().subarray(ptr / 1, ptr / 1 + len);
}

let cachedFloat32ArrayMemory0 = null;
function getFloat32ArrayMemory0() {
    if (cachedFloat32ArrayMemory0 === null || cachedFloat32ArrayMemory0.byteLength === 0) {
        cachedFloat32ArrayMemory0 = new Float32Array(wasm.memory.buffer);
    }
    return cachedFloat32ArrayMemory0;
}

function getStringFromWasm0(ptr, len) {
    ptr = ptr >>> 0;
    return decodeText(getUint8ArrayMemory0().subarray(ptr, ptr + len));
}

let cachedUint8ArrayMemory0 = null;
function getUint8ArrayMemory0() {
    if (cachedUint8ArrayMemory0 === null || cachedUint8ArrayMemory0.byteLength === 0) {
        cachedUint8ArrayMemory0 = new Uint8Array(wasm.memory.buffer);
    }
    return cachedUint8ArrayMemory0;
}

function getObject(idx) { return heap[idx]; }

let heap = new Array(1024).fill(undefined);
heap.push(undefined, null, true, false);

let heap_next = heap.length;

function passArrayF32ToWasm0(arg, malloc) {
    const ptr = malloc(arg.length * 4, 4) >>> 0;
    getFloat32ArrayMemory0().set(arg, ptr / 4);
    WASM_VECTOR_LEN = arg.length;
    return ptr;
}

function takeObject(idx) {
    const ret = getObject(idx);
    dropObject(idx);
    return ret;
}

let cachedTextDecoder = new TextDecoder('utf-8', { ignoreBOM: true });
cachedTextDecoder.decode();
const MAX_SAFARI_DECODE_BYTES = 2146435072;
let numBytesDecoded = 0;
function decodeText(bytes) {
    numBytesDecoded += bytes.length;
    if (numBytesDecoded >= MAX_SAFARI_DECODE_BYTES) {
        cachedTextDecoder = new TextDecoder('utf-8', { ignoreBOM: true });
        cachedTextDecoder.decode();
        numBytesDecoded = bytes.length;
    }
    return cachedTextDecoder.decode(bytes);
}

let WASM_VECTOR_LEN = 0;

let wasmModule, wasmInstance, wasm;
function __wbg_finalize_init(instance, module) {
    wasmInstance = instance;
    wasm = instance.exports;
    wasmModule = module;
    cachedFloat32ArrayMemory0 = null;
    cachedUint8ArrayMemory0 = null;
    return wasm;
}

async function __wbg_load(module, imports) {
    if (typeof Response === 'function' && module instanceof Response) {
        if (!module.ok) {
            throw new Error(`failed to fetch Wasm: ${module.status} ${module.statusText} fetching '${module.url}'`);
        }

        if (typeof WebAssembly.instantiateStreaming === 'function') {
            try {
                return await WebAssembly.instantiateStreaming(module, imports);
            } catch (e) {
                const validResponse = expectedResponseType(module.type);

                if (validResponse && module.headers.get('Content-Type') !== 'application/wasm') {
                    console.warn("`WebAssembly.instantiateStreaming` failed because your server does not serve Wasm with `application/wasm` MIME type. Falling back to `WebAssembly.instantiate` which is slower. Original error:\n", e);

                } else { throw e; }
            }
        }

        const bytes = await module.arrayBuffer();
        return await WebAssembly.instantiate(bytes, imports);
    } else {
        const instance = await WebAssembly.instantiate(module, imports);

        if (instance instanceof WebAssembly.Instance) {
            return { instance, module };
        } else {
            return instance;
        }
    }

    function expectedResponseType(type) {
        switch (type) {
            case 'basic': case 'cors': case 'default': return true;
        }
        return false;
    }
}

function initSync(module) {
    if (wasm !== undefined) return wasm;


    if (module !== undefined) {
        if (Object.getPrototypeOf(module) === Object.prototype) {
            ({module} = module)
        } else {
            console.warn('using deprecated parameters for `initSync()`; pass a single object instead')
        }
    }

    const imports = __wbg_get_imports();
    if (!(module instanceof WebAssembly.Module)) {
        module = new WebAssembly.Module(module);
    }
    const instance = new WebAssembly.Instance(module, imports);
    return __wbg_finalize_init(instance, module);
}

let __wbg_init_promise;
async function __wbg_init(module_or_path) {
    if (wasm !== undefined) return wasm;
    if (__wbg_init_promise === undefined) {
        __wbg_init_promise = __wbg_init_once(module_or_path);
        __wbg_init_promise.catch(() => { __wbg_init_promise = undefined; });
    }
    return __wbg_init_promise;
}

async function __wbg_init_once(module_or_path) {

    if (module_or_path !== undefined) {
        if (Object.getPrototypeOf(module_or_path) === Object.prototype) {
            ({module_or_path} = module_or_path)
        } else {
            console.warn('using deprecated parameters for the initialization function; pass a single object instead')
        }
    }

    if (module_or_path === undefined) {
        module_or_path = new URL('ear_training_dsp_bg.wasm', import.meta.url);
    }
    const imports = __wbg_get_imports();

    if (typeof module_or_path === 'string' || (typeof Request === 'function' && module_or_path instanceof Request) || (typeof URL === 'function' && module_or_path instanceof URL)) {
        module_or_path = fetch(module_or_path);
    }

    const { instance, module } = await __wbg_load(await module_or_path, imports);

    return __wbg_finalize_init(instance, module);
}

export { initSync, __wbg_init as default };
