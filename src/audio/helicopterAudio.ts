import { RotorStyle, TailStyle } from '../types/helicopter';

export interface HelicopterAudioParams {
  rpm: number; // 0..1
  torqueLoad: number; // 0..1
  bladeSlap: number; // 0..1 (banking/pitching/climbing load)
  airspeedKnots: number;
  rotorStyle: RotorStyle;
  tailStyle: TailStyle;
}

function createPinkNoiseBuffer(ctx: AudioContext, durationSec = 2.5): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const length = Math.floor(sampleRate * durationSec);
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);

  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  let b4 = 0;
  let b5 = 0;
  let b6 = 0;

  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.96900 * b2 + white * 0.1538520;
    b3 = 0.86650 * b3 + white * 0.3104856;
    b4 = 0.55000 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.0168980;
    const pink = b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362;
    b6 = white * 0.115926;
    data[i] = Math.max(-1, Math.min(1, pink * 0.11));
  }

  // Smooth crossfade loop seam over final 256 samples
  const fadeSamples = 256;
  for (let i = 0; i < fadeSamples; i++) {
    const t = i / fadeSamples;
    data[i] = data[i] * t + data[length - fadeSamples + i] * (1 - t);
  }

  return buffer;
}

function createBladePulseCurve(): Float32Array<ArrayBuffer> {
  const len = 256;
  const buffer = new ArrayBuffer(len * 4);
  const curve = new Float32Array(buffer);
  for (let i = 0; i < len; i++) {
    const x = (i / (len - 1)) * 2 - 1; // -1..1
    const norm = Math.max(0, x);
    curve[i] = Math.pow(norm, 1.85);
  }
  return curve;
}

