/**
 * The explorer's notebook: what this browser has seen and done while looking around TypeWorld (animals, rare visitors, fireworks, the pieces
 * clicked, the words typed at letter blocks, the time spent and the way travelled). Kept in localStorage only: never sent, never part of
 * any result, and losing it loses nothing that matters. Writes are gathered and saved at most every few seconds and when the page hides.
 */

const KEY = "tg_world_explorer_v1";
const SAVE_MS = 4000;

/** what can be seen in the world, in the notebook's order (ground animals as groundLife names them) */
export const EXPLORER_ANIMALS = [
  "birds", "butterfly", "pigeon", "parrot", "cat", "dolphin", "whale",
  "hare", "mole", "mouse", "frog", "crab", "lizard", "snail", "worm", "bug", "ladybug", "ant", "grasshopper", "scorpion", "alien",
] as const;
export const EXPLORER_VISITORS = ["balloon", "airship", "ship", "ufo", "kraken", "van"] as const;
export const EXPLORER_FIREWORKS = ["small", "medium", "colorful"] as const;
export type ExplorerSight = (typeof EXPLORER_ANIMALS)[number] | (typeof EXPLORER_VISITORS)[number] | `firework_${(typeof EXPLORER_FIREWORKS)[number]}` | "celebration";

/** the speed and the price behind "blocks you could have built": 35 WPM (5 characters a word, one point a correct character), a 15-point block */
export const EXPLORER_WPM = 35;
export const EXPLORER_BLOCK_PRICE = 15;

export interface ExplorerLog {
  v: 1;
  /** when this browser first looked around (ms) */
  since: number;
  /** seconds spent looking at the world in a visible tab, while the player was there */
  seconds: number;
  /** cells the view travelled (jumps across the map left out) */
  distance: number;
  /** sightings by kind */
  seen: Record<string, number>;
  /** clicks by reaction kind ("horn": a moving car, "greet": a walker, "chest:0..2": the chest's surprises) */
  clicks: Record<string, number>;
  /** words typed at the letter blocks in view */
  words: Record<string, number>;
}

const counts = (v: unknown): Record<string, number> => {
  const out: Record<string, number> = {};
  if (!v || typeof v !== "object") return out;
  for (const [k, n] of Object.entries(v as Record<string, unknown>)) if (typeof n === "number" && Number.isFinite(n) && n > 0 && k.length <= 40) out[k] = Math.floor(n);
  return out;
};
const amount = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);

/** a stored notebook, or a new one when it is missing or unreadable */
export function parseExplorer(raw: string | null, now = Date.now()): ExplorerLog {
  let data: Record<string, unknown> = {};
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === "object" && (parsed as { v?: unknown }).v === 1) data = parsed as Record<string, unknown>;
  } catch { /* a broken record starts again */ }
  const since = amount(data.since);
  return { v: 1, since: since && since <= now ? since : now, seconds: amount(data.seconds), distance: amount(data.distance), seen: counts(data.seen), clicks: counts(data.clicks), words: counts(data.words) };
}

/** how many blocks the time spent here would have bought, typed at EXPLORER_WPM */
export function blocksFor(seconds: number): number {
  return Math.floor((seconds / 60) * EXPLORER_WPM * 5 / EXPLORER_BLOCK_PRICE);
}

export const sumOf = (r: Record<string, number>, keys?: readonly string[]): number => (keys ?? Object.keys(r)).reduce((a, k) => a + (r[k] ?? 0), 0);
export const kindsOf = (r: Record<string, number>, keys: readonly string[]): number => keys.filter((k) => (r[k] ?? 0) > 0).length;

let log: ExplorerLog | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let hooked = false;

function current(): ExplorerLog {
  if (!log) {
    let raw: string | null = null;
    try { raw = localStorage.getItem(KEY); } catch { /* storage unavailable: the notebook lives for this page only */ }
    log = parseExplorer(raw);
  }
  return log;
}
function save(): void {
  if (timer) clearTimeout(timer);
  timer = null;
  if (!log) return;
  try { localStorage.setItem(KEY, JSON.stringify(log)); } catch { /* full or blocked storage: nothing to do */ }
}
function changed(): void {
  if (!hooked && typeof window !== "undefined") {
    hooked = true;
    window.addEventListener("pagehide", save);
    document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && save());
  }
  timer ??= setTimeout(save, SAVE_MS);
}
const add = (r: Record<string, number>, k: string, n = 1) => (r[k] = (r[k] ?? 0) + n);

export const explorer = {
  see(kind: ExplorerSight): void {
    add(current().seen, kind);
    changed();
  },
  click(kind: string): void {
    add(current().clicks, kind);
    changed();
  },
  word(word: string): void {
    add(current().words, word);
    changed();
  },
  time(seconds: number): void {
    current().seconds += seconds;
    changed();
  },
  move(cells: number): void {
    current().distance += cells;
    changed();
  },
  read(): ExplorerLog {
    const l = current();
    return { ...l, seen: { ...l.seen }, clicks: { ...l.clicks }, words: { ...l.words } };
  },
};
