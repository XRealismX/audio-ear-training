/**
 * Parameter Automation — Sample-accurate parameter scheduling
 */

export interface AutomationEvent {
  time: number; // AudioContext.currentTime
  parameter: string;
  value: number | number[];
  curve?: 'linear' | 'exponential' | 'step';
}

export interface ScheduledAutomation {
  id: string;
  parameter: string;
  events: AutomationEvent[];
  loop: boolean;
  loopStart: number;
  loopEnd: number;
}

/** Worklet messages produced by parameter automation commands. */
export type ParameterWorkletMessage =
  | { type: 'set-biquad_params'; filterType: number; frequency: number; q: number; gain: number }
  | { type: 'set-compressor'; params: Record<string, number> }
  | { type: 'set-delay'; params: Record<string, number> }
  | { type: 'set-distortion'; params: Record<string, number> };

export class ParameterAutomation {
  private audioContext: AudioContext;
  private workletNode: AudioWorkletNode | null = null;
  private scheduledAutomations: Map<string, ScheduledAutomation> = new Map();
  private nextId = 0;

  constructor(audioContext: AudioContext) {
    this.audioContext = audioContext;
  }

  setWorkletNode(node: AudioWorkletNode): void {
    this.workletNode = node;
  }

  // Schedule a single parameter change
  scheduleParameterChange(
    parameter: string,
    time: number,
    value: number | number[],
    _curve: 'linear' | 'exponential' | 'step' = 'linear'
  ): void {
    if (!this.workletNode) return;

    // For now, send immediately if time is now or past
    // In production, this would use AudioParam automation
    if (time <= this.audioContext.currentTime + 0.01) {
      this.sendParameter(parameter, value);
    } else {
      // Schedule for future
      const delay = (time - this.audioContext.currentTime) * 1000;
      setTimeout(() => this.sendParameter(parameter, value), delay);
    }
  }

  // Schedule multiple changes (envelope)
  scheduleEnvelope(
    parameter: string,
    points: Array<{
      time: number;
      value: number | number[];
      curve?: 'linear' | 'exponential' | 'step';
    }>
  ): string {
    const id = `auto-${this.nextId++}`;
    const automation: ScheduledAutomation = {
      id,
      parameter,
      events: points.map((p) => ({ time: p.time, value: p.value, curve: p.curve, parameter })),
      loop: false,
      loopStart: 0,
      loopEnd: 0,
    };
    this.scheduledAutomations.set(id, automation);

    // Schedule each point
    points.forEach((point) => {
      this.scheduleParameterChange(parameter, point.time, point.value, point.curve);
    });

    return id;
  }

  // Cancel scheduled automation
  cancelAutomation(id: string): void {
    this.scheduledAutomations.delete(id);
  }

  // Cancel all automations for a parameter
  cancelParameterAutomations(parameter: string): void {
    for (const [id, auto] of this.scheduledAutomations) {
      if (auto.parameter === parameter) {
        this.scheduledAutomations.delete(id);
      }
    }
  }

  private sendParameter(parameter: string, value: number | number[]): void {
    if (!this.workletNode) return;

    // Map parameter names to worklet commands
    const commandMap: Record<string, (v: number | number[]) => ParameterWorkletMessage> = {
      'biquad.frequency': (v) => ({
        type: 'set-biquad_params' as const,
        filterType: 2,
        frequency: Number(v),
        q: 1,
        gain: 0,
      }),
      'biquad.gain': (v) => ({
        type: 'set-biquad_params' as const,
        filterType: 2,
        frequency: 1000,
        q: 1,
        gain: Number(v),
      }),
      'biquad.q': (v) => ({
        type: 'set-biquad_params' as const,
        filterType: 2,
        frequency: 1000,
        q: Number(v),
        gain: 0,
      }),
      'compressor.threshold': (v) => ({
        type: 'set-compressor' as const,
        params: { threshold: Number(v), ratio: 4, attack: 0.01, release: 0.1, knee: 6 },
      }),
      'compressor.ratio': (v) => ({
        type: 'set-compressor' as const,
        params: { threshold: -20, ratio: Number(v), attack: 0.01, release: 0.1, knee: 6 },
      }),
      'compressor.attack': (v) => ({
        type: 'set-compressor' as const,
        params: { threshold: -20, ratio: 4, attack: Number(v), release: 0.1, knee: 6 },
      }),
      'compressor.release': (v) => ({
        type: 'set-compressor' as const,
        params: { threshold: -20, ratio: 4, attack: 0.01, release: Number(v), knee: 6 },
      }),
      'delay.time': (v) => ({
        type: 'set-delay' as const,
        params: { delayTime: Number(v), feedback: 0.3, wetLevel: 0.3, dryLevel: 1.0 },
      }),
      'delay.feedback': (v) => ({
        type: 'set-delay' as const,
        params: { delayTime: 0.5, feedback: Number(v), wetLevel: 0.3, dryLevel: 1.0 },
      }),
      'distortion.drive': (v) => ({
        type: 'set-distortion' as const,
        params: { drive: Number(v), tone: 0.5, level: 1.0, mix: 0.5 },
      }),
      'distortion.mix': (v) => ({
        type: 'set-distortion' as const,
        params: { drive: 1.0, tone: 0.5, level: 1.0, mix: Number(v) },
      }),
    };

    const handler = commandMap[parameter];
    if (handler) {
      this.workletNode.port.postMessage(handler(value));
    }
  }

  // Create standard envelopes
  static createADSR(
    attack: number,
    decay: number,
    sustain: number,
    _release: number,
    peak = 1
  ): Array<{ time: number; value: number; curve?: 'linear' | 'exponential' }> {
    return [
      { time: 0, value: 0 },
      { time: attack, value: peak, curve: 'exponential' },
      { time: attack + decay, value: sustain, curve: 'exponential' },
      // Release is triggered separately
    ];
  }

  static createLinearRamp(
    startTime: number,
    endTime: number,
    startValue: number,
    endValue: number
  ): Array<{ time: number; value: number }> {
    return [
      { time: startTime, value: startValue },
      { time: endTime, value: endValue },
    ];
  }
}

// Worklet parameter automation (runs in AudioWorklet thread)
export class WorkletParameterAutomation {
  private parameters: Map<string, AudioParam> = new Map();
  private scheduledEvents: Array<{ time: number; param: AudioParam; value: number }> = [];

  registerParameter(name: string, param: AudioParam): void {
    this.parameters.set(name, param);
  }

  scheduleChange(name: string, time: number, value: number): void {
    const param = this.parameters.get(name);
    if (!param) return;

    this.scheduledEvents.push({ time, param, value });
    this.scheduledEvents.sort((a, b) => a.time - b.time);
  }

  process(currentTime: number): void {
    while (this.scheduledEvents.length > 0 && this.scheduledEvents[0].time <= currentTime) {
      const event = this.scheduledEvents.shift()!;
      event.param.setValueAtTime(event.value, event.time);
    }
  }

  cancelParameter(name: string): void {
    const param = this.parameters.get(name);
    if (param) {
      param.cancelScheduledValues(0);
    }
    this.scheduledEvents = this.scheduledEvents.filter((e) => e.param !== param);
  }
}
