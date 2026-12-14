import type { MonumentCell } from "./index.js";
import { FILLED, hash, Cells, island } from "./cells.js";

/**
 * The Colossus of Rhodes: a bronze sun god about 50 blocks tall, a radiant golden crown, a torch raised in his right hand, a spear in his left, astride the mouth
 * of a walled harbour, each foot on a marble pedestal at the end of a mole. Around the basin: quays with piers and ships, a town of white
 * houses under tiled roofs and the temple of Helios, on an island with a natural coastline. Inside (D168, 2026-12-15): the statue is a bronze
 * shell on an iron frame, as the ancients built it, entered by a doorway in each pedestal and a shaft up each leg; the temple's cella holds a
 * golden Helios behind its open door; the houses are rooms behind their doors.
 */
export function colossus(): MonumentCell[] {
  const c = new Cells();
  const cx = 58;
  const hz = 200; // the centre of the harbour basin
  const shore = island(c, cx, 181, 25, 5.3, 1.75, (inland, n) => (inland < 2.5 ? "sand" : n < 0.2 ? "dry_grass" : n < 0.28 ? "meadow" : "grass"));
  const inE = (x: number, z: number, a: number, b: number) => ((x - cx) / a) ** 2 + ((z - hz) / b) ** 2 <= 1;
  const basin = (x: number, z: number) => inE(x, z, 26, 18);
  const mouth = (x: number, z: number) => Math.abs(x - cx) < 6 && z > hz;
  // the moles: a ring of stone round the basin, open to the sea in the south, with a parapet on the outer edge
  for (let x = cx - 37; x <= cx + 37; x++)
    for (let z = hz - 28; z <= hz + 28; z++) {
      if (!inE(x, z, 36, 27) || basin(x, z) || mouth(x, z)) continue;
      if (!c.has(x, 0, z) || z > hz - 6) {
        c.put(x, 0, z, "stone");
        if (!inE(x, z, 34, 25)) {
          c.put(x, 1, z, "stone_bricks");
          if ((x + z) % 2 === 0) c.put(x, 2, z, "battlement");
        } else c.put(x, 1, z, "cobble_pavers");
      }
    }
  for (let x = cx - 27; x <= cx + 27; x++) for (let z = hz - 19; z <= hz + 19; z++) if (basin(x, z)) for (let y = 0; y <= 2; y++) c.remove(x, y, z);
  // the quays round the basin on the island side
  for (let x = cx - 30; x <= cx + 30; x++)
    for (let z = hz - 22; z <= hz; z++) if (c.has(x, 0, z) && !c.has(x, 1, z) && inE(x, z, 29, 21)) c.put(x, 1, z, "cobble_pavers");
  // piers and ships in the basin
  for (const px of [-16, -7, 7, 16]) for (let z = hz - 18; z <= hz - 12; z++) if (basin(cx + px, z)) c.put(cx + px, 0, z, "oak_planks");
  for (const [dx, dz, type, rot] of [[-12, 0, "sailboat", 1], [11, -4, "sailboat", 3], [2, -8, "sailboat", 0], [-5, 9, "sailboat", 2], [7, 8, "rowboat", 1], [-19, -6, "rowboat", 0], [0, 32, "sailboat", 0]] as const)
    c.put(cx + dx, 0, hz + dz, type, rot);

  // the temple of Helios above the harbour: a marble stylobate, a peristyle, a solid cella, a gabled marble roof
  const tx = cx;
  const tz = 170;
  for (let x = tx - 8; x <= tx + 8; x++)
    for (let z = tz - 5; z <= tz + 5; z++) {
      for (let y = 1; y <= 2; y++) c.put(x, y, z, "marble");
      const edge = Math.abs(x - tx) === 7 || Math.abs(z - tz) === 4;
      const inner = Math.abs(x - tx) <= 5 && Math.abs(z - tz) <= 2;
      if (edge && Math.abs(x - tx) <= 7 && Math.abs(z - tz) <= 4 && (x + z) % 2 === 0) for (let y = 3; y <= 8; y++) c.put(x, y, z, "column_white");
      // the cella: marble walls round a hall, open to the harbour through its door
      const wall = Math.abs(x - tx) === 5 || Math.abs(z - tz) === 2;
      const doorway = z === tz + 2 && Math.abs(x - tx) <= 1;
      if (inner && wall) for (let y = 3; y <= 8; y++) if (!(doorway && y <= 6)) c.put(x, y, z, "marble");
      if (inner && !wall) c.put(x, 8, z, "marble");
      if (Math.abs(x - tx) <= 7 && Math.abs(z - tz) <= 4) c.put(x, 9, z, "marble");
      if (Math.abs(x - tx) <= 7 && Math.abs(z - tz) <= 2) c.put(x, 10, z, "marble");
      if (Math.abs(x - tx) <= 7 && Math.abs(z - tz) === 0) c.put(x, 11, z, "marble");
    }
  c.put(tx, 12, tz, "gold_block");
  // Helios in the cella, a torch at each side of him
  for (let y = 3; y <= 4; y++) c.put(tx, y, tz - 1, "gold_block");
  c.put(tx, 5, tz - 1, "dome_gold");
  for (const dx of [-3, 3]) c.put(tx + dx, 3, tz - 1, "torch");

  // the empty rooms of the houses, behind their closed doors
  const rooms = new Set<string>();
  // the town: white and cream houses with tiled, stepped roofs, on the land away from the shore, the quays and the temple
  for (let hx = cx - 52; hx <= cx + 48; hx += 7)
    for (let hz0 = 152; hz0 <= 212; hz0 += 6) {
      const w = 4 + Math.floor(hash(hx, hz0, 41) * 3);
      const d = 4 + Math.floor(hash(hx, hz0, 42) * 2);
      const h = 3 + Math.floor(hash(hx, hz0, 43) * 3);
      if (hash(hx, hz0, 44) < 0.25) continue;
      let fits = true;
      for (let x = hx; x < hx + w && fits; x++)
        for (let z = hz0; z < hz0 + d && fits; z++)
          if (shore(x, z) < 3 || c.has(x, 1, z) || inE(x, z, 31, 23) || (Math.abs(x - tx) <= 11 && Math.abs(z - tz) <= 8)) fits = false;
      if (!fits) continue;
      const wall = hash(hx, hz0, 45) < 0.5 ? "plaster_white" : "plaster_cream";
      for (let x = hx; x < hx + w; x++)
        for (let z = hz0; z < hz0 + d; z++) {
          const side = x === hx || x === hx + w - 1 || z === hz0 || z === hz0 + d - 1;
          // a room behind the door, under a ceiling, with a barrel or a crate in its back corner
          if (!side) {
            for (let y = 1; y < h; y++) rooms.add(`${x},${y},${z}`);
            c.put(x, h, z, wall);
            if (x === hx + w - 2 && z === hz0 + 1) c.put(x, 1, z, hash(hx, hz0, 46) < 0.5 ? "barrel" : "wooden_crate");
          } else for (let y = 1; y <= h; y++) c.put(x, y, z, side && y === 2 && (x + z) % 3 === 0 ? "window_white" : side && y === 1 && x === hx + 1 && z === hz0 + d - 1 ? "door_wood" : wall);
          c.put(x, h + 1, z, "roof_tiles");
          if (x > hx && x < hx + w - 1 && z > hz0 && z < hz0 + d - 1) c.put(x, h + 2, z, "roof_tiles");
        }
    }
  // cypresses and olive-like oaks here and there
  for (let x = cx - 60; x <= cx + 60; x++)
    for (let z = 150; z <= 215; z++) if (c.has(x, 0, z) && !c.has(x, 1, z) && shore(x, z) > 3 && hash(x, z, 47) < 0.025) c.put(x, 1, z, hash(x, z, 48) < 0.6 ? "pine_tree" : "oak_tree");

  // the Colossus, facing the sea (+z), astride the mouth of the harbour
  const fz = hz + 22;
  for (const side of [-1, 1]) {
    const px = cx + side * 9;
    for (let x = px - 3; x <= px + 3; x++)
      for (let z = fz - 3; z <= fz + 3; z++) {
        c.put(x, 0, z, "stone");
        for (let y = 1; y <= 6; y++) c.put(x, y, z, y === 1 || y === 6 ? "stone_bricks" : "marble");
      }
    // a foot, a leg up to the hip
    for (let x = px - 1; x <= px + 1; x++) for (let z = fz - 1; z <= fz + 3; z++) c.put(x, 7, z, "copper");
    c.capsule([px, 8, fz], [cx + side * 2.5, 29, fz], 1.7, 2.6, "copper");
  }
  // the body: hips, a torso widening to broad shoulders, the neck and the head with its crown of golden rays
  c.ellipsoid(cx, 30, fz, 5, 3, 3.2, "copper");
  c.capsule([cx, 30, fz], [cx, 41, fz], 3.6, 4.4, "copper");
  c.capsule([cx - 5, 42, fz], [cx + 5, 42, fz], 2.4, 2.4, "copper");
  c.capsule([cx, 44, fz], [cx, 46, fz], 1.5, 1.5, "copper");
  c.ellipsoid(cx, 49, fz, 3, 3.4, 3, "copper");
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * 2 * Math.PI;
    c.capsule([cx + Math.cos(a) * 2.6, 51, fz + Math.sin(a) * 2.6], [cx + Math.cos(a) * 5, 53, fz + Math.sin(a) * 5], 0.8, 0.6, "gold_block");
  }
  // facing +z, his right hand is on -x: it raises the torch; the left holds the cloak at his side
  c.capsule([cx - 6, 42, fz], [cx - 9, 55, fz], 1.7, 1.3, "copper");
  for (let y = 56; y <= 57; y++) c.put(cx - 9, y, fz, "gold_block");
  c.put(cx - 9, 58, fz, "lighthouse_lamp");
  c.capsule([cx + 6, 42, fz], [cx + 10, 31, fz + 1], 1.6, 1.1, "copper");
  // a spear in the left hand: an iron shaft resting on the pedestal clear of the leg, a golden head, a slate point
  for (let y = 7; y <= 46; y++) c.put(cx + 11, y, fz + 1, "iron_block");
  for (let y = 47; y <= 48; y++) c.put(cx + 11, y, fz + 1, "gold_block");
  c.put(cx + 11, 49, fz + 1, "spire_slate");
  hollow(c, cx, fz);
  FILLED.colossus = c.fillEnclosed(() => "stone", (x, y, z) => rooms.has(`${x},${y},${z}`));
  // buoys marking the channel, an anchor, barrels, crates and torches on the quays, a fountain in the town, flowers, bushes and palms
  for (const [dx, dz] of [[-5, 30], [5, 30], [-5, 38], [5, 38]] as const) c.put(cx + dx, 0, hz + dz, "buoy");
  for (let x = cx - 40; x <= cx + 40; x++)
    for (let z = 150; z <= hz + 30; z++) {
      const y = c.top(x, z);
      if (y < 0) continue;
      const n = hash(x, z, 67);
      if (y === 1 && inE(x, z, 31, 23) && !inE(x, z, 26, 18)) {
        if (n < 0.03) c.dress(x, z, "barrel");
        else if (n < 0.055) c.dress(x, z, "wooden_crate");
        else if (n < 0.065) c.dress(x, z, "torch");
        else if (n < 0.07) c.dress(x, z, "anchor");
      } else if (y === 0 && shore(x, z) > 3) {
        if (n < 0.04) c.dress(x, z, n < 0.02 ? "flowers_red" : "flowers_yellow");
        else if (n < 0.06) c.dress(x, z, "bush");
      } else if (y === 0 && shore(x, z) > 0.5 && n < 0.05) c.dress(x, z, "palm_tree");
    }
  for (const [dx, dz] of [[-8, 5], [8, 5]] as const) c.dress(tx + dx, tz + dz, "torch");
  if (c.top(cx, 179) <= 1) c.dress(cx, 179, "fountain");
  return c.list(cx, hz);
}

