/**
 * AudioWorklet Processor Entry Point
 * Loads WASM DSP module and handles message passing
 * This file runs in AudioWorkletGlobalScope
 */

/// <reference lib="webworker" />

import type {
  WorkletCommand,
  WorkletEvent,
  BiquadParams,
  AnalysisFrame,
  CompressorParams,
  DelayParams,
} from '../types';
import type {
  BiquadCoeffs,
  BiquadFilter,
  Compressor,
  ConvolverWrapper,
  Delay,
} from '/wasm/ear_training_dsp.js';
import type { AudioWorkletNodeOptions } from './globals';

// Polyfills first: AudioWorkletGlobalScope lacks TextDecoder, which the
// wasm-bindgen glue touches at module top level
import './worklet-polyfills.js';

// Static import of the wasm-bindgen glue (dynamic import() is disallowed in
// AudioWorkletGlobalScope, so the glue must be a static module dependency).
// TypeScript maps this absolute browser path to the declarations in public/wasm.
import wasmInit, * as wasmExports from '/wasm/ear_training_dsp.js';

let wasmModule: typeof wasmExports | null = null;

interface WasmProcessors {
  compressor: Compressor;
  delay: Delay;
  convolver: ConvolverWrapper;
}
let sampleRate = 48000;
let blockSize = 128;

const DYNAMICS_MODE_INDEX = {
  compressor: 0,
  limiter: 1,
  expander: 2,
  gate: 3,
} as const;

// Declare AudioWorklet globals (not present in lib.webworker.d.ts).
// The processor MUST extend the runtime AudioWorkletProcessor base class,
// otherwise `this.port` is undefined when the worklet instantiates.
declare const currentTime: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
  process(
    inputs: Float32Array[][],
    outputs: Float32Array[][],
    parameters: Record<string, Float32Array[]>
  ): boolean;
}
interface AudioParamDescriptor {
  name: string;
  defaultValue?: number;
  minValue?: number;
  maxValue?: number;
  automationRate?: 'a-rate' | 'k-rate';
}
declare function registerProcessor(
  name: string,
  processorCtor: new (options: AudioWorkletNodeOptions) => AudioWorkletProcessor
): void;

class DspWorkletProcessor extends AudioWorkletProcessor {
  static parameterDescriptors: AudioParamDescriptor[] = [
    { name: 'comp_threshold', defaultValue: -20, minValue: -60, maxValue: 0 },
    { name: 'comp_ratio', defaultValue: 4, minValue: 1, maxValue: 20 },
    { name: 'comp_attack', defaultValue: 10, minValue: 0.1, maxValue: 1000 },
    { name: 'comp_release', defaultValue: 100, minValue: 1, maxValue: 5000 },
    { name: 'comp_knee', defaultValue: 6, minValue: 0, maxValue: 40 },
    { name: 'delay_time', defaultValue: 500, minValue: 0, maxValue: 2000 },
    { name: 'delay_feedback', defaultValue: 0.3, minValue: 0, maxValue: 0.95 },
    { name: 'delay_wet', defaultValue: 0.3, minValue: 0, maxValue: 1 },
    { name: 'delay_dry', defaultValue: 1.0, minValue: 0, maxValue: 1 },
    { name: 'delay_mod_rate', defaultValue: 0, minValue: 0, maxValue: 10 },
    { name: 'delay_mod_depth', defaultValue: 0, minValue: 0, maxValue: 10 },
    { name: 'conv_wet', defaultValue: 0.3, minValue: 0, maxValue: 1 },
    { name: 'conv_dry', defaultValue: 1.0, minValue: 0, maxValue: 1 },
    { name: 'dist_drive', defaultValue: 1, minValue: 0, maxValue: 100 },
    { name: 'dist_mix', defaultValue: 0.5, minValue: 0, maxValue: 1 },
    { name: 'dist_type', defaultValue: 0, minValue: 0, maxValue: 6 },
  ];

  // DSP instances
  private biquadFilters: Map<number, BiquadFilter> = new Map();
  private processors: WasmProcessors | null = null;
  private hasIR = false; // convolver panics if process() runs before an IR is loaded
  private compressorParams: CompressorParams | null = null;
  private delayParams: DelayParams | null = null;
  private distortionDrive = 1.0;
  private distortionMix = 0.5;
  private distortionType = 0;

  // Analysis buffer
  private analysisBuffer = new Float32Array(2048);
  private analysisPos = 0;

  constructor(options: AudioWorkletNodeOptions) {
    super();
    const opts = options.processorOptions as { sampleRate?: number; blockSize?: number };
    sampleRate = opts.sampleRate ?? 48000;
    blockSize = opts.blockSize ?? 128;

    this.port.onmessage = this.handleMessage.bind(this);
    // WASM init is deferred until the 'init' command arrives, because
    // AudioWorkletGlobalScope has no fetch/URL — the main thread fetches the
    // .wasm and passes the bytes with the init command.
  }

