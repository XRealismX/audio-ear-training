import { beforeAll, afterAll, vi } from 'vitest';
import '@testing-library/jest-dom';
import 'fake-indexeddb/auto';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Node can expose its own incomplete localStorage global in the jsdom runner.
// Replace it with the browser Storage contract used by application providers.
class MockStorage implements Storage {
  private data = new Map<string, string>();

  get length() {
    return this.data.size;
  }

  clear() {
    this.data.clear();
  }

  getItem(key: string) {
    return this.data.get(key) ?? null;
  }

  key(index: number) {
    return Array.from(this.data.keys())[index] ?? null;
  }

  removeItem(key: string) {
    this.data.delete(key);
  }

  setItem(key: string, value: string) {
    this.data.set(key, String(value));
  }
}

Object.defineProperty(globalThis, 'localStorage', {
  value: new MockStorage(),
  configurable: true,
  writable: true,
});

// Mock Web Audio API
class MockAudioContext {
  state = 'running';
  sampleRate: number;
  latencyHint: AudioContextLatencyCategory;
  destination = {
    connect: vi.fn(),
    disconnect: vi.fn(),
  };

  constructor(options: { sampleRate?: number; latencyHint?: AudioContextLatencyCategory } = {}) {
    this.sampleRate = options.sampleRate ?? 48000;
    this.latencyHint = options.latencyHint ?? 'interactive';
  }

  createGain = vi.fn(() => ({
    connect: vi.fn(),
    disconnect: vi.fn(),
    gain: { value: 1, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() },
  }));
  createAnalyser = vi.fn(() => ({
    connect: vi.fn(),
    disconnect: vi.fn(),
    fftSize: 2048,
    smoothingTimeConstant: 0.3,
    getByteFrequencyData: vi.fn(),
    getByteTimeDomainData: vi.fn(),
  }));
  createBiquadFilter = vi.fn(() => ({
    type: 'peaking',
    frequency: { value: 1000 },
    Q: { value: 1 },
    gain: { value: 0 },
    connect: vi.fn(),
    disconnect: vi.fn(),
  }));
  createDynamicsCompressor = vi.fn(() => ({
    threshold: { value: -24 },
    knee: { value: 30 },
    ratio: { value: 12 },
    attack: { value: 0.003 },
    release: { value: 0.25 },
    connect: vi.fn(),
    disconnect: vi.fn(),
  }));
  createConvolver = vi.fn(() => ({
    buffer: null,
    connect: vi.fn(),
    disconnect: vi.fn(),
  }));
  createWaveShaper = vi.fn(() => ({
    curve: new Float32Array(1024),
    oversample: 'none',
    connect: vi.fn(),
    disconnect: vi.fn(),
  }));
  createDelay = vi.fn(() => ({
    delayTime: { value: 0 },
    connect: vi.fn(),
    disconnect: vi.fn(),
  }));
  createOscillator = vi.fn(() => ({
    type: 'sine',
    frequency: { value: 440 },
    connect: vi.fn(),
    disconnect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
  }));
  createBuffer = vi.fn((channels: number, length: number, sampleRate: number) => {
    const channelData = Array.from({ length: channels }, () => new Float32Array(length));
    return {
      length,
      sampleRate,
      numberOfChannels: channels,
      getChannelData: vi.fn((channel: number) => channelData[channel]),
      copyToChannel: vi.fn(),
      copyFromChannel: vi.fn(),
    };
  });
  createBufferSource = vi.fn(() => ({
    buffer: null,
    connect: vi.fn(),
    disconnect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
    onended: null,
  }));
  decodeAudioData = vi.fn((_data: ArrayBuffer) =>
    Promise.resolve({
      length: 48000,
      sampleRate: 48000,
      numberOfChannels: 2,
      getChannelData: () => new Float32Array(48000),
    })
  );
  resume = vi.fn(() => {
    this.state = 'running';
    return Promise.resolve();
  });
  suspend = vi.fn(() => {
    this.state = 'suspended';
    return Promise.resolve();
  });
  close = vi.fn(() => {
    this.state = 'closed';
    return Promise.resolve();
  });
  setSinkId = vi.fn(() => Promise.resolve());
  audioWorklet = {
    addModule: vi.fn(() => Promise.resolve()),
  };
}

class MockAudioWorkletNode {
  port = {
    onmessage: null as ((event: MessageEvent) => void) | null,
    postMessage: vi.fn((message: { type: string }) => {
      if (message.type === 'init') {
        queueMicrotask(() => {
          this.port.onmessage?.({ data: { type: 'ready' } } as MessageEvent);
        });
      }
    }),
  };
  connect = vi.fn();
  disconnect = vi.fn();
}

// Mock navigator.mediaDevices
Object.defineProperty(navigator, 'mediaDevices', {
  value: {
    enumerateDevices: vi.fn(() =>
      Promise.resolve([
        { deviceId: 'default', kind: 'audiooutput', label: 'Default Device', groupId: '' },
        { deviceId: 'headphones', kind: 'audiooutput', label: 'Headphones', groupId: '' },
      ])
    ),
    getUserMedia: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  },
  writable: true,
});

// Mock Web Audio boundaries used by the providers
for (const [name, value] of Object.entries({
  AudioContext: MockAudioContext,
  webkitAudioContext: MockAudioContext,
  AudioWorkletNode: MockAudioWorkletNode,
})) {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}

Object.defineProperty(globalThis, 'fetch', {
  value: vi.fn(() =>
    Promise.resolve({
      arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)),
    })
  ),
  configurable: true,
  writable: true,
});

// Mock performance.now
Object.defineProperty(globalThis, 'performance', {
  value: {
    now: vi.fn(() => Date.now()),
    mark: vi.fn(),
    measure: vi.fn(),
  },
  configurable: true,
  writable: true,
});

// Mock requestAnimationFrame
global.requestAnimationFrame = vi.fn((cb) => setTimeout(cb, 16));
global.cancelAnimationFrame = vi.fn((id) => clearTimeout(id));

// Mock crypto with deterministic values (use defineProperty to avoid read-only issues)
let mockUuidCounter = 0;
Object.defineProperty(global, 'crypto', {
  value: {
    randomUUID: vi.fn(() => `test-uuid-${++mockUuidCounter}`),
    getRandomValues: vi.fn(<T extends ArrayBufferView>(arr: T): T => {
      const bytes = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
      for (let i = 0; i < bytes.length; i++) bytes[i] = i % 256;
      return arr;
    }),
    subtle: {},
  },
  configurable: true,
  writable: true,
});

// Suppress console.error in tests (optional)
// const originalError = console.error;
// console.error = (...args) => {
//   if (args[0]?.includes?.('Warning: ReactDOM.render is no longer supported')) return;
//   originalError.apply(console, args);
// };

beforeAll(() => {
  // Setup
});

afterAll(() => {
  vi.restoreAllMocks();
});
