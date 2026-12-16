// One oscillator per buzzer, created on first use (after a click, as browsers require).
export class Sound {
  private ctx: AudioContext | null = null;
  private voices = new Map<string, { osc: OscillatorNode; gain: GainNode; freq: number }>();
  muted = false;
  set(uid: string, freq: number) {
    if (this.muted) freq = 0;
    const v = this.voices.get(uid);
    if (!freq) {
      if (v) {
        v.gain.gain.setTargetAtTime(0, this.ctx!.currentTime, 0.01);
        v.freq = 0;
      }
      return;
    }
    if (!this.ctx) {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      this.ctx = new Ctx();
    }
    let voice = v;
    if (!voice) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'square';
      gain.gain.value = 0;
      osc.connect(gain).connect(this.ctx.destination);
      osc.start();
      voice = { osc, gain, freq: 0 };
      this.voices.set(uid, voice);
    }
    if (voice.freq !== freq) {
      voice.osc.frequency.setValueAtTime(Math.min(8000, Math.max(30, freq)), this.ctx.currentTime);
      voice.gain.gain.setTargetAtTime(0.04, this.ctx.currentTime, 0.005);
      voice.freq = freq;
    }
  }
  stopAll() {
    for (const uid of this.voices.keys()) this.set(uid, 0);
  }
}
