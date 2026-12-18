import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AudioVisualizer } from './AudioVisualizer';

const canvasContext = {
  clearRect: vi.fn(),
  fillRect: vi.fn(),
  beginPath: vi.fn(),
  moveTo: vi.fn(),
  lineTo: vi.fn(),
  stroke: vi.fn(),
  fillStyle: '',
  strokeStyle: '',
  lineWidth: 1,
};

describe('AudioVisualizer', () => {
  let frames: FrameRequestCallback[];

  beforeEach(() => {
    frames = [];
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn((callback: FrameRequestCallback) => {
        frames.push(callback);
        return frames.length;
      })
    );
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({
        matches: true,
        media: '(prefers-reduced-motion: reduce)',
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
      }))
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      canvasContext as unknown as CanvasRenderingContext2D
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    canvasContext.clearRect.mockClear();
    canvasContext.fillRect.mockClear();
    canvasContext.beginPath.mockClear();
    canvasContext.moveTo.mockClear();
    canvasContext.lineTo.mockClear();
    canvasContext.stroke.mockClear();
  });

  it('refreshes a reduced-motion snapshot when playback changes', () => {
    const getByteFrequencyData = vi.fn((data: Uint8Array) => data.fill(128));
    const getByteTimeDomainData = vi.fn((data: Uint8Array) => data.fill(128));
    const analyser = {
      frequencyBinCount: 2,
      fftSize: 2,
      getByteFrequencyData,
      getByteTimeDomainData,
    } as unknown as AnalyserNode;

    const { rerender } = render(<AudioVisualizer analyser={analyser} playbackKey={null} />);
    expect(getByteFrequencyData).toHaveBeenCalledTimes(1);
    const initialFrameCount = frames.length;

    rerender(<AudioVisualizer analyser={analyser} playbackKey="A" />);

    expect(getByteFrequencyData).toHaveBeenCalledTimes(2);
    expect(frames.length).toBeGreaterThan(initialFrameCount);
    act(() => frames.at(-1)?.(0));
    expect(getByteFrequencyData).toHaveBeenCalledTimes(3);
  });
});
