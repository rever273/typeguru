import { sharedAudioContext } from "../practiceSounds";

/**
 * TypeWorld sounds: the places that sound when the view comes close (a fountain, the building site of the shared monument) and the
 * sounds of the pieces that answer a click, the horn of a passing car and the chime of a word typed at letter blocks. Short recorded
 * samples (CC0, apps/web/public/sounds/CREDITS.txt) are fetched once, when first needed; everything else is synthesised. Nothing plays
 * while the world's sound is off, and the loops stop (not just fall silent) when nothing near makes a sound.
 */

type Sample = "fountain" | "construction" | "traffic" | "door" | "chest" | "keys" | "splash" | "bubble" | "metal" | "crack" | "items";
const buffers = new Map<Sample, Promise<AudioBuffer | null>>();

function sample(ctx: AudioContext, name: Sample): Promise<AudioBuffer | null> {
  let p = buffers.get(name);
  if (!p) {
    p = fetch(`/sounds/world/${name}.mp3`)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then((b) => ctx.decodeAudioData(b))
      .catch(() => null);
    buffers.set(name, p);
  }
  return p;
}

// ---------- the sounds of places ----------

export type Ambient = "fountain" | "construction" | "traffic";
/** the loudest each place gets, right in front of it (2026-12-21: about half of what it was, and the page lets it grow only as the camera comes close, engine.soundLevels) */
const LOUDEST: Record<Ambient, number> = { fountain: 0.06, construction: 0.12, traffic: 0.055 };
/** 2026-12-21: how loud the sounds of life (birds, the cat, the sea, fireworks) are overall, whatever the recipe; the page's level only lowers it from there */
const LIFE_GAIN = 0.55;

export class WorldAmbience {
  private readonly loops = new Map<Ambient, { gain: GainNode; source?: AudioBufferSourceNode; stop?: ReturnType<typeof setTimeout> }>();

  /** `levels`: 0..1 for each place (0: none near); `enabled`: the world's sound is on and the page is seen */
  set(levels: Record<Ambient, number>, enabled: boolean): void {
    for (const name of Object.keys(LOUDEST) as Ambient[]) {
      const level = enabled ? Math.max(0, Math.min(1, levels[name])) * LOUDEST[name] : 0;
      const loop = this.loops.get(name);
      if (level < 0.004) {
        if (loop && !loop.stop) this.fadeOut(name);
        continue;
      }
      const ctx = sharedAudioContext();
      if (!ctx) return;
      // the browser lets sound start only after the player has clicked or typed on the page
      if (ctx.state !== "running") {
        void ctx.resume().catch(() => {});
        continue;
      }
      if (loop) {
        if (loop.stop) {
          clearTimeout(loop.stop);
          loop.stop = undefined;
        }
        loop.gain.gain.setTargetAtTime(level, ctx.currentTime, 0.35);
        continue;
      }
      const gain = ctx.createGain();
      gain.gain.value = 0;
      gain.connect(ctx.destination);
      const entry: { gain: GainNode; source?: AudioBufferSourceNode; stop?: ReturnType<typeof setTimeout> } = { gain };
      this.loops.set(name, entry);
      void sample(ctx, name).then((buffer) => {
        if (!buffer || this.loops.get(name) !== entry) return;
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.loop = true;
        source.connect(gain);
        // every loop starts at its own place, so two openings do not sound the same
        source.start(0, Math.random() * buffer.duration);
        entry.source = source;
        gain.gain.setTargetAtTime(level, ctx.currentTime, 0.5);
      });
    }
  }

  private fadeOut(name: Ambient): void {
    const loop = this.loops.get(name);
    const ctx = sharedAudioContext();
    if (!loop || !ctx) return;
    loop.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.3);
    loop.stop = setTimeout(() => this.end(name), 1600);
  }
  private end(name: Ambient): void {
    const loop = this.loops.get(name);
    if (!loop) return;
    this.loops.delete(name);
    if (loop.stop) clearTimeout(loop.stop);
    try { loop.source?.stop(); } catch { /* never started */ }
    loop.source?.disconnect();
    loop.gain.disconnect();
  }
  dispose(): void {
    for (const name of [...this.loops.keys()]) this.end(name);
  }
}

