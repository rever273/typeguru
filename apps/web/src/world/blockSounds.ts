import { blockType } from "@typeguru/core";
import { sharedAudioContext } from "../practiceSounds";

export function placementSound(id: string) {
  const block = blockType(id);
  if (block?.cat === "unique" || block?.place === "indoor") return "special";
  if (block?.cat === "wood" || block?.faces[0]?.p === "planks") return "wood";
  if (block?.cat === "terrain" || block?.cat === "nature" || block?.cat === "winter") return "soft";
  return "solid";
}

// Start and end frequencies (Hz), duration (seconds), peak gain, onset delay (seconds).
type Tone = readonly [number, number, number, number, number];
const effects: Record<ReturnType<typeof placementSound> | "remove", readonly Tone[]> = {
  soft: [[155, 62, 0.14, 0.12, 0]],
  wood: [[410, 295, 0.11, 0.066, 0], [740, 580, 0.056, 0.026, 0.014]],
  solid: [[246, 103, 0.115, 0.105, 0], [1180, 560, 0.034, 0.028, 0]],
  remove: [[430, 108, 0.135, 0.065, 0], [212, 65, 0.105, 0.058, 0.056]],
  special: [[523, 523, 0.21, 0.05, 0], [784, 784, 0.26, 0.036, 0.072], [1046, 1046, 0.29, 0.024, 0.145]],
};

let last = -Infinity;

export function playBlockSound(effect: keyof typeof effects) {
  const now = performance.now();
  if (now - last < 55) return;
  const ctx = sharedAudioContext();
  if (!ctx) return;
  last = now;
  const play = () => {
    if (ctx.state !== "running" || performance.now() - now > 160) return;
    const start = ctx.currentTime;
    for (const [from, to, length, level, delay] of effects[effect]) {
      const time = start + delay;
      const source = ctx.createOscillator();
      const gain = ctx.createGain();
      source.type = effect === "special" ? "sine" : "triangle";
      source.frequency.setValueAtTime(from, time);
      source.frequency.exponentialRampToValueAtTime(to, time + length);
      gain.gain.setValueAtTime(0, time);
      gain.gain.linearRampToValueAtTime(level, time + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0001, time + length);
      source.connect(gain).connect(ctx.destination);
      source.start(time);
      source.stop(time + length);
    }
  };
  // A browser audio failure must never interrupt an edit or its undo timer.
  const ready = ctx.state === "running" ? Promise.resolve() : ctx.resume();
  void ready.then(play).catch(() => {});
}

/** A short local crowd clap, generated once per completion with no external sample. */
export function playDailyApplause() {
  const ctx = sharedAudioContext();
  if (!ctx || ctx.state !== "running") return;
  const sample = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const out = sample.getChannelData(0);
  for (let i = 0; i < 48; i++) {
    const start = Math.floor(Math.random() * out.length * 0.86);
    const level = 0.08 * (1 - start / out.length);
    for (let j = 0; j < ctx.sampleRate * 0.09; j++) {
      out[start + j] = out[start + j]! + (Math.random() * 2 - 1) * level * Math.exp(-j / (ctx.sampleRate * 0.021));
    }
  }
  const source = ctx.createBufferSource();
  source.buffer = sample;
  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.value = 1450;
  filter.Q.value = 0.65;
  source.connect(filter).connect(ctx.destination);
  source.start();
}