export class HelicopterAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;

  // Main rotor chop nodes
  private noiseSource: AudioBufferSourceNode | null = null;
  private rotorNoiseFilter: BiquadFilterNode | null = null;
  private rotorPulseGain: GainNode | null = null;
  private rotorBaseGain: GainNode | null = null;

  private subOsc: OscillatorNode | null = null;
  private subGain: GainNode | null = null;

  private lfoOsc: OscillatorNode | null = null;
  private lfoShaper: WaveShaperNode | null = null;
  private lfoNoiseGain: GainNode | null = null;
  private lfoFilterMod: GainNode | null = null;
  private lfoSubGain: GainNode | null = null;

  // Turboshaft engine & compressor whine nodes
  private turbineOsc: OscillatorNode | null = null;
  private turbineGain: GainNode | null = null;
  private gearboxOsc: OscillatorNode | null = null;
  private gearboxGain: GainNode | null = null;
  private exhaustFilter: BiquadFilterNode | null = null;
  private exhaustGain: GainNode | null = null;

  // Tail rotor / Fenestron harmonic
  private tailOsc: OscillatorNode | null = null;
  private tailGain: GainNode | null = null;

  private enabled = true;
  private initialized = false;
  private disposed = false;

  private initGraph() {
    if (this.initialized || this.disposed) return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -16;
    compressor.knee.value = 18;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.006;
    compressor.release.value = 0.14;
    this.compressor = compressor;

    const masterGain = ctx.createGain();
    masterGain.gain.value = 0;
    this.masterGain = masterGain;

    compressor.connect(masterGain);
    masterGain.connect(ctx.destination);

    const noiseBuffer = createPinkNoiseBuffer(ctx, 2.5);
    const noiseSource = ctx.createBufferSource();
    noiseSource.buffer = noiseBuffer;
    noiseSource.loop = true;
    this.noiseSource = noiseSource;

    // 1. Main Rotor Broadband Chop
    const rotorNoiseFilter = ctx.createBiquadFilter();
    rotorNoiseFilter.type = 'lowpass';
    rotorNoiseFilter.frequency.value = 140;
    rotorNoiseFilter.Q.value = 2.2;
    this.rotorNoiseFilter = rotorNoiseFilter;

    const rotorPulseGain = ctx.createGain();
    rotorPulseGain.gain.value = 0.12;
    this.rotorPulseGain = rotorPulseGain;

    const rotorBaseGain = ctx.createGain();
    rotorBaseGain.gain.value = 0.45;
    this.rotorBaseGain = rotorBaseGain;

    noiseSource.connect(rotorNoiseFilter);
    rotorNoiseFilter.connect(rotorPulseGain);
    rotorPulseGain.connect(rotorBaseGain);
    rotorBaseGain.connect(compressor);

    // 2. Sub-bass Rotor Blade Thump
    const subOsc = ctx.createOscillator();
    subOsc.type = 'triangle';
    subOsc.frequency.value = 52;
    this.subOsc = subOsc;

    const subGain = ctx.createGain();
    subGain.gain.value = 0.04;
    this.subGain = subGain;

    subOsc.connect(subGain);
    subGain.connect(compressor);

    // 3. Blade Passage LFO (shapes rotor chop & filter slap)
    const lfoOsc = ctx.createOscillator();
    lfoOsc.type = 'sine';
    lfoOsc.frequency.value = 14;
    this.lfoOsc = lfoOsc;

    const lfoShaper = ctx.createWaveShaper();
    lfoShaper.curve = createBladePulseCurve();
    this.lfoShaper = lfoShaper;

    const lfoNoiseGain = ctx.createGain();
    lfoNoiseGain.gain.value = 0.55;
    this.lfoNoiseGain = lfoNoiseGain;

    const lfoFilterMod = ctx.createGain();
    lfoFilterMod.gain.value = 190;
    this.lfoFilterMod = lfoFilterMod;

    const lfoSubGain = ctx.createGain();
    lfoSubGain.gain.value = 0.28;
    this.lfoSubGain = lfoSubGain;

    lfoOsc.connect(lfoShaper);
    lfoShaper.connect(lfoNoiseGain);
    lfoNoiseGain.connect(rotorPulseGain.gain);

    lfoShaper.connect(lfoFilterMod);
    lfoFilterMod.connect(rotorNoiseFilter.frequency);

    lfoShaper.connect(lfoSubGain);
    lfoSubGain.connect(subGain.gain);

    // 4. Turboshaft Compressor Whine & Gearbox Harmonic
    const turbineOsc = ctx.createOscillator();
    turbineOsc.type = 'sine';
    turbineOsc.frequency.value = 680;
    this.turbineOsc = turbineOsc;

    const turbineGain = ctx.createGain();
    turbineGain.gain.value = 0;
    this.turbineGain = turbineGain;

    turbineOsc.connect(turbineGain);
    turbineGain.connect(compressor);

    const gearboxOsc = ctx.createOscillator();
    gearboxOsc.type = 'triangle';
    gearboxOsc.frequency.value = 340;
    this.gearboxOsc = gearboxOsc;

    const gearboxGain = ctx.createGain();
    gearboxGain.gain.value = 0;
    this.gearboxGain = gearboxGain;

    gearboxOsc.connect(gearboxGain);
    gearboxGain.connect(compressor);

    // 5. Jet Turbine Exhaust Broadband Rush
    const exhaustFilter = ctx.createBiquadFilter();
    exhaustFilter.type = 'bandpass';
    exhaustFilter.frequency.value = 1100;
    exhaustFilter.Q.value = 0.9;
    this.exhaustFilter = exhaustFilter;

    const exhaustGain = ctx.createGain();
    exhaustGain.gain.value = 0;
    this.exhaustGain = exhaustGain;

    noiseSource.connect(exhaustFilter);
    exhaustFilter.connect(exhaustGain);
    exhaustGain.connect(compressor);

    // 6. Tail Rotor / Fenestron Acoustic Harmonic
    const tailOsc = ctx.createOscillator();
    tailOsc.type = 'triangle';
    tailOsc.frequency.value = 260;
    this.tailOsc = tailOsc;

    const tailGain = ctx.createGain();
    tailGain.gain.value = 0;
    this.tailGain = tailGain;

    tailOsc.connect(tailGain);
    tailGain.connect(compressor);

    noiseSource.start();
    subOsc.start();
    lfoOsc.start();
    turbineOsc.start();
    gearboxOsc.start();
    tailOsc.start();

    this.initialized = true;
  }

  public unlock() {
    if (this.disposed || !this.enabled) return;
    if (!this.initialized) {
      this.initGraph();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  public setEnabled(enabled: boolean) {
    this.enabled = enabled;
    if (enabled) {
      this.unlock();
    } else if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
    }
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  public update(params: HelicopterAudioParams) {
    if (!this.initialized || !this.ctx || !this.masterGain) return;
    if (this.ctx.state !== 'running') return;

    const now = this.ctx.currentTime;
    const tc = 0.08;

    const rpm = Math.max(0, Math.min(1.15, params.rpm));
    const torque = Math.max(0, Math.min(1.1, params.torqueLoad));
    const slap = Math.max(0, Math.min(1, params.bladeSlap));

    if (!this.enabled || rpm < 0.015) {
      this.masterGain.gain.setTargetAtTime(0, now, 0.07);
      return;
    }

    // Master level scales smoothly with engine activity
    const targetMaster = 0.38 * Math.min(1, rpm * 1.4);
    this.masterGain.gain.setTargetAtTime(targetMaster, now, tc);

    // Blade Passage Frequency (2-blade has heavier slower thump, 5-blade is smoother/faster)
    const bladeCount =
      params.rotorStyle === 'two-blade-wide'
        ? 2
        : params.rotorStyle === 'five-blade-composite'
          ? 5
          : 4;
    const rotorHz = 1.4 + rpm * 4.3; // ~5.7 rev/s at full RPM
    const bpf = Math.max(1.8, bladeCount * rotorHz * 0.72);

    this.lfoOsc?.frequency.setTargetAtTime(bpf, now, tc);
    this.lfoNoiseGain?.gain.setTargetAtTime(0.38 + rpm * 0.35 + slap * 0.25, now, tc);
    this.lfoFilterMod?.gain.setTargetAtTime(110 + rpm * 160 + slap * 280, now, tc);
    this.lfoSubGain?.gain.setTargetAtTime(0.14 + rpm * 0.22 + slap * 0.18, now, tc);

    // Rotor filter & sub-bass pitch
    const baseFilterFreq = 75 + rpm * 110 + slap * 90;
    this.rotorNoiseFilter?.frequency.setTargetAtTime(baseFilterFreq, now, tc);
    this.rotorBaseGain?.gain.setTargetAtTime(0.28 + rpm * 0.35, now, tc);
    this.subOsc?.frequency.setTargetAtTime(36 + rpm * 24 + torque * 6, now, tc);
    this.subGain?.gain.setTargetAtTime(0.02 + rpm * 0.05, now, tc);

    // Turboshaft spool pitch & exhaust roar
    const turbineFreq = 320 + rpm * 860 + torque * 190 + Math.min(80, params.airspeedKnots * 0.7);
    this.turbineOsc?.frequency.setTargetAtTime(turbineFreq, now, tc);
    this.turbineGain?.gain.setTargetAtTime(0.012 + rpm * 0.032 + torque * 0.015, now, tc);

    this.gearboxOsc?.frequency.setTargetAtTime(turbineFreq * 0.48, now, tc);
    this.gearboxGain?.gain.setTargetAtTime(0.008 + rpm * 0.018, now, tc);

    this.exhaustFilter?.frequency.setTargetAtTime(520 + rpm * 980 + torque * 280, now, tc);
    this.exhaustGain?.gain.setTargetAtTime(0.06 + rpm * 0.14 + torque * 0.08, now, tc);

    // Fenestron ducted fan vs exposed tail rotor signature
    const isFenestron = params.tailStyle === 'fenestron-ducted';
    const tailFreq = isFenestron
      ? 240 + rpm * 220 + torque * 45
      : 110 + rpm * 125 + torque * 30;
    this.tailOsc?.frequency.setTargetAtTime(tailFreq, now, tc);
    this.tailGain?.gain.setTargetAtTime(
      (isFenestron ? 0.016 : 0.011) * rpm,
      now,
      tc,
    );
  }

  public dispose() {
    this.disposed = true;
    try {
      this.noiseSource?.stop();
      this.subOsc?.stop();
      this.lfoOsc?.stop();
      this.turbineOsc?.stop();
      this.gearboxOsc?.stop();
      this.tailOsc?.stop();
    } catch {
      // Ignore already-stopped nodes
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
    this.initialized = false;
  }
}