// ---------- the sounds of a click ----------

type Out = { ctx: AudioContext; t: number; out: AudioNode };

/** a note: an oscillator from `from` to `to` Hz, a quick rise and a fall over `len` seconds */
function tone({ ctx, t, out }: Out, from: number, len: number, level: number, o: { to?: number; type?: OscillatorType; delay?: number } = {}): void {
  const time = t + (o.delay ?? 0);
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = o.type ?? "sine";
  osc.frequency.setValueAtTime(from, time);
  if (o.to && o.to !== from) osc.frequency.exponentialRampToValueAtTime(o.to, time + len);
  gain.gain.setValueAtTime(0, time);
  gain.gain.linearRampToValueAtTime(level, time + Math.min(0.012, len / 4));
  gain.gain.exponentialRampToValueAtTime(0.0001, time + len);
  osc.connect(gain).connect(out);
  osc.start(time);
  osc.stop(time + len + 0.02);
}

let noiseBuffer: AudioBuffer | null = null;
/** filtered noise: a hiss, a whoosh, a crackle (`sweep`: the filter moves to this frequency) */
function noise({ ctx, t, out }: Out, filter: BiquadFilterType, freq: number, len: number, level: number, o: { delay?: number; q?: number; sweep?: number; attack?: number } = {}): void {
  if (!noiseBuffer || noiseBuffer.sampleRate !== ctx.sampleRate) {
    noiseBuffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuffer.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const time = t + (o.delay ?? 0);
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer;
  const f = ctx.createBiquadFilter();
  f.type = filter;
  f.frequency.setValueAtTime(freq, time);
  if (o.sweep) f.frequency.exponentialRampToValueAtTime(o.sweep, time + len);
  f.Q.value = o.q ?? 1;
  const gain = ctx.createGain();
  const attack = o.attack ?? 0.01;
  gain.gain.setValueAtTime(0, time);
  gain.gain.linearRampToValueAtTime(level, time + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + Math.max(len, attack + 0.02));
  src.connect(f).connect(gain).connect(out);
  src.start(time, Math.random());
  src.stop(time + len + 0.05);
}

/** a struck bell: a few inharmonic partials that ring out */
function bell(o: Out, base: number, len: number, level: number, delay = 0): void {
  const partials: [number, number][] = [[0.5, 0.5], [1, 1], [1.19, 0.45], [1.56, 0.35], [2, 0.3], [2.51, 0.18]];
  for (const [ratio, k] of partials) tone(o, base * ratio, len / (0.6 + ratio * 0.4), level * k, { delay });
}
function play(o: Out, name: Sample, level: number, { rate = 1, delay = 0 } = {}): void {
  void sample(o.ctx, name).then((buffer) => {
    if (!buffer) return;
    const src = o.ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate;
    const gain = o.ctx.createGain();
    gain.gain.value = level;
    src.connect(gain).connect(o.out);
    src.start(Math.max(o.ctx.currentTime, o.t + delay));
  });
}
const notes = (o: Out, freqs: number[], step: number, len: number, level: number, type: OscillatorType = "sine", delay = 0) =>
  freqs.forEach((f, i) => tone(o, f, len, level, { type, delay: delay + i * step }));
const crackle = (o: Out, count: number, span: number, level: number) => {
  for (let i = 0; i < count; i++) noise(o, "highpass", 1800 + Math.random() * 2500, 0.03 + Math.random() * 0.04, level * (0.4 + Math.random() * 0.6), { delay: Math.random() * span });
};
const sparkle = (o: Out, level: number, delay = 0) => notes(o, [1568, 2093, 2637, 3136], 0.06, 0.35, level, "sine", delay);
/** a car horn: two square notes a third apart through a soft filter, beeped twice */
function horn(o: Out, level: number): void {
  const f = o.ctx.createBiquadFilter();
  f.type = "lowpass";
  f.frequency.value = 1500;
  f.connect(o.out);
  const through = { ...o, out: f };
  for (const [at, len] of [[0, 0.16], [0.22, 0.32]] as const) for (const pitch of [392, 494]) tone(through, pitch, len, level, { type: "square", delay: at });
}

const C = 523.25, E = 659.25, G = 783.99;
const RECIPES: Record<string, (o: Out) => void> = {
  mailbox: (o) => play(o, "metal", 0.35),
  lamp: (o) => { tone(o, 2400, 0.03, 0.12, { type: "square" }); tone(o, 1600, 0.05, 0.1, { type: "square", delay: 0.05 }); },
  wallLamp: (o) => RECIPES.lamp!(o),
  bell: (o) => bell(o, 196, 3.2, 0.22),
  fountain: (o) => play(o, "splash", 0.45),
  door: (o) => play(o, "door", 0.55),
  beam: (o) => { tone(o, 110, 1.6, 0.16, { type: "sawtooth" }); tone(o, 165, 1.6, 0.08, { type: "sawtooth" }); },
  stars: (o) => sparkle(o, 0.07),
  rocket: (o) => noise(o, "bandpass", 300, 1.8, 0.35, { sweep: 2600, q: 0.8, attack: 0.3 }),
  globe: (o) => noise(o, "bandpass", 700, 0.8, 0.18, { sweep: 1400, attack: 0.15 }),
  clock: (o) => { for (let i = 0; i < 4; i++) tone(o, i % 2 ? 1500 : 2000, 0.025, 0.12, { type: "square", delay: i * 0.3 }); },
  chest: (o) => { play(o, "chest", 0.5); sparkle(o, 0.06, 0.35); },
  torch: (o) => crackle(o, 9, 1.2, 0.12),
  fireplace: (o) => { crackle(o, 14, 1.8, 0.14); noise(o, "lowpass", 400, 1.6, 0.06, { attack: 0.3 }); },
  snowman: (o) => notes(o, [G * 2, E * 2], 0.16, 0.5, 0.08),
  owl: (o) => { tone(o, 430, 0.28, 0.14, { to: 390 }); tone(o, 410, 0.42, 0.14, { to: 360, delay: 0.38 }); },
  robot: (o) => notes(o, [880, 660, 990, 1320], 0.09, 0.08, 0.06, "square"),
  egg: (o) => { play(o, "crack", 0.6); tone(o, 2600, 0.07, 0.08, { to: 3400, delay: 0.3 }); tone(o, 2800, 0.07, 0.08, { to: 3600, delay: 0.42 }); },
  typewriter: (o) => { for (let i = 0; i < 6; i++) noise(o, "bandpass", 3200, 0.03, 0.3, { delay: i * 0.11 + Math.random() * 0.03, q: 2 }); bell(o, 1760, 0.8, 0.06, 0.75); },
  gift: (o) => notes(o, [C, E, G, C * 2], 0.08, 0.4, 0.09, "triangle"),
  duck: (o) => { for (const at of [0, 0.22]) noise(o, "bandpass", 900, 0.14, 0.5, { delay: at, q: 6, sweep: 1300 }); },
  balloon: (o) => noise(o, "lowpass", 500, 1, 0.3, { attack: 0.15 }),
  mushroom: (o) => tone(o, 160, 0.4, 0.16, { to: 560 }),
  cactus: (o) => tone(o, 330, 0.7, 0.14, { type: "triangle", to: 300 }),
  manhole: (o) => play(o, "metal", 0.4, { rate: 0.7 }),
  hydrant: (o) => { play(o, "splash", 0.4, { rate: 0.8 }); noise(o, "highpass", 2500, 1.2, 0.06, { attack: 0.1 }); },
  scooter: (o) => { bell(o, 2400, 0.4, 0.05); bell(o, 2400, 0.4, 0.05, 0.16); },
  inkwell: (o) => play(o, "bubble", 0.4),
  streetClock: (o) => { bell(o, E, 1.4, 0.08); bell(o, C, 1.6, 0.08, 0.5); },
  phone: (o) => { for (let r = 0; r < 2; r++) for (let i = 0; i < 10; i++) tone(o, i % 2 ? 1250 : 1000, 0.05, 0.05, { type: "square", delay: r * 0.8 + i * 0.05 }); },
  vending: (o) => play(o, "items", 0.45),
  hourglass: (o) => noise(o, "highpass", 4500, 1.6, 0.05, { attack: 0.3 }),
  gramophone: (o) => notes(o, [392, 523.25, 659.25, 587.33, 523.25], 0.24, 0.5, 0.07, "triangle"),
  key: (o) => play(o, "keys", 0.5),
  genie: (o) => { tone(o, 400, 1.2, 0.08, { to: 1600 }); sparkle(o, 0.05, 0.6); },
  piano: (o) => notes(o, [C / 2, E / 2, G / 2, C, E], 0.12, 1.1, 0.08, "triangle"),
  carousel: (o) => notes(o, [G * 2, C * 2, E * 2, G * 2, E * 2, C * 2], 0.18, 0.4, 0.05),
  armillary: (o) => notes(o, [E * 2, G * 2, C * 4], 0.2, 0.9, 0.04),
  crown: (o) => notes(o, [C, E, G, C * 2], 0.1, 0.3, 0.06, "sawtooth"),
  ring: (o) => notes(o, [C * 4, G * 4], 0.1, 0.8, 0.04),
  crystal: (o) => { tone(o, 1760, 1.8, 0.06); tone(o, 2637, 1.6, 0.04, { delay: 0.05 }); tone(o, 3520, 1.2, 0.025, { delay: 0.1 }); },
  swing: (o) => { for (const at of [0, 0.9]) noise(o, "bandpass", 700, 0.35, 0.12, { delay: at, q: 8, sweep: 900, attack: 0.1 }); },
  well: (o) => { play(o, "splash", 0.35, { rate: 0.7, delay: 0.55 }); tone(o, 700, 0.3, 0.03, { to: 300 }); },
  tv: (o) => noise(o, "bandpass", 3000, 0.6, 0.12, { q: 0.5 }),
  honk: (o) => horn(o, 0.07),
  horn: (o) => horn(o, 0.07),
  bicycle: (o) => { bell(o, 2600, 0.45, 0.05); bell(o, 2600, 0.45, 0.05, 0.18); },
  birdhouse: (o) => { for (let i = 0; i < 3; i++) tone(o, 3000, 0.07, 0.06, { to: 4100, delay: i * 0.13 }); },
  guitar: (o) => notes(o, [164.8, 220, 293.7, 392, 493.9], 0.035, 1.2, 0.06, "triangle"),
  buoy: (o) => bell(o, 520, 1.8, 0.07),
  bed: (o) => notes(o, [G, E], 0.4, 0.8, 0.05),
  dish: (o) => notes(o, [1200, 1200, 1600], 0.12, 0.08, 0.05),
  cart: (o) => bell(o, 1320, 0.8, 0.06),
  chimney: (o) => noise(o, "lowpass", 300, 1.1, 0.2, { attack: 0.25 }),
  // time backwards: a reversed swell that cuts off sharply, and ticks that hurry and then slow down
  rewind: (o) => {
    // as long as the 24 hours take to wind back (interactions.ts, 5.5 s)
    noise(o, "bandpass", 700, 4.8, 0.2, { attack: 4.75, sweep: 3200, q: 0.7 });
    let at = 0.2;
    for (let i = 0; i < 40; i++) {
      tone(o, 2300, 0.02, 0.06, { type: "square", delay: at });
      at += 0.03 + 0.18 * Math.abs(i - 20) / 20;
    }
    tone(o, 1200, 0.9, 0.05, { to: 300, delay: 4.9 });
  },
  // the barrel's lid knocks, then a grumpy old "hmm?"
  diogenes: (o) => {
    play(o, "door", 0.35, { rate: 0.75 });
    const f = o.ctx.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.value = 520;
    f.Q.value = 2.5;
    f.connect(o.out);
    tone({ ...o, out: f }, 125, 0.55, 0.5, { type: "sawtooth", to: 150, delay: 0.85 });
  },
};

let lastClick = 0;
/** the sound of a reaction (a kind from interactions.ts, or "horn" for a moving car); false when it has none of its own */
export function playClickSound(kind: string): boolean {
  const recipe = RECIPES[kind];
  if (!recipe) return false;
  const now = performance.now();
  if (now - lastClick < 80) return true;
  lastClick = now;
  const ctx = sharedAudioContext();
  if (!ctx) return true;
  const go = () => {
    if (ctx.state !== "running") return;
    const out = ctx.createGain();
    out.gain.value = 1;
    out.connect(ctx.destination);
    recipe({ ctx, t: ctx.currentTime + 0.01, out });
    setTimeout(() => out.disconnect(), 7000);
  };
  void (ctx.state === "running" ? Promise.resolve() : ctx.resume()).then(go).catch(() => {});
  return true;
}

/** the chime of a word typed at letter blocks: a rising run, a note a letter */
export function playWordSound(length: number): void {
  const ctx = sharedAudioContext();
  if (!ctx || ctx.state !== "running") return;
  const out = ctx.createGain();
  out.connect(ctx.destination);
  const scale = [C, 587.33, E, G, 880, C * 2, 1174.7, E * 2, G * 2, 1760];
  const o = { ctx, t: ctx.currentTime + 0.01, out };
  notes(o, scale.slice(0, Math.max(3, Math.min(scale.length, length))), 0.07, 0.45, 0.07);
  sparkle(o, 0.04, Math.min(10, length) * 0.07);
  setTimeout(() => out.disconnect(), 4000);
}

// ---------- the sounds of life: birds, the cat, the sea, fireworks ----------

/** what the animals, visitors and celebrations of the world sound like (each module says where it happens with soundAt) */
export type WorldSound = "chirp" | "coo" | "squawk" | "meow" | "splash" | "whale" | "firework" | "croak" | "squeak" | "cricket" | "shipBell" | "ufo"
  // 2026-12-21: the answers to a click on a flock, the balloon's burner, the airship, the ship's horn and the saucer
  | "flutter" | "burner" | "engine" | "shipHorn" | "zip" | "kraken";

let sink: ((kind: WorldSound, x: number, z: number) => void) | null = null;
/** the page decides whether a sound at a place is heard and how loud (the world's sound, the camera's distance and zoom) */
export function setWorldSoundSink(f: typeof sink): void {
  sink = f;
}
/** a sound of life at a place of the world; nothing happens when nobody listens */
export function soundAt(kind: WorldSound, x: number, z: number): void {
  sink?.(kind, x, z);
}

/** a cat's meow: a buzzy voice through a mouth-like filter that rises and falls */
function meow({ ctx, t, out }: Out, level: number): void {
  const osc = ctx.createOscillator();
  const f = ctx.createBiquadFilter();
  const gain = ctx.createGain();
  osc.type = "sawtooth";
  const p = 0.9 + Math.random() * 0.25;
  osc.frequency.setValueAtTime(520 * p, t);
  osc.frequency.linearRampToValueAtTime(820 * p, t + 0.16);
  osc.frequency.exponentialRampToValueAtTime(430 * p, t + 0.55);
  f.type = "bandpass";
  f.Q.value = 3;
  f.frequency.setValueAtTime(900, t);
  f.frequency.linearRampToValueAtTime(1600, t + 0.18);
  f.frequency.exponentialRampToValueAtTime(700, t + 0.55);
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(level, t + 0.06);
  gain.gain.setValueAtTime(level, t + 0.35);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.6);
  osc.connect(f).connect(gain).connect(out);
  osc.start(t);
  osc.stop(t + 0.65);
}
/** a wobbling theremin note for the flying saucer */
function theremin({ ctx, t, out }: Out, level: number): void {
  const osc = ctx.createOscillator();
  const lfo = ctx.createOscillator();
  const depth = ctx.createGain();
  const gain = ctx.createGain();
  osc.frequency.setValueAtTime(520, t);
  osc.frequency.linearRampToValueAtTime(940, t + 0.9);
  osc.frequency.linearRampToValueAtTime(610, t + 2.2);
  lfo.frequency.value = 6.5;
  depth.gain.value = 40;
  lfo.connect(depth).connect(osc.frequency);
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(level, t + 0.3);
  gain.gain.setValueAtTime(level, t + 1.9);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 2.4);
  osc.connect(gain).connect(out);
  for (const o of [osc, lfo]) {
    o.start(t);
    o.stop(t + 2.5);
  }
}

