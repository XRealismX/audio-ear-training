/**
 * AudioContext Manager — Singleton for the application.
 * Handles AudioWorklet loading, device selection, and lifecycle.
 */

import type { WorkletCommand, WorkletEvent, AnalysisFrame } from '../types';

type WorkletMessageHandler = (event: WorkletEvent) => void;
type SinkCapableNode = {
  setSinkId?: (deviceId: string) => Promise<void>;
};

export class AudioContextManager {
  private static instance: AudioContextManager | null = null;
  private audioContext: AudioContext | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private workletReady = false;
  private messageHandlers: Set<WorkletMessageHandler> = new Set();
  private pendingCommands: WorkletCommand[] = [];
  private analyserNode: AnalyserNode | null = null;
  private outputGain: GainNode | null = null;
  private safetyLimiter: WaveShaperNode | null = null;
  private nativeFilters: BiquadFilterNode[] = [];
  private workletLoadFailed = false;
  private selectedDeviceId: string | null = null;
  private sampleRate = 48000;
  private initPromise: Promise<AudioContext> | null = null;

  private constructor() {}

  static getInstance(): AudioContextManager {
    if (!AudioContextManager.instance) {
      AudioContextManager.instance = new AudioContextManager();
    }
    return AudioContextManager.instance;
  }

  async initialize(
    options: {
      sampleRate?: number;
      latencyHint?: AudioContextLatencyCategory;
      deviceId?: string;
    } = {}
  ): Promise<AudioContext> {
    if (this.audioContext?.state === 'running') {
      return this.audioContext;
    }
    // Share one in-flight init across concurrent callers (React StrictMode
    // double-invokes effects, so initialize() can be called twice at once)
    if (this.initPromise) return this.initPromise;
    this.initPromise = this.doInitialize(options).finally(() => {
      this.initPromise = null;
    });
    return this.initPromise;
  }

  private async doInitialize(
    options: {
      sampleRate?: number;
      latencyHint?: AudioContextLatencyCategory;
      deviceId?: string;
    } = {}
  ): Promise<AudioContext> {
    this.sampleRate = options.sampleRate ?? 48000;

    this.workletLoadFailed = false;
    this.selectedDeviceId = null;
    this.audioContext = new AudioContext({
      sampleRate: this.sampleRate,
      latencyHint: options.latencyHint ?? 'interactive',
    });

    // Set up output gain for master volume control
    this.outputGain = this.audioContext.createGain();

    // Add a hard safety limiter (-3 dB ceiling) to prevent hearing damage
    this.safetyLimiter = this.audioContext.createWaveShaper();
    this.safetyLimiter.curve = this.createLimiterCurve(-3); // -3 dB ceiling
    this.safetyLimiter.oversample = '4x';

    this.outputGain.connect(this.safetyLimiter);
    this.safetyLimiter.connect(this.audioContext.destination);

    // A native Web Audio calibration chain keeps rendered exercises usable when
    // AudioWorklet or WASM is unavailable. Exercise DSP is rendered into buffers
    // on the main thread, so only playback calibration is needed here.
    this.nativeFilters = Array.from({ length: 8 }, () => {
      const filter = this.audioContext!.createBiquadFilter();
      filter.type = 'peaking';
      filter.frequency.value = 1000;
      filter.Q.value = 1;
      filter.gain.value = 0;
      return filter;
    });
    for (let index = 0; index < this.nativeFilters.length; index++) {
      const nextNode = this.nativeFilters[index + 1] ?? this.outputGain;
      this.nativeFilters[index].connect(nextNode);
    }

    // Create analyser for visualization (separate from worklet analysis)
    this.analyserNode = this.audioContext.createAnalyser();
    this.analyserNode.fftSize = 2048;
    this.analyserNode.smoothingTimeConstant = 0.3;
    this.outputGain.connect(this.analyserNode);

    // Load AudioWorklet and expose a browser-native measurement for production
    // performance checks without coupling the UI to internal load stages.
    performance.mark('audio-worklet-load-start');
    try {
      await this.loadWorklet();
    } finally {
      performance.mark('audio-worklet-load-end');
      performance.measure(
        'audio-worklet-load',
        'audio-worklet-load-start',
        'audio-worklet-load-end'
      );
      if (this.workletReady) {
        performance.measure(
          'audio-worklet-wasm-ready',
          'audio-worklet-load-start',
          'audio-worklet-load-end'
        );
      }
    }

    // Handle device selection if provided
    if (options.deviceId) {
      await this.setOutputDevice(options.deviceId);
    }

    // Do not await resume() here. A pre-gesture AudioContext can remain
    // suspended indefinitely under autoplay policy; playback entry points
    // resume it from an intentional user action instead.
    return this.audioContext;
  }

