// The sounds of the card pack and the level window (public/sounds, made by scripts/sounds.py).
// Everything here may fail quietly: no audio device, no codec, a context that will not start.
export type Sound = 'pack' | 'open' | 'flip' | 'reroll1' | 'reroll2' | 'reroll3' | 'reroll4' | 'level' | 'tick' | 'card' | 'finish' | 'stat' | 'trophy' | 'trophy2' | 'recap' | 'turn' | 'figure' | 'rank' | 'wrap';

const KEY = 'sound';

export function soundPrefs(): { on: boolean; volume: number } {
  try {
    const { on, volume } = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return { on: on !== false, volume: typeof volume === 'number' ? Math.min(100, Math.max(0, volume)) : 60 };
  } catch {
    return { on: true, volume: 60 };
  }
}

export function setSoundPrefs(patch: Partial<{ on: boolean; volume: number }>): void {
  const next = { ...soundPrefs(), ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* not remembered, that is all */ }
  if (master) master.gain.value = level(next.volume);
  if (!next.on) fadeAll();
}

const level = (volume: number) => (volume / 100) ** 1.5;

let ctx: AudioContext | undefined;
let master: GainNode | undefined;
const buffers = new Map<Sound, AudioBuffer>();
const loading = new Map<Sound, Promise<void>>();
const scenes = new Set<() => void>();
let playing = 0;
let rest: ReturnType<typeof setTimeout> | undefined;

/** An idle context is suspended, so that it holds no device and takes no processor. */
function idle(after: number): void {
  clearTimeout(rest);
  rest = setTimeout(() => { if (!playing) void ctx?.suspend().catch(() => {}); }, after);
}

function context(): AudioContext {
  if (ctx) return ctx;
  const made = new AudioContext();
  master = made.createGain();
  master.gain.value = level(soundPrefs().volume);
  // A limiter with no delay: straight up to 0.8, then bent so that sounds on top of each other never clip.
  const bend = made.createWaveShaper();
  bend.curve = Float32Array.from({ length: 2049 }, (_, i) => {
    const x = i / 1024 - 1, a = Math.abs(x);
    return a <= 0.8 ? x : Math.sign(x) * (0.8 + 0.18 * Math.tanh((a - 0.8) / 0.18));
  });
  master.connect(bend).connect(made.destination);
  return (ctx = made);
}

const load = (audio: AudioContext, name: Sound) => loading.get(name) ?? loading.set(name, fetch(`/sounds/${name}.ogg`)
  .then(r => r.arrayBuffer())
  .then(data => audio.decodeAudioData(data))
  .then(buffer => void buffers.set(name, buffer))
  .catch(() => void loading.delete(name))).get(name)!;

/** Wakes the context and decodes what is about to be played; a second at most, then the show goes on. */
export async function prepare(...names: Sound[]): Promise<void> {
  if (!soundPrefs().on) return;
  try {
    const audio = context();
    idle(5000);
    await Promise.race([
      Promise.all([audio.resume(), ...names.map(n => load(audio, n))]),
      new Promise(ok => setTimeout(ok, 1000)),
    ]);
  } catch { /* silence */ }
}

/** The sounds of one window: started together with its animations, faded out together with it. */
export function voices() {
  let bus: GainNode | undefined;
  const sources = new Set<AudioBufferSourceNode>();
  const fade = () => {
    if (!ctx || !bus) return;
    const now = ctx.currentTime;
    bus.gain.setValueAtTime(1, now);
    bus.gain.linearRampToValueAtTime(0, now + 0.12);
    for (const s of sources) s.stop(now + 0.13);
    sources.clear();
    bus = undefined;
    scenes.delete(fade);
  };
  /** Starts `name` `at` seconds from now; only what is ready plays, nothing arrives late. */
  const play = (name: Sound, { at = 0, rate = 1, gain = 1 } = {}) => {
    const buffer = buffers.get(name);
    if (!buffer || !ctx || ctx.state !== 'running' || document.hidden || !soundPrefs().on) return;
    try {
      if (!bus) { bus = ctx.createGain(); bus.connect(master!); scenes.add(fade); }
      const source = ctx.createBufferSource();
      const volume = ctx.createGain();
      source.buffer = buffer;
      source.playbackRate.value = rate;
      volume.gain.value = gain;
      source.connect(volume).connect(bus);
      source.onended = () => { sources.delete(source); playing--; idle(400); };
      sources.add(source);
      playing++;
      source.start(ctx.currentTime + at);
    } catch { /* silence */ }
  };
  return { play, fade };
}

const fadeAll = () => { for (const fade of [...scenes]) fade(); };
globalThis.document?.addEventListener('visibilitychange', () => { if (document.hidden) fadeAll(); });