  private async initializeWasm(wasmBytes?: ArrayBuffer): Promise<void> {
    const module = await this.loadWasmModule(wasmBytes);
    module.init_panic_hook();
    wasmModule = module;

    // Initialize DSP instances
    this.processors = {
      compressor: new module.Compressor(sampleRate),
      delay: new module.Delay(sampleRate),
      convolver: new module.ConvolverWrapper(48000 * 5), // 5 seconds max
    };

    this.port.postMessage({ type: 'ready' } as WorkletEvent);
  }

  private async loadWasmModule(wasmBytes?: ArrayBuffer): Promise<typeof wasmExports> {
    if (wasmBytes) {
      // Bytes fetched by the main thread and posted with the init command
      // (AudioWorkletGlobalScope has no fetch/URL globals)
      wasmExports.initSync({ module: wasmBytes });
    } else {
      // Fallback for non-worklet contexts (tests, main thread): pass the path
      // as a string to avoid the glue's `new URL(..., import.meta.url)`
      await wasmInit('/wasm/ear_training_dsp_bg.wasm');
    }
    return wasmExports;
  }

  private handleMessage(event: MessageEvent<WorkletCommand>): void {
    const cmd = event.data;
    if (cmd.type === 'init') {
      if (cmd.sampleRate) sampleRate = cmd.sampleRate;
      if (cmd.blockSize) blockSize = cmd.blockSize;
      if (!wasmModule) {
        this.initializeWasm(cmd.wasmBytes).catch((err) => {
          console.error('Failed to initialize WASM DSP:', err);
          this.port.postMessage({ type: 'error', message: String(err) } as WorkletEvent);
        });
      }
      return;
    }
    const processors = this.processors;
    if (!wasmModule || !processors) return;

    try {
      switch (cmd.type) {
        case 'set-biquad': {
          // Create or get biquad filter
          let filter = this.biquadFilters.get(cmd.index);
          if (!filter) {
            filter = new wasmModule.BiquadFilter();
            this.biquadFilters.set(cmd.index, filter);
          }
          const coeffs = this.createBiquadCoeffs(cmd.params);
          filter.set_coeffs(coeffs);
          break;
        }

        case 'set-biquad_params': {
          let filter = this.biquadFilters.get(cmd.index);
          if (!filter) {
            filter = new wasmModule.BiquadFilter();
            this.biquadFilters.set(cmd.index, filter);
          }
          filter.set_coeffs(
            this.createBiquadCoeffsFromParams(cmd.filterType, cmd.frequency, cmd.q, cmd.gain)
          );
          break;
        }

        case 'set-compressor':
          this.compressorParams = { ...cmd.params };
          break;

        case 'set-delay':
          this.delayParams = { ...cmd.params };
          break;

        case 'set-convolver':
          processors.convolver.load_ir(Array.from(cmd.params.impulseResponse));
          this.hasIR = true;
          break;

        case 'set-distortion':
          this.distortionDrive = cmd.params.drive;
          this.distortionMix = cmd.params.mix;
          this.distortionType = this.distortionTypeToIndex(cmd.params.type);
          break;

        case 'set-oscillator':
          // Not implemented in new WASM module yet
          break;

        case 'trigger-oscillator':
          // Not implemented in new WASM module yet
          break;

        case 'bypass': {
          const filter = this.biquadFilters.get(cmd.index);
          if (filter) {
            // Bypass by setting identity filter
            const identityCoeffs = new wasmModule.BiquadCoeffs();
            filter.set_coeffs(identityCoeffs);
          }
          break;
        }

        case 'get-analysis': {
          const frame = this.computeAnalysisFrame();
          this.port.postMessage({ type: 'analysis', data: frame } as WorkletEvent);
          break;
        }

        case 'reset':
          for (const filter of this.biquadFilters.values()) {
            filter.reset();
          }
          processors.compressor.reset();
          processors.delay.reset();
          processors.convolver.reset();
          this.compressorParams = null;
          this.delayParams = null;
          break;

        default:
          console.warn('Unknown command:', cmd);
      }
    } catch (err) {
      console.error('Worklet command error:', err);
      this.port.postMessage({ type: 'error', message: String(err) } as WorkletEvent);
    }
  }

  private createBiquadCoeffs(params: BiquadParams): BiquadCoeffs {
    if (!wasmModule) throw new Error('WASM not loaded');
    const BiquadCoeffs = wasmModule.BiquadCoeffs;

    switch (params.type) {
      case 'lowpass':
        return BiquadCoeffs.lowpass(sampleRate, params.frequency, params.Q);
      case 'highpass':
        return BiquadCoeffs.highpass(sampleRate, params.frequency, params.Q);
      case 'peaking':
        return BiquadCoeffs.peaking(sampleRate, params.frequency, params.Q, params.gain);
      case 'lowshelf':
        return BiquadCoeffs.lowshelf(sampleRate, params.frequency, params.gain);
      case 'highshelf':
        return BiquadCoeffs.highshelf(sampleRate, params.frequency, params.gain);
      default:
        return BiquadCoeffs.peaking(sampleRate, params.frequency, params.Q, params.gain);
    }
  }

