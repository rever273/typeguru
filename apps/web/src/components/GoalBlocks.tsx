import { useEffect, useState } from "react";

/** the longest row: with a longer goal a block stands for more minutes */
const LONGEST = 20;
/** full cubes of TypeWorld that stay apart when they are small (public/blocks) */
const CUBES = ["grass", "oak_planks", "red_brick", "gold_block", "lava", "neon_cyan", "color_purple", "color_pink", "color_green", "color_sky", "color_orange", "snow", "sandstone", "copper", "verdigris", "birch_log", "stone_bricks", "marble", "hay", "color_red", "color_yellow", "color_teal", "yellow_brick", "magma_rock"] as const;

/** how many blocks a goal has and how many stand after `done` seconds of `goal` minutes: a block comes when its whole time has passed */
export function goalBlocks(done: number, goal: number): { blocks: number; laid: number } {
  const blocks = Math.ceil(goal / Math.ceil(goal / LONGEST));
  return { blocks, laid: Math.floor(Math.min(1, Math.max(0, done / (goal * 60))) * blocks + 1e-9) };
}

/** the cubes of a day in the person's own order: a shuffle by a number, so the same number gives the same row */
export function cubesOf(seed: number, count: number): string[] {
  let state = seed >>> 0 || 1;
  const next = (below: number) => { state = (Math.imul(state, 48271) + 11) >>> 0; return (state >>> 8) % below; };
  const all: string[] = [...CUBES];
  for (let i = all.length - 1; i > 0; i--) { const j = next(i + 1); [all[i], all[j]] = [all[j]!, all[i]!]; }
  return all.slice(0, count);
}
/** a number of this browser's person and of the day: everybody has another row, and a new one every morning */
function seedOfToday(): number {
  let own = 1;
  try {
    own = Number(localStorage.getItem("tg_goal_blocks")) || Math.floor(Math.random() * 1e9) + 1;
    localStorage.setItem("tg_goal_blocks", String(own));
  } catch { /* unavailable: everybody has the same row */ }
  const now = new Date();
  return own + (now.getFullYear() * 372 + now.getMonth() * 31 + now.getDate()) * 7919;
}

/**
 * The row as it was last seen. A block drops onto its place once, the first time it is shown; a row that was already there (another page, a
 * reload) simply stands. While the time of the day is not known yet, the row seen last is shown.
 */
let seen: { goal: number; laid: number } | null = null;

/** The goal of the day as a row of places that fill with blocks. The places have one fixed size, whatever stands above them. */
export function GoalBlocks({ done, goal }: { done: number | null; goal: number }) {
  const { blocks, laid } = goalBlocks(done ?? 0, goal);
  const [cubes] = useState(() => cubesOf(seedOfToday(), LONGEST));
  const [before, setBefore] = useState(() => (seen?.goal === goal ? seen.laid : null));
  const known = done !== null;
  useEffect(() => {
    if (!known) return;
    seen = { goal, laid };
    // the first row of the visit is not news; what comes later drops, and stays when its animation is over
    if (before === null) return setBefore(laid);
    if (before === laid) return;
    const settled = window.setTimeout(() => setBefore(laid), 900);
    return () => window.clearTimeout(settled);
  }, [known, goal, laid, before]);
  const shown = known ? laid : (before ?? 0);
  return (
    <span className={`goal-blocks${shown >= blocks ? " done" : ""}`} aria-hidden="true">
      {Array.from({ length: blocks }, (_, i) => (
        <span key={i} className="goal-place">{i < shown && <img src={`/blocks/${cubes[i]}.webp`} alt="" className={before !== null && i >= before ? "new" : undefined} />}</span>
      ))}
    </span>
  );
}