/**
 * 2026-12-21: a splash of water that is soft and round (the recorded one was shrill, and pitched up it squealed): a low slap that
 * falls away, a body of water that settles, a veil of spray and a few small bubbles. `size`: 1 for a dolphin, more for a whale.
 */
function waterSplash(o: Out, size = 1): void {
  const j = 0.9 + Math.random() * 0.2;
  noise(o, "bandpass", 900 * j / size, 0.3, 0.55, { sweep: 260, q: 0.6, attack: 0.01 });
  noise(o, "lowpass", 1000 * j / Math.sqrt(size), 0.35 + 0.35 * size, 0.4, { sweep: 220, attack: 0.03 });
  noise(o, "bandpass", 2600 * j, 0.55, 0.07, { sweep: 1500, q: 0.8, attack: 0.04, delay: 0.02 });
  for (let i = 0; i < 3 + Math.floor(Math.random() * 3); i++)
    tone(o, 320 + Math.random() * 200, 0.08, 0.035, { to: 560 + Math.random() * 300, delay: 0.1 + i * 0.075 + Math.random() * 0.05 });
}

/** D230: something large growling quietly under water: a low, rough voice that opens and closes, a rumble below it and bubbles coming up */
function growl(o: Out, level: number): void {
  const { ctx, t, out } = o;
  const len = 2.7, p = 0.92 + Math.random() * 0.16;
  const mouth = ctx.createBiquadFilter();
  mouth.type = "lowpass";
  mouth.Q.value = 4;
  mouth.frequency.setValueAtTime(170, t);
  mouth.frequency.linearRampToValueAtTime(520, t + 0.9);
  mouth.frequency.linearRampToValueAtTime(330, t + 1.6);
  mouth.frequency.exponentialRampToValueAtTime(130, t + len);
  const voice = ctx.createGain();
  voice.gain.setValueAtTime(0, t);
  voice.gain.linearRampToValueAtTime(level, t + 0.55);
  voice.gain.setValueAtTime(level, t + 1.5);
  voice.gain.exponentialRampToValueAtTime(0.0001, t + len);
  // the roughness: the loudness trembles faster than one can follow, a little slower towards the end
  const rough = ctx.createGain();
  rough.gain.value = 0.55;
  const tremble = ctx.createOscillator();
  tremble.type = "triangle";
  tremble.frequency.setValueAtTime(31 * p, t);
  tremble.frequency.linearRampToValueAtTime(19 * p, t + len);
  const depth = ctx.createGain();
  depth.gain.value = 0.45;
  tremble.connect(depth).connect(rough.gain);
  mouth.connect(rough).connect(voice).connect(out);
  const sources: OscillatorNode[] = [tremble];
  for (const [ratio, k] of [[1, 0.6], [1.013, 0.5], [1.5, 0.22]] as const) {
    const osc = ctx.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(58 * p * ratio, t);
    osc.frequency.linearRampToValueAtTime(82 * p * ratio, t + 0.9);
    osc.frequency.exponentialRampToValueAtTime(46 * p * ratio, t + len);
    const gain = ctx.createGain();
    gain.gain.value = k;
    osc.connect(gain).connect(mouth);
    sources.push(osc);
  }
  for (const s of sources) {
    s.start(t);
    s.stop(t + len + 0.05);
  }
  noise(o, "lowpass", 260, len, level * 0.8, { sweep: 90, attack: 0.5 });
  for (let i = 0; i < 9; i++) tone(o, 150 + Math.random() * 130, 0.11, level * 0.22, { to: 330 + Math.random() * 260, delay: 0.5 + i * 0.27 + Math.random() * 0.15 });
}

