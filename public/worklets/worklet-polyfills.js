"use strict";
/**
 * Polyfills for globals missing from AudioWorkletGlobalScope.
 * Must be imported BEFORE the wasm-bindgen glue (module evaluation order
 * follows import order), because the glue touches TextDecoder at top level.
 */
/* eslint-disable no-global-assign */
if (typeof globalThis.TextDecoder === 'undefined') {
    // Minimal UTF-8 TextDecoder shim (the WASM glue only uses it for error
    // strings, which are ASCII/UTF-8)
    class TextDecoderShim {
        decode(bytes) {
            if (!bytes)
                return '';
            let out = '';
            for (let i = 0; i < bytes.length; i++) {
                out += String.fromCharCode(bytes[i]);
            }
            try {
                return decodeURIComponent(escape(out));
            }
            catch {
                return out;
            }
        }
    }
    globalThis.TextDecoder = TextDecoderShim;
}
//# sourceMappingURL=worklet-polyfills.js.map