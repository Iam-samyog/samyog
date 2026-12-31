// Engine and air, synthesised: no audio files to download.
export class Sound {
  constructor() {
    const a = (this.ac = new AudioContext());
    const n = a.createBuffer(1, a.sampleRate * 4, a.sampleRate);
    const d = n.getChannelData(0);
    let b = 0;
    for (let i = 0; i < d.length; i++) { b = (b + 0.025 * (Math.random() * 2 - 1)) / 1.025; d[i] = b * 3.2; }
    const src = a.createBufferSource();
    src.buffer = n;
    src.loop = true;
    this.low = a.createBiquadFilter();
    this.low.type = 'lowpass';
    this.engine = a.createGain();
    this.engine.gain.value = 0;
    this.out = a.createGain();
    this.out.gain.value = 0.7;
    src.connect(this.low).connect(this.engine).connect(this.out).connect(a.destination);
    src.start();
    this.hum = a.createGain();
    this.hum.gain.value = 0;
    for (const f of [55, 82.6, 110.4, 165.2]) {
      const o = a.createOscillator();
      const g = a.createGain();
      o.frequency.value = f;
      g.gain.value = 5 / f;
      o.connect(g).connect(this.hum);
      o.start();
    }
    this.hum.connect(this.out);
  }

  set(burn, space) {
    const t = this.ac.currentTime;
    this.engine.gain.setTargetAtTime(burn * (1 - space * 0.45), t, 0.12);
    this.low.frequency.setTargetAtTime(140 + burn * (900 - space * 550), t, 0.12);
    this.hum.gain.setTargetAtTime(space * 0.32, t, 0.8);
  }

  toggle(on) { return on ? this.ac.resume() : this.ac.suspend(); }
  close() { this.ac.close(); }
}