const LIFE: Record<WorldSound, (o: Out) => void> = {
  chirp: (o) => {
    const n = 2 + Math.floor(Math.random() * 4);
    for (let i = 0; i < n; i++) {
      const f = 2600 + Math.random() * 1500;
      tone(o, f, 0.05 + Math.random() * 0.05, 0.05, { to: f * (1.15 + Math.random() * 0.3), delay: i * (0.07 + Math.random() * 0.08) });
    }
  },
  coo: (o) => { tone(o, 330, 0.2, 0.12, { to: 290 }); tone(o, 310, 0.38, 0.12, { to: 250, delay: 0.24 }); },
  squawk: (o) => { noise(o, "bandpass", 1900, 0.2, 0.5, { q: 5, sweep: 1200 }); tone(o, 900, 0.16, 0.05, { type: "square", to: 650 }); },
  meow: (o) => meow(o, 0.12),
  splash: (o) => waterSplash(o),
  whale: (o) => { tone(o, 170, 1.6, 0.16, { to: 120 }); tone(o, 255, 1.4, 0.05, { to: 180, delay: 0.1 }); const big = { ...o, t: o.t + 1.2 }; waterSplash(big, 2.4); },
  firework: (o) => { noise(o, "lowpass", 220, 0.9, 0.6, { sweep: 80 }); crackle(o, 16, 1.1, 0.12); },
  croak: (o) => { for (let i = 0; i < 4; i++) tone(o, 120, 0.05, 0.09, { type: "square", to: 95, delay: i * 0.065 }); },
  squeak: (o) => { tone(o, 3600, 0.06, 0.04, { to: 4300 }); tone(o, 3800, 0.05, 0.035, { to: 4500, delay: 0.1 }); },
  cricket: (o) => { for (let r = 0; r < 3; r++) for (let i = 0; i < 4; i++) tone(o, 4700, 0.018, 0.025, { type: "square", delay: r * 0.3 + i * 0.03 }); },
  shipBell: (o) => { bell(o, 880, 1.4, 0.07); bell(o, 880, 1.4, 0.07, 0.35); },
  ufo: (o) => theremin(o, 0.07),
  kraken: (o) => growl(o, 0.2),
  // wings beating in a hurry and a few startled calls
  flutter: (o) => {
    for (let i = 0; i < 9; i++) noise(o, "bandpass", 1300 + Math.random() * 500, 0.05, 0.22, { delay: i * 0.055 + Math.random() * 0.02, q: 1.5 });
    for (let i = 0; i < 3; i++) { const f = 3000 + Math.random() * 1200; tone(o, f, 0.07, 0.05, { to: f * 1.3, delay: 0.1 + i * 0.13 }); }
  },
  // the burner of a hot-air balloon: a roaring whoosh
  burner: (o) => { noise(o, "bandpass", 500, 1.1, 0.4, { sweep: 1100, attack: 0.15, q: 0.6 }); noise(o, "lowpass", 300, 1.1, 0.25, { attack: 0.1 }); },
  // a small airship's engine revving up
  engine: (o) => { tone(o, 85, 1.1, 0.12, { type: "sawtooth", to: 170 }); tone(o, 130, 1.1, 0.05, { type: "square", to: 260 }); noise(o, "lowpass", 700, 1.1, 0.12, { attack: 0.3 }); },
  // a ship's horn: two low notes through a soft filter, one long blast
  shipHorn: (o) => {
    const f = o.ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = 520;
    f.connect(o.out);
    const through = { ...o, out: f };
    for (const pitch of [98, 123]) tone(through, pitch, 1.1, 0.22, { type: "sawtooth" });
  },
  // the saucer darting off: a quick rising whistle and a sparkle
  zip: (o) => { tone(o, 400, 0.35, 0.08, { to: 2800 }); tone(o, 600, 0.3, 0.05, { to: 3600, delay: 0.05 }); sparkle(o, 0.04, 0.3); },
};
const lastLife = new Map<WorldSound, number>();

/** a sound of life at `level` (0..1: the page's measure of how near it is) */
export function playLifeSound(kind: WorldSound, level: number): void {
  if (level < 0.03) return;
  const now = performance.now();
  if (now - (lastLife.get(kind) ?? -Infinity) < 350) return;
  const ctx = sharedAudioContext();
  if (!ctx || ctx.state !== "running") return;
  lastLife.set(kind, now);
  const out = ctx.createGain();
  out.gain.value = Math.min(1, level) * LIFE_GAIN;
  out.connect(ctx.destination);
  LIFE[kind]({ ctx, t: ctx.currentTime + 0.01, out });
  setTimeout(() => out.disconnect(), 4000);
}