/**
 * The statue's inside: every bronze cell with bronze all round it (corners too) is taken out, leaving a shell closed through its faces; an iron frame stands up the torso with
 * beams across it; each pedestal is a chamber with a doorway along its mole and a shaft from its ceiling up through the foot and the leg.
 */
function hollow(c: Cells, cx: number, fz: number): void {
  const bronze = (x: number, y: number, z: number) => c.typeAt(x, y, z) === "copper";
  const inside: Array<[number, number, number]> = [];
  for (let x = cx - 14; x <= cx + 14; x++)
    for (let y = 7; y <= 56; y++)
      for (let z = fz - 8; z <= fz + 8; z++)
        if (bronze(x, y, z) && [-1, 0, 1].every((i) => [-1, 0, 1].every((j) => [-1, 0, 1].every((k) => bronze(x + i, y + j, z + k))))) inside.push([x, y, z]);
  for (const [x, y, z] of inside) c.remove(x, y, z);
  for (const side of [-1, 1]) {
    const px = cx + side * 9;
    // the shaft: the cell nearest the leg's axis at every level, and the one below it so each step joins through a face
    let last = px;
    for (let y = 6; y <= 29; y++) {
      const ax = Math.round(px + ((cx + side * 2.5 - px) * Math.max(0, y - 8)) / 21);
      c.remove(ax, y, fz);
      if (ax !== last) c.remove(ax, y - 1, fz);
      last = ax;
    }
    // the chamber in the pedestal and its doorway, two high, on the outer face
    for (let x = px - 2; x <= px + 2; x++) for (let z = fz - 2; z <= fz + 2; z++) for (let y = 2; y <= 5; y++) c.remove(x, y, z);
    for (let y = 2; y <= 3; y++) c.remove(px + side * 3, y, fz);
  }
  // the iron frame: a post up the middle of the body, beams across the chest and the hips
  for (let y = 28; y <= 47; y++) if (!c.has(cx, y, fz)) c.put(cx, y, fz, "iron_lattice");
  for (const y of [31, 36, 41])
    for (let x = cx - 6; x <= cx + 6; x++) {
      const shell = (dir: number) => [1, 2, 3, 4, 5, 6].some((i) => c.has(x + dir * i, y, fz));
      if (!c.has(x, y, fz) && shell(-1) && shell(1)) c.put(x, y, fz, "iron_lattice");
    }
}