  private async loadWorklet(): Promise<void> {
    if (!this.audioContext) throw new Error('AudioContext not initialized');

    try {
      // The worklet is built to dist/worklets/dsp-processor.js
      await this.audioContext.audioWorklet.addModule('/worklets/dsp-processor.js');

      this.workletNode = new AudioWorkletNode(this.audioContext, 'dsp-processor', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [2],
        processorOptions: {
          sampleRate: this.sampleRate,
          blockSize: 128,
        },
      });

      this.workletNode.port.onmessage = (event: MessageEvent<WorkletEvent>) => {
        this.handleWorkletMessage(event.data);
      };

      this.workletNode.connect(this.outputGain!);

      // Send init command directly on the port (sendCommand queues until
      // workletReady, which would deadlock: 'ready' only arrives after init).
      // AudioWorkletGlobalScope has no fetch/URL, so the main thread fetches
      // the .wasm and passes the bytes along.
      const wasmResp = await fetch('/wasm/ear_training_dsp_bg.wasm');
      if (wasmResp.ok === false) {
        throw new Error(`WASM download failed with HTTP ${wasmResp.status}`);
      }
      const wasmBytes = await wasmResp.arrayBuffer();
      this.workletNode.port.postMessage({
        type: 'init',
        sampleRate: this.sampleRate,
        blockSize: 128,
        wasmBytes,
      });

      // Wait for ready
      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('Worklet init timeout')), 5000);
        const handler = (event: WorkletEvent) => {
          if (event.type === 'ready') {
            clearTimeout(timeout);
            this.workletReady = true;
            this.flushPendingCommands();
            this.messageHandlers.delete(handler);
            resolve();
          }
        };
        this.messageHandlers.add(handler);
      });
    } catch (error) {
      console.warn('AudioWorklet/WASM unavailable; using main-thread audio:', error);
      this.workletLoadFailed = true;
      this.workletReady = false;
      this.workletNode?.disconnect();
      this.workletNode = null;
      this.pendingCommands = [];
    }
  }

  private handleWorkletMessage(event: WorkletEvent): void {
    for (const handler of this.messageHandlers) {
      handler(event);
    }
  }

  private flushPendingCommands(): void {
    for (const cmd of this.pendingCommands) {
      this.workletNode?.port.postMessage(cmd);
    }
    this.pendingCommands = [];
  }

  sendCommand(command: WorkletCommand): void {
    if (this.workletReady) {
      this.workletNode?.port.postMessage(command);
    } else if (this.workletNode && !this.workletLoadFailed) {
      this.pendingCommands.push(command);
    }
  }

  onMessage(handler: WorkletMessageHandler): () => void {
    this.messageHandlers.add(handler);
    return () => this.messageHandlers.delete(handler);
  }

  async getAnalysis(): Promise<AnalysisFrame> {
    return new Promise((resolve, reject) => {
      const handler = (event: WorkletEvent) => {
        if (event.type === 'analysis') {
          this.messageHandlers.delete(handler);
          resolve(event.data);
        } else if (event.type === 'error') {
          this.messageHandlers.delete(handler);
          reject(new Error(event.message));
        }
      };
      this.messageHandlers.add(handler);
      this.sendCommand({ type: 'get-analysis' });

      // Timeout fallback
      setTimeout(() => {
        this.messageHandlers.delete(handler);
        reject(new Error('Analysis request timeout'));
      }, 1000);
    });
  }

  async setOutputDevice(deviceId: string): Promise<void> {
    if (!this.audioContext) throw new Error('AudioContext not initialized');

    try {
      const context = this.audioContext as AudioContext & SinkCapableNode;
      const destination = this.audioContext.destination as AudioDestinationNode & SinkCapableNode;
      // Modern AudioContext.setSinkId (Chrome 110+, Edge 110+)
      if (typeof context.setSinkId === 'function') {
        await context.setSinkId(deviceId);
        this.selectedDeviceId = deviceId;
      }
      // Legacy: some browsers support it on destination (deprecated)
      else if (typeof destination.setSinkId === 'function') {
        await destination.setSinkId(deviceId);
        this.selectedDeviceId = deviceId;
      } else {
        // Firefox/Safari: not directly supported
        // Would need MediaStreamAudioDestinationNode + getUserMedia
        console.warn('setSinkId not supported on this browser');
      }
    } catch (error) {
      console.error('Failed to set output device:', error);
      throw error;
    }
  }

  getAnalyserNode(): AnalyserNode | null {
    return this.analyserNode;
  }

  getOutputGain(): GainNode | null {
    return this.outputGain;
  }

  getWorkletNode(): AudioWorkletNode | null {
    return this.workletNode;
  }

  /** Output used by rendered audio in both full and compatibility modes. */
  getPlaybackNode(): AudioNode | null {
    if (this.workletReady) return this.workletNode;
    return this.nativeFilters[0] ?? this.outputGain;
  }

  getAudioContext(): AudioContext | null {
    return this.audioContext;
  }

  getSampleRate(): number {
    return this.audioContext?.sampleRate ?? this.sampleRate;
  }

  isWorkletReady(): boolean {
    return this.workletReady;
  }

  /** Create a soft-knee limiter curve for a given ceiling in dB. */
  private createLimiterCurve(ceilingDb: number): Float32Array<ArrayBuffer> {
    const kneeDb = ceilingDb - 6; // Soft knee starts 6 dB below ceiling
    const linearCeiling = Math.pow(10, ceilingDb / 20);
    const linearKnee = Math.pow(10, kneeDb / 20);
    const samples = 1024;
    const buffer = new ArrayBuffer(samples * 4);
    const curve: Float32Array<ArrayBuffer> = new Float32Array(buffer);
    for (let i = 0; i < samples; i++) {
      const x = (i / (samples - 1)) * 2 - 1; // -1 to 1
      const absX = Math.abs(x);
      let y: number;
      if (absX <= linearKnee) {
        // Linear region below knee
        y = x;
      } else {
        // Soft limiting above knee
        const ratio = (absX - linearKnee) / (1 - linearKnee);
        const limited = linearKnee + (linearCeiling - linearKnee) * (1 - Math.pow(1 - ratio, 2));
        y = x >= 0 ? limited : -limited;
      }
      curve[i] = y;
    }
    return curve;
  }

  getSelectedDeviceId(): string | null {
    return this.selectedDeviceId;
  }

  setMasterVolume(volume: number): void {
    if (this.outputGain) {
      // Hard safety limit: never exceed 0.5 (-6 dB) to protect hearing
      const safeVolume = Math.min(Math.max(0, volume), 0.5);
      this.outputGain.gain.value = safeVolume;
    }
  }

  getMasterVolume(): number {
    return this.outputGain?.gain.value ?? 1;
  }

  async suspend(): Promise<void> {
    if (this.audioContext?.state === 'running') {
      await this.audioContext.suspend();
    }
  }

  async resume(): Promise<void> {
    if (this.audioContext?.state === 'suspended') {
      await this.audioContext.resume();
    }
  }

  async close(): Promise<void> {
    // Don't tear down while an init is in flight (StrictMode cleanup races init)
    if (this.initPromise) return;
    const context = this.audioContext;
    if (context) {
      await context.close();
      // A remount may have created a replacement while the old context was
      // closing. Never clear that replacement's graph.
      if (this.audioContext === context) {
        this.audioContext = null;
        this.workletNode = null;
        this.workletReady = false;
        this.workletLoadFailed = false;
        this.nativeFilters = [];
        this.pendingCommands = [];
        this.selectedDeviceId = null;
        this.analyserNode = null;
        this.outputGain = null;
      }
    }
  }

  // Convenience methods for common DSP operations
  setBiquad(
    index: number,
    params: Extract<WorkletCommand, { type: 'set-biquad' }>['params']
  ): void {
    const filter = this.nativeFilters[index];
    if (filter) {
      filter.type = params.type;
      filter.frequency.value = params.frequency;
      filter.Q.value = params.Q;
      filter.gain.value = params.gain;
    }
    this.sendCommand({ type: 'set-biquad', index, params });
  }

  setCompressor(
    params: WorkletCommand extends { type: 'set-compressor' } ? WorkletCommand['params'] : never
  ): void {
    this.sendCommand({ type: 'set-compressor', params });
  }

  setDelay(
    params: WorkletCommand extends { type: 'set-delay' } ? WorkletCommand['params'] : never
  ): void {
    this.sendCommand({ type: 'set-delay', params });
  }

  setConvolver(
    params: WorkletCommand extends { type: 'set-convolver' } ? WorkletCommand['params'] : never
  ): void {
    this.sendCommand({ type: 'set-convolver', params });
  }

  setDistortion(
    params: WorkletCommand extends { type: 'set-distortion' } ? WorkletCommand['params'] : never
  ): void {
    this.sendCommand({ type: 'set-distortion', params });
  }

  setOscillator(
    index: number,
    params: WorkletCommand extends { type: 'set-oscillator' } ? WorkletCommand['params'] : never
  ): void {
    this.sendCommand({ type: 'set-oscillator', index, params });
  }

  triggerOscillator(index: number, on: boolean): void {
    this.sendCommand({ type: 'trigger-oscillator', index, on });
  }

  loadIR(index: number, ir: Float32Array): void {
    this.sendCommand({ type: 'load-ir', index, ir });
  }

  bypassNode(index: number, bypass: boolean): void {
    this.sendCommand({ type: 'bypass', index, bypass });
  }

  reset(): void {
    this.sendCommand({ type: 'reset' });
  }
}

/** Resume from a playback gesture before starting a one-shot rendered source. */
export async function startAudioBufferSource(
  context: AudioContext,
  source: AudioBufferSourceNode
): Promise<void> {
  if (context.state === 'suspended') await context.resume();
  source.start();
}

export const audioContextManager = AudioContextManager.getInstance();
