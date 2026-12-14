import type { MonumentCell } from "./index.js";
import { hash, riseRot, Cells, island } from "./cells.js";

/**
 * FROZEN (D168, 2026-12-15): the first design of Babel, drawn solid. Production built its land and its levels 1-3 from this list before the
 * tower got rooms, so babel.ts takes those levels from here unchanged (the queue places cells by their number in the list): never edit.
 *
 * The Tower of Babel: a round, stepped, solid tower of nine tiers rising to the build limit, a stair ramp winding up around every tier, rows of
 * windows, battlements on each terrace and a golden-domed temple on top, on its own island with a paved square around it.
 */
export function babelFirst(): MonumentCell[] {
  const c = new Cells();
  const cx = -177;
  const cz = -152;
  const shore = island(c, cx, cz, 40, 1.7);
  const tiers = 9;
  const h = 6;
  const radius = (k: number) => 27 - 2.4 * k;
  const ring = (d: number, outer: number, inner: number) => d <= outer && d > inner;
  const span = Math.ceil(radius(0)) + 4;
  for (let x = cx - span; x <= cx + span; x++)
    for (let z = cz - span; z <= cz + span; z++) {
      const d = Math.hypot(x - cx, z - cz);
      const th = Math.atan2(z - cz, x - cx);
      // the square around the foot of the tower
      if (d <= radius(0) + 3.5 && d > radius(0)) c.put(x, 1, z, hash(x, z, 9) < 0.5 ? "paving_grey" : "cobble_pavers");
      for (let k = 0; k < tiers; k++) {
        const r = radius(k);
        const y0 = k * h + 1;
        // the tier is solid masonry inside its wall
        if (d <= r - 1) for (let y = y0; y < y0 + h; y++) c.put(x, y, z, "stone");
        // the wall of the tier, with windows in its middle rows
        if (ring(d, r, r - 1)) {
          for (let y = y0; y < y0 + h; y++) {
            const window = (y - y0 === 2 || y - y0 === 3) && Math.round((th + Math.PI) * r) % 4 === 0;
            c.put(x, y, z, window ? "window_wood" : (y - y0) % 3 === 0 ? "stone_bricks" : k % 2 ? "limestone" : "sandstone");
          }
        }
        // the terrace on top of the tier (inside its wall, outside the next one) and its battlements on the outer edge
        if (k < tiers - 1 && d <= r - 1 && d > radius(k + 1)) c.put(x, y0 + h - 1, z, "sandstone");
        if (k < tiers - 1 && ring(d, r, r - 1) && hash(x, z, k) < 0.5) c.put(x, y0 + h, z, "battlement");
        // the ramp: one turn around the tier, from its foot to its terrace, on the terrace below (or the square)
        if (k > 0 || d > r) {
          const rr = r + 1;
          if (ring(d, rr + 0.5, rr - 0.5)) {
            const turn = (th + Math.PI) / (2 * Math.PI);
            const top = y0 + Math.min(h - 1, Math.floor(turn * h));
            const base = k === 0 ? 1 : y0 - 1;
            for (let y = base; y < top; y++) c.put(x, y, z, "stone_bricks");
            c.put(x, top, z, "stairs_sandstone", riseRot(-Math.sin(th), Math.cos(th)));
          }
        }
      }
    }
  // the temple on the roof: a marble floor, columns, a roof and a golden dome
  const top = tiers * h + 1;
  const roof = Math.ceil(radius(tiers - 1));
  for (let x = cx - roof; x <= cx + roof; x++)
    for (let z = cz - roof; z <= cz + roof; z++) {
      const d = Math.hypot(x - cx, z - cz);
      if (d <= radius(tiers - 1) - 1) c.put(x, top - 1, z, "marble");
      if (d <= 4.5 && d > 3.5 && (x + z) % 2 === 0) for (let y = top; y < top + 3; y++) c.put(x, y, z, "column_white");
      if (d <= 4.5) c.put(x, top + 3, z, "marble");
    }
  c.put(cx, top + 4, cz, "dome_gold");
  for (const [dx, dz] of [[3, 0], [-3, 0], [0, 3], [0, -3]] as const) c.put(cx + dx, top + 4, cz + dz, "spire_red");
  c.put(cx, top, cz, "great_bell");
  c.fillEnclosed(() => "stone");
  // the dressing: gardens of flowers and bushes on the terraces with a torch here and there, obelisks and torches round the square,
  // palms on the island
  for (let x = cx - span; x <= cx + span; x++)
    for (let z = cz - span; z <= cz + span; z++) {
      const d = Math.hypot(x - cx, z - cz);
      const th = Math.atan2(z - cz, x - cx);
      const n = hash(x, z, 61);
      for (let k = 0; k < tiers - 1; k++)
        if (d <= radius(k) - 1.5 && d > radius(k + 1) + 1.6) {
          if (n < 0.05) c.dress(x, z, "flowers_red");
          else if (n < 0.1) c.dress(x, z, "flowers_yellow");
          else if (n < 0.14) c.dress(x, z, "bush");
          else if (n < 0.16) c.dress(x, z, "torch");
        }
      if (d <= radius(0) + 3.5 && d > radius(0) + 2.5) {
        const step = Math.round(((th + Math.PI) * 16) / Math.PI);
        if (Math.abs(((th + Math.PI) * 16) / Math.PI - step) < 0.08) c.dress(x, z, step % 8 === 0 ? "obelisk" : "torch");
      }
    }
  for (let x = cx - 48; x <= cx + 48; x++)
    for (let z = cz - 48; z <= cz + 48; z++)
      if (c.top(x, z) === 0 && shore(x, z) > 3) {
        const n = hash(x, z, 62);
        if (n < 0.03) c.dress(x, z, "palm_tree");
        else if (n < 0.045) c.dress(x, z, "flowers_yellow");
      }
  return c.list(cx, cz);
}
