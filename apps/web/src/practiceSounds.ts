/** the three sounds of Key Builder: a soft key sound, a wrong key and the end of a lesson (public/sounds, see CREDITS.txt) */
type Sound = "shoot" | "incorrect" | "complete";

const VOLUME: Record<Sound, number> = { incorrect: 0.175, complete: 0.175, shoot: 0.12 };

/**
 * A sound belongs to the moment of its key. One that cannot be played then is dropped, never kept for later: after the page has stalled,
 * the keys pressed meanwhile must not be replayed as a trail of sounds.
 */
export const MAX_LATE_MS = 120;
/** the same sound is not started again sooner than this (a fast typist presses a key about every 60 ms) */
export const MIN_GAP_MS = 30;
/** a sound file that failed to load is not asked for again sooner than this */
export const RETRY_MS = 3000;

const lastStart = new Map<Sound | "slip", number>();

/** whether a sound asked for at `now` for a key pressed at `pressedAt` may start; a "yes" counts as a start */
export function admitSound(kind: Sound | "slip", now: number, pressedAt: number = now): boolean {
  if (now - pressedAt > MAX_LATE_MS) return false;
  if (now - (lastStart.get(kind) ?? -Infinity) < MIN_GAP_MS) return false;
  lastStart.set(kind, now);
  return true;
}

// One shared AudioContext and decoded buffers: a new <audio> element per keystroke piles up while typing fast,
// and the browser then stalls all sounds for a few seconds.
let ctx: AudioContext | null | undefined;
const buffers = new Map<Sound, Promise<AudioBuffer | null>>();

export function sharedAudioContext(): AudioContext | null {
  if (ctx === undefined) {
    try { ctx = new AudioContext(); } catch { ctx = null; }
  }
  return ctx;
}

/** one soft note: a quick rise to `volume`, then it fades out over `length` seconds */
function playNote(c: AudioContext, frequency: number, time: number, volume: number, length: number): void {
  const note = c.createOscillator();
  const gain = c.createGain();
  note.frequency.value = frequency;
  gain.gain.setValueAtTime(0, time);
  gain.gain.linearRampToValueAtTime(volume, time + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, time + length - 0.005);
  note.connect(gain).connect(c.destination);
  note.start(time);
  note.stop(time + length);
}

/** as loud to the ear as the other sounds: between a wrong key and the end of a lesson (A-weighted) */
const SLIP_VOLUME = 0.18;
/** The right key with the wrong Shift: two short soft notes going up, nothing like the dry click of a wrong key. */
export function playSlip(enabled: boolean, pressedAt: number): void {
  const asked = performance.now();
  if (!enabled || !admitSound("slip", asked, pressedAt)) return;
  const c = sharedAudioContext();
  if (!c) return;
  const ready = c.state === "running" ? Promise.resolve() : c.resume();
  void ready.then(() => {
    if (c.state !== "running" || performance.now() - asked > MAX_LATE_MS) return;
    playNote(c, 440, c.currentTime, SLIP_VOLUME, 0.07);
    playNote(c, 660, c.currentTime + 0.06, SLIP_VOLUME, 0.09);
  }).catch(() => {});
}

/** A quiet two-note answer on a deliberate tap, sharing the app's audio context. */
export function playGreeting(voice: number, enabled: Promise<boolean>): void {
  const c = sharedAudioContext();
  if (!c) return;
  const asked = performance.now();
  void Promise.all([enabled, c.resume()]).then(([on]) => {
    if (!on || c.state !== "running" || performance.now() - asked > 500) return;
    const start = c.currentTime;
    for (const i of [0, 1]) playNote(c, 330 * 2 ** ((voice % 10 + i * (voice % 2 ? 5 : 3)) / 12), start + i * 0.105, 0.035, 0.15);
  }).catch(() => {});
}

function buffer(c: AudioContext, kind: Sound): Promise<AudioBuffer | null> {
  let p = buffers.get(kind);
  if (!p) {
    p = fetch(`/sounds/${kind}.wav`).then((r) => r.arrayBuffer()).then((d) => c.decodeAudioData(d)).catch(() => {
      // a file that did not load once (a busy computer, a lost connection) is asked for again later, not given up for the whole visit
      setTimeout(() => buffers.delete(kind), RETRY_MS);
      return null;
    });
    buffers.set(kind, p);
  }
  return p;
}

/**
 * Sound is optional: browser autoplay restrictions or disabled audio must never interrupt practice. `pressedAt` is the time of the key
 * event (performance.now() scale), so a key that waited in the queue of a stalled page stays silent.
 */
export function playSound(kind: Sound, enabled = true, volume?: number, pressedAt?: number): void {
  if (!enabled) return;
  const asked = performance.now();
  if (!admitSound(kind, asked, pressedAt ?? asked)) return;
  const gainValue = volume ?? VOLUME[kind];
  try {
    const c = sharedAudioContext();
    if (c) {
      // a source started in a stopped context waits and then sounds together with all the others: it is only started in a running one
      const ready = c.state === "running" ? Promise.resolve() : c.resume();
      void Promise.all([buffer(c, kind), ready]).then(([b]) => {
        if (!b || c.state !== "running" || performance.now() - asked > MAX_LATE_MS) return;
        const src = c.createBufferSource();
        const gain = c.createGain();
        gain.gain.value = gainValue;
        src.buffer = b;
        src.connect(gain).connect(c.destination);
        src.start();
      }).catch(() => {});
      return;
    }
    const audio = new Audio(`/sounds/${kind}.wav`);
    audio.volume = gainValue;
    void audio.play().catch(() => {});
  } catch {
    // practice still works if audio is unavailable
  }
}
