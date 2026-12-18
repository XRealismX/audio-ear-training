import { useEffect, useMemo, useState } from 'react';
import { CorrelationMeter } from './CorrelationMeter';

interface SpatialAnalysis {
  correlation: number;
  left: Float32Array;
  right: Float32Array;
}

function analyzeBuffer(buffer: AudioBuffer | null): SpatialAnalysis | null {
  if (!buffer) return null;
  const leftChannel = buffer.getChannelData(0);
  const rightChannel = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : leftChannel;
  const stride = Math.max(1, Math.floor(buffer.length / 4096));
  const count = Math.ceil(buffer.length / stride);
  const left = new Float32Array(count);
  const right = new Float32Array(count);
  let leftEnergy = 0;
  let rightEnergy = 0;
  let cross = 0;
  let outputIndex = 0;

  for (let index = 0; index < buffer.length; index += stride) {
    const l = leftChannel[index];
    const r = rightChannel[index];
    left[outputIndex] = l;
    right[outputIndex] = r;
    outputIndex++;
    leftEnergy += l * l;
    rightEnergy += r * r;
    cross += l * r;
  }

  const denominator = Math.sqrt(leftEnergy * rightEnergy);
  return {
    correlation: denominator > 0 ? Math.max(-1, Math.min(1, cross / denominator)) : 1,
    left,
    right,
  };
}

/** Correlation meter and Lissajous phase scope for the last-played stereo buffer. */
export function SpatialVisualizer({ buffer }: { buffer: AudioBuffer | null }) {
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
  const analysis = useMemo(() => analyzeBuffer(buffer), [buffer]);

  useEffect(() => {
    if (!canvas) return;
    const context = canvas.getContext('2d');
    if (!context) return;
    const { width, height } = canvas;
    context.clearRect(0, 0, width, height);
    context.strokeStyle = '#334155';
    context.lineWidth = 1;
    context.beginPath();
    context.moveTo(width / 2, 0);
    context.lineTo(width / 2, height);
    context.moveTo(0, height / 2);
    context.lineTo(width, height / 2);
    context.stroke();
    if (!analysis) return;

    context.strokeStyle = '#a78bfa';
    context.lineWidth = 1.25;
    context.beginPath();
    const pointCount = Math.min(2048, analysis.left.length);
    for (let index = 0; index < pointCount; index++) {
      const x = width / 2 + analysis.left[index] * width * 0.9;
      const y = height / 2 - analysis.right[index] * height * 0.9;
      if (index === 0) context.moveTo(x, y);
      else context.lineTo(x, y);
    }
    context.stroke();
  }, [canvas, analysis]);

  return (
    <section aria-label="Spatial audio analysis" className="grid grid-cols-1 md:grid-cols-2 gap-4">
      <CorrelationMeter correlation={analysis?.correlation ?? null} />
      <div className="bg-slate-900/50 border border-slate-800 rounded-xl p-4">
        <h2 className="text-sm font-medium text-slate-300 mb-2">Phase scope</h2>
        <canvas
          ref={setCanvas}
          width={480}
          height={160}
          className="w-full h-32 rounded bg-slate-950/60"
          aria-label="Stereo phase scope"
        />
      </div>
    </section>
  );
}
