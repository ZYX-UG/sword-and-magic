// 纯 WebAudio 合成音效，无外部资源
class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  muted = false;

  private ensure(): AudioContext | null {
    if (!this.ctx) {
      const AC: typeof AudioContext | undefined = window.AudioContext || (window as any).webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.2;
      this.master.connect(this.ctx.destination);
      const len = Math.floor(this.ctx.sampleRate * 0.5);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
    return this.ctx;
  }

  unlock() {
    this.ensure();
  }

  private tone(freq: number, dur: number, type: OscillatorType = "sine", vol = 0.5, slideTo?: number, delay = 0) {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.03);
  }

  private noise(dur: number, vol = 0.5, freq = 1200, type: BiquadFilterType = "lowpass", delay = 0, freqTo?: number) {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.noiseBuf) return;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (freqTo) f.frequency.exponentialRampToValueAtTime(Math.max(40, freqTo), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.master);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  play(name: string) {
    if (this.muted) return;
    const ctx = this.ensure();
    if (!ctx) return;
    switch (name) {
      case "click": this.tone(620, 0.05, "square", 0.12); break;
      case "swing":
        this.noise(0.12, 0.35, 2200, "bandpass", 0, 700);
        this.tone(380, 0.08, "triangle", 0.18, 180);
        break;
      case "hit":
        this.noise(0.08, 0.45, 900, "lowpass");
        this.tone(190, 0.1, "square", 0.2, 90);
        break;
      case "crit":
        this.noise(0.12, 0.55, 1600, "bandpass", 0, 500);
        this.tone(520, 0.14, "square", 0.26, 140);
        this.tone(880, 0.1, "triangle", 0.2, 440, 0.03);
        break;
      case "hurt":
        this.tone(170, 0.18, "sawtooth", 0.32, 70);
        this.noise(0.1, 0.3, 500, "lowpass");
        break;
      case "enemySwing":
        this.noise(0.1, 0.18, 700, "bandpass", 0, 350);
        break;
      case "cast":
        this.tone(420, 0.16, "sawtooth", 0.2, 880);
        this.noise(0.14, 0.2, 1800, "highpass");
        break;
      case "fireball":
        this.noise(0.26, 0.5, 500, "lowpass", 0, 180);
        this.tone(120, 0.25, "sawtooth", 0.25, 55);
        break;
      case "heal":
        this.tone(523, 0.22, "sine", 0.3);
        this.tone(659, 0.22, "sine", 0.3, undefined, 0.08);
        this.tone(784, 0.3, "sine", 0.3, undefined, 0.16);
        break;
      case "dash":
        this.noise(0.16, 0.35, 1500, "bandpass", 0, 500);
        break;
      case "coin":
        this.tone(988, 0.08, "square", 0.18);
        this.tone(1319, 0.14, "square", 0.18, undefined, 0.07);
        break;
      case "chest":
        this.tone(392, 0.12, "triangle", 0.24);
        this.tone(523, 0.12, "triangle", 0.24, undefined, 0.1);
        this.tone(784, 0.2, "triangle", 0.24, undefined, 0.2);
        this.noise(0.3, 0.18, 3000, "highpass", 0.2);
        break;
      case "gate":
        this.noise(0.6, 0.6, 400, "lowpass", 0, 80);
        this.tone(90, 0.5, "sawtooth", 0.35, 40);
        this.tone(660, 0.3, "triangle", 0.2, undefined, 0.25);
        break;
      case "death":
        this.tone(300, 0.5, "triangle", 0.3, 80);
        this.noise(0.3, 0.3, 400, "lowpass");
        break;
      case "bossDeath":
        this.noise(0.9, 0.6, 600, "lowpass", 0, 70);
        this.tone(110, 0.8, "sawtooth", 0.35, 35);
        this.tone(523, 0.3, "triangle", 0.2, undefined, 0.35);
        this.tone(659, 0.3, "triangle", 0.2, undefined, 0.45);
        this.tone(784, 0.5, "triangle", 0.22, undefined, 0.55);
        break;
      case "nova":
        this.tone(140, 0.4, "sawtooth", 0.3, 60);
        this.noise(0.3, 0.35, 600, "bandpass", 0, 250);
        break;
      case "equip":
        this.tone(660, 0.07, "triangle", 0.16);
        this.tone(990, 0.1, "triangle", 0.16, undefined, 0.05);
        break;
      case "trade":
        this.tone(523, 0.1, "triangle", 0.22);
        this.tone(659, 0.1, "triangle", 0.22, undefined, 0.09);
        this.tone(784, 0.2, "triangle", 0.22, undefined, 0.18);
        break;
      case "error":
        this.tone(180, 0.12, "square", 0.16, 120);
        break;
      default: break;
    }
  }
}

export const sfx = new Sfx();
