/**
 * Node Graph — Effect chain builder and management
 */

import type {
  BiquadParams,
  CompressorParams,
  DelayParams,
  ConvolverParams,
  DistortionParams,
  OscillatorParams,
} from '../types';

export interface NodeGraphConfig {
  sampleRate: number;
  maxChannels: number;
}

export class NodeGraph {
  private workletNode: AudioWorkletNode | null = null;

  constructor(_audioContext: AudioContext) {
    // AudioContext stored for potential future use (e.g., creating additional nodes)
  }

  initialize(workletNode: AudioWorkletNode): void {
    this.workletNode = workletNode;
  }

  // Biquad filter management
  setBiquad(index: number, params: BiquadParams): void {
    if (this.workletNode) {
      this.workletNode.port.postMessage({ type: 'set-biquad', index, params });
    }
  }

  bypassBiquad(index: number, bypass: boolean): void {
    if (this.workletNode) {
      this.workletNode.port.postMessage({ type: 'bypass', index, bypass });
    }
  }

  // Compressor
  setCompressor(params: CompressorParams): void {
    if (this.workletNode) {
      this.workletNode.port.postMessage({ type: 'set-compressor', params });
    }
  }

  // Delay
  setDelay(params: DelayParams): void {
    if (this.workletNode) {
      this.workletNode.port.postMessage({ type: 'set-delay', params });
    }
  }

  // Convolver
  setConvolver(params: ConvolverParams): void {
    if (this.workletNode) {
      this.workletNode.port.postMessage({ type: 'set-convolver', params });
    }
  }

  loadImpulseResponse(index: number, ir: Float32Array): void {
    if (this.workletNode) {
      this.workletNode.port.postMessage({ type: 'load-ir', index, ir });
    }
  }

  // Distortion
  setDistortion(params: DistortionParams): void {
    if (this.workletNode) {
      this.workletNode.port.postMessage({ type: 'set-distortion', params });
    }
  }

  // Oscillator
  setOscillator(index: number, params: OscillatorParams): void {
    if (this.workletNode) {
      this.workletNode.port.postMessage({ type: 'set-oscillator', index, params });
    }
  }

  triggerOscillator(index: number, on: boolean): void {
    if (this.workletNode) {
      this.workletNode.port.postMessage({ type: 'trigger-oscillator', index, on });
    }
  }

  // Reset all
  reset(): void {
    if (this.workletNode) {
      this.workletNode.port.postMessage({ type: 'reset' });
    }
  }

  getWorkletNode(): AudioWorkletNode | null {
    return this.workletNode;
  }

  // Connect worklet to destination
  connectToDestination(outputNode: AudioNode): void {
    if (this.workletNode) {
      this.workletNode.connect(outputNode);
    }
  }

  disconnect(): void {
    if (this.workletNode) {
      this.workletNode.disconnect();
    }
  }
}

// Factory function for creating standard effect chains
export function createEffectChain(
  graph: NodeGraph,
  config: {
    eq?: BiquadParams[];
    compressor?: CompressorParams;
    delay?: DelayParams;
    reverb?: { ir: Float32Array; wet: number; dry: number };
    distortion?: DistortionParams;
  }
): void {
  // EQ (biquad filters 0-7)
  if (config.eq) {
    config.eq.forEach((params, index) => {
      graph.setBiquad(index, params);
    });
  }

  // Compressor
  if (config.compressor) {
    graph.setCompressor(config.compressor);
  }

  // Delay
  if (config.delay) {
    graph.setDelay(config.delay);
  }

  // Reverb
  if (config.reverb) {
    graph.loadImpulseResponse(0, config.reverb.ir);
    graph.setConvolver({
      impulseResponse: config.reverb.ir,
      wetLevel: config.reverb.wet,
      dryLevel: config.reverb.dry,
    });
  }

  // Distortion
  if (config.distortion) {
    graph.setDistortion(config.distortion);
  }
}
