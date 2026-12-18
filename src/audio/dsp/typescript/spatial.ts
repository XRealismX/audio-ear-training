export interface StereoSamples {
  left: Float32Array;
  right: Float32Array;
}

/** Blend a coherent mid signal with an independent side signal to alter phase correlation. */
export function applyCorrelation(
  stereo: StereoSamples,
  independentSide: Float32Array,
  correlation: number
): StereoSamples {
  const normalized = Math.min(1, Math.max(-1, correlation));
  if (normalized === 1) return stereo;

  const left = stereo.left.slice();
  const right = new Float32Array(stereo.right.length);
  const mid = new Float32Array(stereo.left.length);
  let midEnergy = 0;
  let sideEnergy = 0;
  for (let index = 0; index < mid.length; index++) {
    mid[index] = (stereo.left[index] + stereo.right[index]) / 2;
    midEnergy += mid[index] * mid[index];
    sideEnergy += independentSide[index] * independentSide[index];
  }
  const sideScale = sideEnergy > 0 ? Math.sqrt(midEnergy / sideEnergy) : 0;
  const independentGain = Math.sqrt(Math.max(0, 1 - normalized * normalized));
  for (let index = 0; index < right.length; index++) {
    right[index] = normalized * mid[index] + independentGain * independentSide[index] * sideScale;
  }
  return { left, right };
}

export function applyEqualPowerPan(stereo: StereoSamples, pan: number): StereoSamples {
  const angle = (Math.min(1, Math.max(-1, pan)) + 1) * Math.PI * 0.25;
  const leftGain = Math.cos(angle);
  const rightGain = Math.sin(angle);
  const left = new Float32Array(stereo.left.length);
  const right = new Float32Array(stereo.right.length);
  for (let index = 0; index < left.length; index++) {
    left[index] = stereo.left[index] * leftGain;
    right[index] = stereo.right[index] * rightGain;
  }
  return { left, right };
}

export function applyInterChannelDelay(
  stereo: StereoSamples,
  delayTime: number,
  sampleRate: number,
  channel: 'left' | 'right'
): StereoSamples {
  const offset = Math.max(0, delayTime) * sampleRate;
  if (offset === 0) return stereo;
  const wholeSamples = Math.floor(offset);
  const fraction = offset - wholeSamples;
  const left = stereo.left.slice();
  const right = stereo.right.slice();
  const input = channel === 'left' ? stereo.left : stereo.right;
  const output = channel === 'left' ? left : right;
  output.fill(0);
  for (let index = wholeSamples; index < output.length; index++) {
    const currentIndex = index - wholeSamples;
    const previousIndex = currentIndex - 1;
    output[index] =
      (1 - fraction) * input[currentIndex] +
      (previousIndex >= 0 ? fraction * input[previousIndex] : 0);
  }
  return { left, right };
}

/** Mid/side width processing; full width keeps a positively correlated reference. */
export function applySpatialWidth(
  mid: Float32Array,
  side: Float32Array,
  width: number
): StereoSamples {
  const normalizedWidth = Math.min(1, Math.max(0, width)) * 0.5;
  const scale = 1 / Math.sqrt(1 + normalizedWidth * normalizedWidth);
  const left = new Float32Array(mid.length);
  const right = new Float32Array(mid.length);
  for (let index = 0; index < mid.length; index++) {
    left[index] = (mid[index] + side[index] * normalizedWidth) * scale;
    right[index] = (mid[index] - side[index] * normalizedWidth) * scale;
  }
  return { left, right };
}