  private createBiquadCoeffsFromParams(
    filterType: number,
    frequency: number,
    q: number,
    gain: number
  ): BiquadCoeffs {
    if (!wasmModule) throw new Error('WASM not loaded');
    const BiquadCoeffs = wasmModule.BiquadCoeffs;

    switch (filterType) {
      case 0:
        return BiquadCoeffs.lowpass(sampleRate, frequency, q);
      case 1:
        return BiquadCoeffs.highpass(sampleRate, frequency, q);
      case 2:
        return BiquadCoeffs.peaking(sampleRate, frequency, q, gain);
      case 3:
        return BiquadCoeffs.lowshelf(sampleRate, frequency, gain);
      case 4:
        return BiquadCoeffs.highshelf(sampleRate, frequency, gain);
      default:
        return BiquadCoeffs.peaking(sampleRate, frequency, q, gain);
    }
  }

  private dynamicsModeToIndex(type: CompressorParams['mode']): number {
    return DYNAMICS_MODE_INDEX[type ?? 'compressor'];
  }

  private distortionTypeToIndex(type: string): number {
    const map: Record<string, number> = {
      'soft-clip': 0,
      'hard-clip': 1,
      tube: 2,
      tape: 3,
      fuzz: 4,
      bitcrush: 5,
      foldback: 6,
    };
    return map[type] ?? 0;
  }

  private computeAnalysisFrame(): AnalysisFrame {
    const data = new Float32Array(this.analysisBuffer.length);
    data.set(this.analysisBuffer);

    // Compute RMS
    let sumSq = 0;
    for (let i = 0; i < data.length; i++) sumSq += data[i] * data[i];
    const rms = Math.sqrt(sumSq / data.length);

    // Compute peak
    let peak = 0;
    for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]));

    // Simplified FFT (in production, use real FFT)
    const fft = new Float32Array(1024);

    return {
      timestamp: currentTime,
      fft,
      waveform: data.slice(0, 512),
      rms,
      peak,
      loudnessLUFS: 20 * Math.log10(rms + 1e-10) - 0.691,
      truePeak: 20 * Math.log10(peak + 1e-10),
      correlation: 0,
      spectralCentroid: 0,
      spectralFlatness: 0,
    };
  }

  // AudioWorkletProcessor method
  process(
    inputs: Float32Array[][],
    outputs: Float32Array[][],
    _parameters: Record<string, Float32Array[]>
  ): boolean {
    const processors = this.processors;
    if (!wasmModule || !processors) return true;

    const inputL = inputs[0]?.[0] ?? new Float32Array(blockSize);
    const inputR = inputs[0]?.[1] ?? new Float32Array(blockSize);
    const outputL = outputs[0]?.[0] ?? new Float32Array(blockSize);
    const outputR = outputs[0]?.[1] ?? new Float32Array(blockSize);

    // Copy input to output initially
    outputL.set(inputL);
    outputR.set(inputR);

    // Apply biquad filters (headphone compensation + user EQ)
    for (const filter of this.biquadFilters.values()) {
      filter.process(outputL);
      filter.process(outputR);
    }

    // Optional effects are bypassed unless the graph explicitly configures them.
    // Exercise dynamics are normally rendered offline so reference audio stays dry.
    if (this.compressorParams) {
      const p = this.compressorParams;
      processors.compressor.process(
        outputL,
        outputR,
        p.threshold,
        p.ratio,
        p.attack * 1000,
        p.release * 1000,
        p.knee,
        this.dynamicsModeToIndex(p.mode)
      );
    }

    if (this.delayParams) {
      const p = this.delayParams;
      processors.delay.process(
        outputL,
        outputR,
        p.delayTime * 1000,
        p.feedback,
        p.wetLevel,
        p.dryLevel,
        p.modulationRate ?? 0,
        (p.modulationDepth ?? 0) * 1000
      );
    }

    // Convolver (reverb) — only once an IR is loaded
    if (this.hasIR) {
      processors.convolver.process(outputL, outputR, 0.3, 1.0);
    }

    // Distortion
    if (this.distortionDrive !== 1.0 || this.distortionMix !== 0.5) {
      wasmModule.process_distortion(
        outputL,
        this.distortionDrive,
        this.distortionMix,
        this.distortionType
      );
      wasmModule.process_distortion(
        outputR,
        this.distortionDrive,
        this.distortionMix,
        this.distortionType
      );
    }

    // Store for analysis (mono mix)
    for (let i = 0; i < blockSize; i++) {
      this.analysisBuffer[this.analysisPos] = (outputL[i] + outputR[i]) * 0.5;
      this.analysisPos = (this.analysisPos + 1) % this.analysisBuffer.length;
    }

    return true;
  }
}

registerProcessor('dsp-processor', DspWorkletProcessor);

// Export for testing
export { DspWorkletProcessor };
