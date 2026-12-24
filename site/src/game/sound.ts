// A few short synthesised notes; off until the visitor turns them on.
export class Sound {
  on = false;
  private audio: AudioContext | null = null;

  toggle(): void {
    this.on = !this.on;
    if (this.on) { this.audio ??= new AudioContext(); void this.audio.resume(); this.eat(4); }
  }

  private note(semitones: number, at = 0, length = 0.12, type: OscillatorType = 'triangle', loud = 0.09): void {
    const a = this.audio;
    if (!this.on || !a) return;
    const t = a.currentTime + at, osc = a.createOscillator(), gain = a.createGain();
    osc.type = type;
    osc.frequency.value = 293.66 * 2 ** (semitones / 12); // from D, as the launcher's sounds
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(loud, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, t + length);
    osc.connect(gain).connect(a.destination);
    osc.start(t);
    osc.stop(t + length + 0.02);
  }

  start(): void { this.note(0); this.note(7, 0.09); }
  /** A step higher on the scale the longer the streak, round two octaves. */
  eat(length: number): void { this.note([0, 2, 4, 7, 9][length % 5] + (Math.floor(length / 5) % 2) * 12 + 7); }
  platinum(): void { [7, 11, 14, 19].forEach((s, i) => this.note(s, i * 0.07, 0.3)); }
  milestone(): void { [12, 16, 19].forEach((s, i) => this.note(s, 0.15 + i * 0.1, 0.4, 'sine')); }
  lose(): void { this.note(-12, 0, 0.35, 'sawtooth', 0.07); this.note(-17, 0.12, 0.45, 'sawtooth', 0.07); }

  close(): void { void this.audio?.close(); this.audio = null; }
}
