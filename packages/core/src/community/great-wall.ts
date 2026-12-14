import type { MonumentCell } from "./index.js";
import { WORLD } from "../world.js";
import { FILLED, hash, onWall, riseRot, Cells, island } from "./cells.js";

/**
 * The Great Wall: a wavy wall of grey brick along the crest of a long mountain ridge from (-158, -286) to (90, -345), its walkway stepping
 * with the hills between battlements, a watchtower every stretch, and a gate fortress with a red pavilion under a tiled roof at each end.
 * The ridge is solid earth and rock with pines, on a long island with a natural coastline. Inside (D168, 2026-12-15): the wall is rammed solid,
 * as it was, but every watchtower holds a guard room on the walkway, which passes through it, with a stair to a hatch in the roof, barrels,
 * crates and a lantern; each gate fortress holds a hall on stone columns over a gate passage that runs right through the wall, lit by
 * lanterns, with a cutting through the hill to each of its mouths.
 */
export function greatWall(): MonumentCell[] {
  const c = new Cells();
  const A = [-158, -286] as const;
  const B = [90, -345] as const;
  const len = Math.hypot(B[0] - A[0], B[1] - A[1]);
  const nx = -(B[1] - A[1]) / len;
  const nz = (B[0] - A[0]) / len;
  // the centre line: a wave across the straight line, calm at both ends
  const N = 800;
  const line: Array<{ x: number; z: number; s: number; at: number }> = [];
  let at = 0;
  for (let i = 0; i <= N; i++) {
    const s = i / N;
    const w = 13 * Math.sin(Math.PI * s) * Math.sin(2 * Math.PI * 2.3 * s + 0.6);
    const x = A[0] + (B[0] - A[0]) * s + nx * w;
    const z = A[1] + (B[1] - A[1]) * s + nz * w;
    if (i > 0) at += Math.hypot(x - line[i - 1]!.x, z - line[i - 1]!.z);
    line.push({ x, z, s, at });
  }
  const ridge = (s: number) => Math.round(3 + 13 * Math.sin(Math.PI * s) ** 0.6 * (0.55 + 0.45 * Math.sin(2 * Math.PI * 1.7 * s + 1.2)));
  const width = (s: number) => 8 + 5 * Math.sin(Math.PI * s);
  // the line runs west to east, so only the samples within reach in x are looked at (the run computes this on a cold start)
  const near = (x: number, z: number) => {
    let best = line[0]!;
    let d = Infinity;
    let lo = 0;
    let hi = line.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (line[mid]!.x < x - 20) lo = mid + 1;
      else hi = mid;
    }
    for (let i = lo; i < line.length && line[i]!.x <= x + 20; i++) {
      const p = line[i]!;
      const e = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (e < d) (d = e), (best = p);
    }
    return { p: best, d: Math.sqrt(d) };
  };
  const wall = 2.5;
  for (let x = Math.min(A[0], B[0]) - 16; x <= Math.max(A[0], B[0]) + 16; x++)
    for (let z = Math.min(A[1], B[1]) - 30; z <= Math.max(A[1], B[1]) + 30; z++) {
      const { p, d } = near(x, z);
      const W = width(p.s) + 1.6 * Math.sin(x * 0.31 + z * 0.17) + 1.1 * Math.sin(x * 0.13 - z * 0.41);
      if (d > W) continue;
      const n = hash(x, z, 51);
      const inland = W - d;
      const H = ridge(p.s);
      // the hillside: highest at the crest, falling to the shore
      const h = inland < 2 ? 0 : Math.max(0, Math.round(H * Math.max(0, 1 - (d / W) ** 2)));
      c.put(x, 0, z, inland < 2 ? "sand" : h === 0 ? (n < 0.3 ? "meadow" : "grass") : "stone");
      for (let y = 1; y <= h; y++) c.put(x, y, z, y < h - 1 ? "stone" : y === h ? (h > 11 ? (n < 0.5 ? "rocky_ground" : "stone") : n < 0.2 ? "dry_grass" : "grass") : "dirt");
      if (d <= wall) {
        // the wall: brick faces, a paved walkway five above the crest, battlements on both edges
        const top = H + 5;
        for (let y = h + 1; y < top; y++) c.put(x, y, z, d > wall - 1 ? "stone_bricks" : "stone");
        for (let y = 1; y <= h; y++) if (d > wall - 1) c.put(x, y, z, "stone_bricks");
        c.put(x, top, z, d > wall - 1 ? "stone_bricks" : "cobble_pavers");
        if (d > wall - 1) c.put(x, top + 1, z, "battlement");
      } else if (h > 0 && h < 13 && n < 0.035) c.put(x, h + 1, z, n < 0.012 ? "cherry_tree" : "pine_tree");
      else if (h > 0 && h < 12 && n < 0.06) c.put(x, h + 1, z, n < 0.045 ? (n < 0.04 ? "flowers_red" : "flowers_yellow") : "bush");
      else if (h >= 11 && n < 0.07) c.put(x, h + 1, z, "boulder");
    }
  // watchtowers along the wall, and a gate fortress with a red pavilion at each end
  const tower = (px: number, pz: number, s: number, r: number, high: number, pavilion: boolean) => {
    const base = ridge(s) + 5;
    const top = base + high;
    // the door the walkway passes through, in the faces the wall's line crosses
    const walkway = (x: number, z: number) => near(x, z).d <= 1.5;
    for (let x = px - r; x <= px + r; x++)
      for (let z = pz - r; z <= pz + r; z++) {
        const edge = Math.abs(x - px) === r || Math.abs(z - pz) === r;
        if (!c.has(x, 0, z)) c.put(x, 0, z, "stone");
        for (let y = 1; y <= top; y++) {
          // the guard room: from the walkway's level up to the roof, with a plank floor
          // (the wall's own walkway and battlements, drawn before, give way to the room and its doors)
          if ((!edge && y > base && y < top) || (edge && walkway(x, z) && y > base && y <= base + 2)) {
            c.remove(x, y, z);
            continue;
          }
          c.put(x, y, z, edge && y > base && y % 4 === 2 && (x + z) % 3 === 0 ? "window_wood" : edge ? "stone_bricks" : y === base ? "oak_planks" : "stone");
        }
        if (edge) c.put(x, top + 1, z, "battlement_dark");
        else c.put(x, top, z, "cobble_pavers");
      }
    // a stair up the north wall of the room through a hatch to the roof, barrels and crates in the corners, a lantern
    const sx = px - (r - 1);
    const sz = pz - (r - 1);
    for (let i = 0; i < high; i++) c.put(sx + i, base + 1 + i, sz, "stairs_stone", riseRot(1, 0));
    c.remove(sx + high - 2, top, sz);
    for (const [dx, dz, type] of [[r - 1, r - 1, "barrel"], [-(r - 1), r - 1, "wooden_crate"], [r - 1, -(r - 1) + 1, "barrel"]] as const)
      if (!c.has(px + dx, base + 1, pz + dz)) c.put(px + dx, base + 1, pz + dz, type);
    if (!c.has(px, base + 3, pz + r - 1)) c.put(px, base + 3, pz + r - 1, "wall_lantern", onWall(0, 1));
    if (pavilion) {
      // the gate fortress: a hall on stone columns, and a gate passage under it right through the wall
      for (let x = px - r + 2; x <= px + r - 2; x += 3)
        for (let z = pz - r + 3; z <= pz + r - 2; z += 3) if (Math.abs(x - px) > 1 || Math.abs(z - pz) > 1) for (let y = base + 1; y < top; y++) c.put(x, y, z, "column_stone");
      const [gx, gz] = Math.abs(nz) > Math.abs(nx) ? [0, 1] : [1, 0];
      for (let i = -r - 3; i <= r + 3; i++)
        for (let j = -1; j <= 1; j++) {
          const x = px + gx * i + gz * j;
          const z = pz + gz * i + gx * j;
          // the cutting through the hill on both sides of the fortress, then the passage, an arch over each mouth
          for (let y = 1; y <= (Math.abs(i) > r ? WORLD.maxY : 4); y++) c.remove(x, y, z);
          if (Math.abs(i) === r) c.put(x, 4, z, "arch_stone", gx);
          if (Math.abs(i) < r && j !== 0 && Math.abs(i) % 3 === 1) c.put(x, 3, z, "wall_lantern", onWall(gz * j, gx * j));
        }
    }
    // red banners on the four faces, torches in the corners of the roof
    for (const [ox, oz] of [[0, -1], [0, 1], [-1, 0], [1, 0]] as const) {
      const bx = px + ox * (r + 1);
      const bz = pz + oz * (r + 1);
      if (!c.has(bx, top - 1, bz) && !c.has(bx, top - 2, bz)) c.put(bx, top - 1, bz, "banner_red", riseRot(-ox, -oz));
    }
    if (!pavilion) for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) if (c.has(px + dx * (r - 1), top, pz + dz * (r - 1))) c.put(px + dx * (r - 1), top, pz + dz * (r - 1), "torch");
    if (!pavilion) return;
    const q = r - 2;
    for (const [dx, dz] of [[-q, -q], [q, -q], [-q, q], [q, q]] as const) for (let y = top; y <= top + 4; y++) c.put(px + dx, y, pz + dz, "barn_red_wood");
    for (let x = px - q - 1; x <= px + q + 1; x++)
      for (let z = pz - q - 1; z <= pz + q + 1; z++) {
        c.put(x, top + 5, z, "roof_tiles");
        if (Math.abs(x - px) <= q - 1 && Math.abs(z - pz) <= q - 1) c.put(x, top + 6, z, "roof_tiles");
        if (Math.abs(x - px) <= q - 3 && Math.abs(z - pz) <= q - 3) c.put(x, top + 7, z, "roof_tiles");
      }
    c.put(px, top + 8, pz, "spire_red");
    c.put(px, top, pz, "great_bell");
  };
  const step = 24;
  for (let k = step; k < at - step / 2; k += step) {
    const p = line.find((q) => q.at >= k)!;
    tower(Math.round(p.x), Math.round(p.z), p.s, 3, 5, false);
  }
  tower(A[0] + 2, A[1], 0.01, 6, 6, true);
  tower(B[0] - 2, B[1], 0.99, 6, 6, true);
  FILLED.great_wall = c.fillEnclosed(() => "stone");
  return c.list(Math.round((A[0] + B[0]) / 2), Math.round((A[1] + B[1]) / 2));
}
