/**
 * The Sagrada Familia (D215, the sixth monument; second design, D220; approved, D221). Drawn after the basilica's own information booklets
 * 1, 4, 7 and 10 (plan, facade and tower drawings, measures). Heights: one block is 2.875 m, so the cross of the tower of Jesus Christ
 * (172.5 m) reaches the sky limit of 60. The plan is drawn a third larger (one block is about 2.15 m), so that the towers are thick enough to
 * taper: every tower is a parabola, hollow, with ribs and openings. The plan: a Latin cross of five naves, a transept of three, the apse with
 * seven chapels in the north, the cloister round it all with a domed building at each corner (two sacristies north, the baptistery and the
 * chapel of penance south), and eighteen towers: four bell towers on each facade (98 to 117 m), four evangelists (135 m) round Jesus Christ,
 * Mary (138 m) over the apse. The Nativity looks east, the Passion west, the Glory (the main door) south. Drawn round (0, 0), the crossing.
 */
import type { MonumentCell } from "./index.js";
import { Cells, FILLED, hash, riseRot } from "./cells.js";

/** half widths of the plan and its ends, in blocks */
const NAVE = 11; // the outer wall of the five naves
const ARM = 14; // the line of the towers at the two ends of the transept
const CROSS = 7; // half the crossing, and half the transept
const SOUTH = 26; // the line of the Glory towers
const APSE = -7; // the centre of the apse's half circle
/** heights in blocks */
const AISLE = 11;
const INNER = 13;
const VAULT = 17;
const ROOF = 22;

/** the stones: warm pale stone for the church, a darker weathered one for the old Nativity facade, a bare light one for the Passion */
const STONE = "travertine";
const PALE = "limestone";
const OLD = "stone_masonry";
const SHADE = "iron_block";
const WHITE = "color_white";

const COOL = ["color_blue", "color_teal", "color_cyan", "color_green"];
const WARM = ["color_red", "color_orange", "color_yellow", "color_orange"];
/** coloured glass: blue and green to the east, red and orange to the west, as in the church */
const glass = (east: boolean, y: number): string => (east ? COOL : WARM)[(y >> 1) % 4]!;

type Skin = (dx: number, y: number, dz: number) => string | null;

export function sagrada(): MonumentCell[] {
  const c = new Cells();
  ground(c);
  nave(c);
  transept(c);
  apse(c);
  crossing(c);
  cloister(c);
  sacristy(c, -16, -21, true);
  sacristy(c, 16, -21, false);
  sacristy(c, -16, 26, false);
  sacristy(c, 16, 26, true);
  assumption(c);
  nativity(c);
  passion(c);
  glory(c);
  towers(c);
  parks(c);
  FILLED.sagrada_familia = c.fillEnclosed(() => STONE);
  return c.list(0, 0);
}

/** the island: paving round the church, grass for the two parks, a sandy shore */
function ground(c: Cells): void {
  for (let x = -30; x <= 30; x++)
    for (let z = -32; z <= 40; z++) {
      const d = (Math.abs(x) / 29.5) ** 6 + (Math.abs(z - 4) / 35.5) ** 6 + (hash(x, z, 6) - 0.5) * 0.08;
      if (d > 1) continue;
      const park = Math.abs(x) > 23 && z > -20 && z < 28;
      c.put(x, 0, z, d > 0.76 ? "sand" : park ? (hash(x, z, 7) < 0.2 ? "meadow" : "grass") : "gravel");
    }
}

// ---------- towers ----------

/**
 * A hollow tower of round section: at every level the ring of the disc of radius r(y). A ring stepping in is carried by the level under it,
 * so the wall stays in one piece. `skin` gives the block of a wall cell, or null for an opening.
 */
function shell(c: Cells, cx: number, cz: number, y0: number, y1: number, r: (y: number) => number, skin: Skin): void {
  const inside = (x: number, z: number, rad: number) => x * x + z * z <= rad * rad + 0.3;
  const ring = (x: number, z: number, y: number): boolean => {
    if (y > y1) return false;
    const rad = r(y);
    if (!inside(x, z, rad)) return false;
    return rad < 1.6 || !inside(x + 1, z, rad) || !inside(x - 1, z, rad) || !inside(x, z + 1, rad) || !inside(x, z - 1, rad);
  };
  for (let y = y0; y <= y1; y++) {
    const rad = Math.ceil(r(y)) + 1;
    for (let x = -rad; x <= rad; x++)
      for (let z = -rad; z <= rad; z++) {
        const here = ring(x, z, y);
        // the foot of a narrower ring above
        const carries = !here && inside(x, z, r(y)) && ring(x, z, y + 1);
        if (!here && !carries) continue;
        const type = skin(x, y, z);
        if (type) c.put(cx + x, y, cz + z, type);
        else if (carries) c.put(cx + x, y, cz + z, STONE);
      }
  }
}

/** a parabola from `base` at y0 to `tip` at y1 */
const taper = (y0: number, y1: number, base: number, tip: number) => (y: number): number => {
  const t = Math.max(0, Math.min(1, (y - y0) / (y1 - y0)));
  return base - (base - tip) * t * t * 0.55 - (base - tip) * t * 0.45;
};

/**
 * A bell tower: ribs with louvred openings between them, drawn in to a point, then the pinnacle of the apostle: a slender white shaft with
 * a red knot, and the bishop's disc with the white balls round it. `face` is the axis the disc is seen along
 */
function bellTower(c: Cells, cx: number, cz: number, h: number, stone: string, face: "x" | "z", solidTo: number, turn: number): void {
  const top = h - 8;
  shell(c, cx, cz, 1, top, taper(solidTo - 4, top + 1, 2.7, 0.8), (dx, y, dz) => {
    if (y <= solidTo) return stone;
    const edge = Math.max(Math.abs(dx), Math.abs(dz));
    // the louvred openings run up between the ribs, with a slab across them every third level
    if (y > top - 3 || (dx !== 0 && dz !== 0)) return stone;
    return (y + turn) % 3 === 0 || edge === 0 ? stone : SHADE;
  });
  const arm = (k: number, y: number, type: string) => (face === "x" ? c.put(cx, y, cz + k, type) : c.put(cx + k, y, cz, type));
  c.put(cx, top + 1, cz, WHITE);
  c.put(cx, top + 2, cz, "plaster_terracotta");
  for (let y = top + 3; y <= h - 2; y++) c.put(cx, y, cz, y === h - 3 ? "column_white" : "plaster_white");
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) c.put(cx + dx, top + 1, cz + dz, "column_white");
  c.put(cx, h - 1, cz, "color_red");
  for (const k of [-1, 1]) arm(k, h - 1, "dome_marble");
  c.put(cx, h, cz, "dome_marble");
}

/** the skin of a tower of crossed paraboloids: small pointed windows one over another, shifted from rib to rib like a net */
const net = (stone: string, y0: number, half: number): Skin => (dx, y, dz) => {
  const a = Math.round((Math.atan2(dz, dx) / Math.PI) * half);
  const row = Math.floor((y - y0) / 3);
  return (y - y0) % 3 === 1 && (((a + row) % 2) + 2) % 2 === 0 ? SHADE : stone;
};

/** the eighteen towers */
function towers(c: Cells): void {
  // the facades, from the lower outer towers to the higher inner ones (98 and 107 m; 107 and 112 m; 112 and 117 m)
  for (const s of [-1, 1]) {
    bellTower(c, ARM, s * 9, 35, OLD, "x", 12, s + 1);
    bellTower(c, ARM, s * 4, 38, OLD, "x", 14, s + 2);
    bellTower(c, -ARM, s * 9, 38, STONE, "x", 13, s + 1);
    bellTower(c, -ARM, s * 4, 40, STONE, "x", 15, s + 2);
    bellTower(c, s * 9, SOUTH, 40, PALE, "z", 13, s + 1);
    bellTower(c, s * 4, SOUTH, 42, PALE, "z", 15, s + 2);
  }
  // the evangelists (135 m) at the corners of the crossing: ribs for the first thirty metres, then a net of openings, white at the top;
  // each ends in the open wings of its figure
  for (const x of [-5, 5])
    for (const z of [-5, 5]) {
      shell(c, x, z, VAULT + 1, 43, taper(20, 44, 2.7, 0.8), (dx, y, dz) => {
        if (y > 37) return WHITE;
        if (dx !== 0 && dz !== 0) return STONE;
        return y % 3 === 0 || y < 22 ? STONE : SHADE;
      });
      c.put(x, 44, z, "plaster_cream");
      for (const k of [-1, 0, 1]) c.put(x + k, 45, z, WHITE);
      for (const k of [-1, 1]) c.put(x + k, 46, z, WHITE), c.put(x + k, 47, z, "column_white");
    }
  mary(c);
  jesus(c);
}

/** the tower of Mary (138 m) over the apse: pale stone, blue and white at the top, and the star of twelve points */
function mary(c: Cells): void {
  const Z = -14;
  shell(c, 0, Z, 18, 38, taper(18, 40, 4.1, 0.9), (dx, y, dz) => {
    if (y > 34) return y % 2 ? "plaster_blue" : WHITE;
    return net(STONE, 20, 6)(dx, y, dz);
  });
  for (let y = 39; y <= 44; y++) c.put(0, y, Z, y < 42 ? (y % 2 ? WHITE : "plaster_blue") : "column_white");
  c.put(0, 46, Z, "glass_block");
  for (const [dx, dy, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const) c.put(dx, 46 + dy, Z + dz, "color_white");
  c.put(0, 48, Z, "column_white");
}

/**
 * The tower of Jesus Christ (172.5 m): eighteen metres wide at the foot, a net of triangular windows, the white pinnacle, and the cross of
 * glass and white ceramic, 17 m high and 13.5 m wide, with its four arms
 */
function jesus(c: Cells): void {
  shell(c, 0, 0, VAULT + 1, 51, taper(20, 54, 4.6, 1.2), (dx, y, dz) => {
    if (y >= 44) return (dx === 0 || dz === 0) && y % 3 !== 0 ? (y > 48 ? WHITE : "plaster_blue") : WHITE;
    return net(y % 8 === 0 ? PALE : STONE, 20, 8)(dx, y, dz);
  });
  for (let y = 52; y <= 60; y++) c.put(0, y, 0, WHITE);
  // the upright widens at its foot and its head, the arms at their ends
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
    c.put(dx, 52, dz, WHITE);
    for (let k = 1; k <= 3; k++) c.put(dx * k, 57, dz * k, k === 3 ? "glass_block" : WHITE);
    c.put(dx, 56, dz, "glass_block");
    c.put(dx, 58, dz, "glass_block");
  }
}

// ---------- the church ----------

/**
 * One bay's gable over a wall: a tall pointed triangle with an eye in it and a pinnacle, along the wall's direction
 */
function gable(c: Cells, x: number, y: number, z: number, along: "x" | "z", high: number, stone: string, tip: string): void {
  const at = (k: number, dy: number, type: string) => (along === "x" ? c.put(x + k, y + dy, z, type) : c.put(x, y + dy, z + k, type));
  for (let dy = 0; dy < high; dy++) {
    const half = dy < high - 2 ? 1 : 0;
    for (let k = -half; k <= half; k++) at(k, dy, dy === 1 && k === 0 && high > 3 ? "glass_block" : stone);
  }
  at(0, high, "column_white");
  at(0, high + 1, tip);
}
/** the glazed fruit on the pinnacles, small */
const FRUIT = ["spire_red", "dome_gold", "dome_marble", "spire_red"];

/** a bay of a side wall: a buttress, and between two of them the lancets with a round window over them */
function wallBay(put: (y: number, type: string) => void, bay: number, top: number, east: boolean): void {
  for (let y = 1; y <= top; y++) {
    if (bay === 0) put(y, PALE);
    else if (bay === 2 && y >= 2 && y <= 6) put(y, glass(east, y));
    else if (y === 8 || (bay === 2 && y === 9)) put(y, bay === 2 ? "glass_block" : STONE);
    else put(y, STONE);
  }
}

/** the five naves: the outer walls with their gables, the aisles' roofs, the clerestory with a second row of white gables, tree pillars inside */
function nave(c: Cells): void {
  for (let z = CROSS + 1; z < SOUTH; z++) {
    const bay = (z - CROSS - 1) % 4;
    for (const s of [-1, 1]) {
      wallBay((y, type) => c.put(s * NAVE, y, z, type), bay, AISLE, s > 0);
      if (bay === 0) for (let y = 1; y <= AISLE + 1; y++) c.put(s * (NAVE + 1), y, z, y > AISLE ? "column_white" : PALE);
      for (let ax = 8; ax < NAVE; ax++) c.put(s * ax, AISLE + 1, z, PALE);
      // the inner aisle is a step higher
      for (let y = AISLE + 1; y <= INNER; y++) c.put(s * 7, y, z, bay === 2 ? "glass_block" : STONE);
      for (let ax = 5; ax <= 7; ax++) c.put(s * ax, INNER + 1, z, PALE);
      for (let y = INNER + 1; y <= VAULT; y++) c.put(s * 4, y, z, bay === 2 && y < VAULT ? glass(s > 0, y) : STONE);
    }
    roofRow((k, y, type) => c.put(k, y, z, type));
  }
  for (let z = CROSS + 3; z < SOUTH; z += 4) {
    for (const s of [-1, 1]) {
      gable(c, s * NAVE, AISLE + 1, z, "z", 5, STONE, FRUIT[(z >> 2) % 4]!);
      gable(c, s * 4, VAULT + 1, z, "z", 6, "plaster_white", FRUIT[((z >> 2) + 1) % 4]!);
    }
    // the pillars: trunks that open into branches under the vaults
    if (z < SOUTH - 1)
      for (const s of [-1, 1]) {
        for (let y = 1; y <= VAULT; y++) c.put(s * 3, y, z - 2, y === 7 ? "granite" : "column_white");
        for (const [dx, dz] of [[-s, 0], [0, 1], [0, -1]] as const) c.put(s * 3 + dx, VAULT, z - 2 + dz, "column_white");
        for (let y = 1; y <= INNER; y++) c.put(s * 7, y, z - 2, "column_stone");
      }
  }
}

/** the roof of a main nave across it: the vault's slab, and a steep ridge */
function roofRow(put: (k: number, y: number, type: string) => void): void {
  for (let k = -4; k <= 4; k++) {
    put(k, VAULT + 1, PALE);
    const y1 = ROOF - Math.abs(k);
    for (let y = Math.max(VAULT + 2, y1 - 1); y <= y1; y++) put(k, y, "plaster_white");
  }
}

/** the two arms of the transept: three naves; the facades close their ends */
function transept(c: Cells): void {
  for (const s of [-1, 1]) {
    for (let x = CROSS + 1; x < ARM; x++) {
      const bay = (x - CROSS) % 4;
      for (const t of [-1, 1]) {
        if (x >= NAVE) wallBay((y, type) => c.put(s * x, y, t * CROSS, type), bay, INNER, s > 0);
        for (let az = 5; az <= CROSS; az++) c.put(s * x, INNER + 1, t * az, PALE);
        for (let y = INNER + 1; y <= VAULT; y++) c.put(s * x, y, t * 4, bay === 2 && y < VAULT ? glass(s > 0, y) : STONE);
      }
      roofRow((k, y, type) => c.put(s * x, y, k, type));
    }
    for (const t of [-1, 1]) {
      gable(c, s * 10, VAULT + 1, t * 4, "x", 5, "plaster_white", FRUIT[1]!);
      for (let y = 1; y <= VAULT; y++) c.put(s * 10, y, t * 3, "column_white");
    }
  }
}

/** the crossing: great pillars under the towers, the high square block they rise from, ringed with gables */
function crossing(c: Cells): void {
  for (const x of [-5, 5]) for (const z of [-5, 5]) for (let y = 1; y <= VAULT; y++) for (const [dx, dz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]] as const) if (y > VAULT - 3 || (dx === 0 && dz === 0)) c.put(x + dx, y, z + dz, y > VAULT - 3 ? "column_white" : "granite");
  for (let x = -CROSS; x <= CROSS; x++)
    for (let z = -CROSS; z <= CROSS; z++) {
      const edge = Math.max(Math.abs(x), Math.abs(z)) === CROSS;
      c.put(x, VAULT + 1, z, Math.abs(x) + Math.abs(z) <= 1 ? "gold_block" : PALE);
      if (edge) for (let y = VAULT + 2; y <= VAULT + 3; y++) c.put(x, y, z, STONE);
      // the walls above the lower roofs beside the crossing
      if (edge && Math.abs(x) > 4 && Math.abs(z) > 4) for (let y = INNER + 1; y <= VAULT; y++) c.put(x, y, z, STONE);
    }
  for (const x of [-CROSS, CROSS])
    for (const z of [-CROSS, CROSS]) {
      for (let y = VAULT + 4; y <= VAULT + 7; y++) c.put(x, y, z, y > VAULT + 5 ? "column_white" : PALE);
      c.put(x, VAULT + 8, z, "dome_marble");
    }
}

/** the apse: a half circle of tall lancets with pinnacles, seven chapels at its foot, and the high ring that carries the tower of Mary */
function apse(c: Cells): void {
  const inside = (x: number, z: number, r: number) => z <= APSE && x * x + (z - APSE) * (z - APSE) <= r * r + 0.3;
  const R = 10.6;
  for (let x = -NAVE; x <= NAVE; x++)
    for (let z = APSE - 11; z <= APSE; z++) {
      if (!inside(x, z, R)) continue;
      const rim = !inside(x - 1, z, R) || !inside(x + 1, z, R) || !inside(x, z - 1, R);
      if (rim) {
        const a = Math.round((Math.atan2(x, APSE - z) / Math.PI) * 28);
        const bay = ((a % 3) + 3) % 3;
        for (let y = 1; y <= INNER + 1; y++) c.put(x, y, z, bay === 1 && y >= 4 && y <= INNER - 1 ? (y % 4 === 0 ? STONE : glass(x > 0, y)) : bay === 0 ? PALE : STONE);
        if (bay === 0) for (let y = INNER + 2; y <= INNER + 4; y++) c.put(x, y, z, y === INNER + 4 ? FRUIT[Math.abs(a) % 4]! : y === INNER + 3 ? "column_white" : PALE);
      } else if (!inside(x, z, 6.4)) c.put(x, INNER + 1, z, PALE);
      // the high ring
      if (inside(x, z, 7.4)) {
        const wall = !inside(x - 1, z, 7.4) || !inside(x + 1, z, 7.4) || !inside(x, z - 1, 7.4);
        if (wall) for (let y = INNER + 1; y <= VAULT + 1; y++) c.put(x, y, z, (x + z) % 3 === 0 && y > INNER + 1 && y < VAULT + 1 ? "glass_block" : STONE);
        c.put(x, VAULT + 1, z, PALE);
        if (wall && (x + z) % 3 === 0 && Math.hypot(x, z + 14) > 5.2) {
          c.put(x, VAULT + 2, z, PALE);
          c.put(x, VAULT + 3, z, "column_white");
          c.put(x, VAULT + 4, z, "dome_marble");
        }
      }
    }
  // the chapels
  for (const a of [-78, -52, -26, 0, 26, 52, 78]) {
    const t = (a * Math.PI) / 180;
    const px = Math.round(Math.sin(t) * 11.6);
    const pz = Math.round(APSE - Math.cos(t) * 11.6);
    for (let y = 1; y <= 7; y++)
      for (const [dx, dz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]] as const) if (y <= 6 || (dx === 0 && dz === 0)) c.put(px + dx, y, pz + dz, y >= 3 && y <= 4 && (dx !== 0 || dz !== 0) ? "glass_block" : y === 6 ? PALE : STONE);
    c.put(px, 8, pz, "column_white");
    c.put(px, 9, pz, "dome_marble");
  }
}

// ---------- the facades ----------

/** a wall across a facade with three pointed doors; `at` places a cell at (distance along the facade, height) */
function doorWall(at: (k: number, y: number, type: string | null) => void, half: number, top: number, stone: string, window: (y: number) => string): void {
  for (let k = -half; k <= half; k++) {
    const near = [-7, 0, 7].map((d) => Math.abs(k - d));
    const d = Math.min(...near);
    const big = Math.abs(k) <= 3;
    const arch = d <= 1 ? (big ? 6 : 4) - d : 0;
    for (let y = 1; y <= top; y++) {
      if (y <= arch) at(k, y, null);
      else if (big && d <= 1 && y >= 10 && y <= 14 - d) at(k, y, window(y));
      else at(k, y, stone);
    }
  }
}

/**
 * The Passion facade (west), after Gaudi's drawing of 1911: bare as bones. Six great pillars lean inwards and carry a steep pediment; in it
 * a gallery of eighteen small white columns, over it the pale crest, and at its peak the cross (7.5 m)
 */
function passion(c: Cells): void {
  const at = (d: number, y: number, k: number, type: string) => c.put(-ARM - 2 - d, y, k, type);
  doorWall((k, y, type) => (type ? c.put(-ARM - 1, y, k, type) : c.remove(-ARM - 1, y, k)), 11, 14, STONE, (y) => WARM[y % 4]!);
  const HALF = 12;
  /** the crest and the underside of the pediment, at distance k from the middle */
  const crest = (k: number) => 18 - Math.round(Math.abs(k) * 0.8);
  const under = (k: number) => crest(k) - 5 - (Math.abs(k) < 3 ? 1 : 0);
  // the pillars: wide at the foot, leaning to the middle and to the wall
  for (const s of [-1, 1])
    for (const [foot, head] of [[5, 3], [9, 6], [13, 10]] as const) {
      const y1 = under(head);
      const X = -ARM - 2;
      c.capsule([X - 8, 1, s * foot], [X - 4, y1, s * head], 1.05, 0.85, PALE);
      for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) c.put(X - 8 + dx, 1, s * foot + dz, PALE);
    }
  for (let k = -HALF; k <= HALF; k++) {
    const out = Math.abs(k) + 1;
    const last = Math.abs(k) === HALF;
    for (let d = 0; d <= 5; d++) {
      // the sloping floor of the gallery and the sloping crest, each closed down to the next step
      for (let y = last ? under(k) : Math.min(under(k), under(out) + 1); y <= under(k); y++) at(d, y, k, STONE);
      for (let y = last ? crest(k) : Math.min(crest(k), crest(out) + 1); y <= crest(k); y++) at(d, y, k, d === 5 ? "plaster_white" : "color_light_grey");
    }
    // the gallery: a dark back wall, a column in front of it at every other place
    for (let y = under(k) + 1; y < crest(k); y++) {
      at(2, y, k, Math.abs(k) <= 1 && y >= under(k) + 2 ? WARM[y % 4]! : OLD);
      if (k % 2 !== 0 || last) at(5, y, k, "column_white");
    }
    if (k % 2 === 0 && k !== 0) at(5, crest(k) + 1, k, "column_white");
  }
  for (let y = 19; y <= 23; y++) at(5, y, 0, WHITE);
  for (const k of [-1, 1]) at(5, 22, k, WHITE), at(5, 19, k, "column_white");
  // the bridge between the middle towers with the golden figure of the Ascension
  for (let k = -2; k <= 2; k++) c.put(-ARM, 23, k, PALE), c.put(-ARM - 1, 23, k, PALE);
  c.put(-ARM - 1, 24, 0, "gold_block");
  c.put(-ARM - 1, 25, 0, "dome_gold");
}

/** the Nativity facade (east): old dark stone, three deep gables heavy with carving, and the green cypress with white doves over the middle one */
function nativity(c: Cells): void {
  doorWall((k, y, type) => (type ? c.put(ARM + 1, y, k, type) : c.remove(ARM + 1, y, k)), 11, 15, OLD, (y) => COOL[y % 4]!);
  // each order of a porch stands before the one behind it, lower: a dark carved field under a light edge
  for (const [mid, peak, half, door] of [[0, 23, 3, 6], [-7, 16, 3, 4], [7, 16, 3, 4]] as const)
    for (let d = 1; d <= 3; d++)
      for (let k = -half; k <= half; k++) {
        const a = Math.abs(k);
        const top = peak - (d - 1) * 3 - a * 2;
        const open = a === half ? 0 : door + 1 - a;
        for (let y = open + 1; y <= top; y++) {
          const n = hash((mid + k) * 3 + d, y, 11);
          c.put(ARM + 1 + d, y, mid + k, y >= top - 1 || y === open + 1 ? STONE : n < 0.12 ? "mossy_cobble" : n < 0.3 ? "granite" : OLD);
        }
        if (a === half) c.put(ARM + 1 + d, top + 1, mid + k, "column_stone");
      }
  // the tree of life
  for (let y = 24; y <= 31; y++) {
    const r = y < 29 ? 1 : 0;
    for (let k = -r; k <= r; k++) for (let d = 1; d <= 1 + r; d++) if (r === 0 || k === 0 || d === 1) c.put(ARM + 1 + d, y, k, (y * 2 + k * 3 + d) % 7 === 0 ? WHITE : "hedge");
  }
  c.put(ARM + 2, 32, 0, "color_red");
  c.put(ARM + 2, 33, 0, "dome_marble");
  // the bridge between the middle towers
  for (let k = -2; k <= 2; k++) c.put(ARM, 24, k, OLD);
}

/**
 * The Glory facade (south), the main entrance: seven pillars and the great porch of tall pointed hoods, lower to the street and higher to the
 * towers, over a wide stair
 */
function glory(c: Cells): void {
  doorWall((k, y, type) => (type ? c.put(k, y, SOUTH + 1, type) : c.remove(k, y, SOUTH + 1)), 11, 16, PALE, (y) => (y % 2 ? "color_yellow" : "color_orange"));
  // a pointed gable over the middle door
  for (let k = -3; k <= 3; k++) for (let y = 17; y <= 24 - Math.abs(k) * 2; y++) c.put(k, y, SOUTH + 1, Math.abs(k) === 0 && y < 21 ? "color_yellow" : PALE);
  c.put(0, 25, SOUTH + 1, "column_white");
  c.put(0, 26, SOUTH + 1, "dome_gold");
  const hood = (x: number, z: number, from: number, to: number): void => {
    for (let y = 1; y < from; y++) c.put(x, y, z, "plaster_white");
    for (let y = from; y <= to; y++) {
      const t = (y - from) / (to - from);
      c.put(x, y, z, PALE);
      if (t > 0.12 && t < 0.62) for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) c.put(x + dx, y, z + dz, t < 0.3 ? "plaster_cream" : PALE);
    }
    c.put(x, to + 1, z, "column_white");
    c.put(x, to + 2, z, "dome_marble");
  };
  for (let i = -3; i <= 3; i++) {
    const a = Math.abs(i);
    hood(i * 3, SOUTH + 6, 6, 15 - a);
    if (i !== 0) hood(Math.sign(i) * (a * 3 - 1), SOUTH + 3, 8, 22 - a * 2);
  }
  // the ceiling of the porch joins the hoods to the wall
  for (let x = -10; x <= 10; x++) for (let z = SOUTH + 2; z <= SOUTH + 6; z++) if (!c.has(x, 8, z)) c.put(x, 8, z, PALE);
  // the great stair
  for (let x = -10; x <= 10; x++) c.put(x, 1, SOUTH + 8, "stairs_stone", riseRot(0, -1));
  for (const x of [-11, 11]) for (let y = 1; y <= 4; y++) c.put(x, y, SOUTH + 8, y === 4 ? "torch" : "column_stone");
}

// ---------- round the church ----------

/** the cloister: a covered walk with a gable over every bay, open where the three facades come out */
function cloister(c: Cells): void {
  const W = 18;
  const N = -25;
  const walk = (x: number, z: number, k: number, ix: number, iz: number): void => {
    const bay = ((k % 4) + 4) % 4;
    for (let y = 1; y <= 4; y++) c.put(x, y, z, bay === 0 ? PALE : bay === 2 && (y === 2 || y === 3) ? "glass_block" : STONE);
    c.put(x, 5, z, bay === 0 ? "column_white" : STONE);
    c.put(x + ix, 5, z + iz, "slab_stone");
    if (bay === 2) c.put(x, 6, z, PALE), c.put(x, 7, z, "column_white");
    if (bay === 0) for (let y = 1; y <= 4; y++) c.put(x + ix, y, z + iz, "column_white");
  };
  for (let z = -17; z <= 21; z++)
    if (Math.abs(z) > 13) for (const s of [-1, 1]) walk(s * W, z, z, -s, 0);
  for (let x = -11; x <= 11; x++) if (Math.abs(x) > 3) walk(x, N, x, 0, 1);
}

/**
 * A corner building, the model for the central towers: a square base 18.5 m wide with gables, and a dome of twelve crossed paraboloids that
 * runs to a point 43 m up, all in rows of triangular windows
 */
function sacristy(c: Cells, cx: number, cz: number, red: boolean): void {
  const B = 4;
  for (let x = -B; x <= B; x++)
    for (let z = -B; z <= B; z++) {
      const edge = Math.max(Math.abs(x), Math.abs(z)) === B;
      const k = Math.abs(x) === B ? z : x;
      if (edge) for (let y = 1; y <= 5; y++) c.put(cx + x, y, cz + z, Math.abs(k) === B ? PALE : Math.abs(k) === 2 && y >= 2 && y <= 4 ? "glass_block" : k === 0 && y <= 3 ? "glass_block" : STONE);
      if (edge && k === 0) for (let y = 6; y <= 7; y++) c.put(cx + x, y, cz + z, y === 7 ? "column_white" : PALE);
      if (edge && Math.abs(k) === 2) c.put(cx + x, 6, cz + z, PALE);
      if (edge && Math.abs(k) === B) c.put(cx + x, 6, cz + z, "column_white"), c.put(cx + x, 7, cz + z, "dome_marble");
      if (!edge && x * x + z * z > 9) c.put(cx + x, 5, cz + z, PALE);
    }
  shell(c, cx, cz, 5, 16, taper(4, 17, 4.3, 0.7), (dx, y, dz) => (y > 14 ? "plaster_white" : net(STONE, 5, 6)(dx, y, dz)));
  c.put(cx, 17, cz, red ? "color_red" : "gold_block");
  c.put(cx, 18, cz, "dome_gold");
}

/** the small chapel of the Assumption behind the apse, in the line of the cloister */
function assumption(c: Cells): void {
  const Z = -25;
  for (let x = -3; x <= 3; x++)
    for (let z = -2; z <= 2; z++) {
      const edge = Math.abs(x) === 3 || Math.abs(z) === 2;
      if (edge) for (let y = 1; y <= 5; y++) c.put(x, y, Z + z, x === 0 && y >= 2 && y <= 4 ? "color_sky" : Math.abs(x) === 3 && Math.abs(z) === 2 ? PALE : STONE);
      if (Math.abs(x) + Math.abs(z) <= 5) c.put(x, 6, Z + z, PALE);
    }
  shell(c, 0, Z, 7, 10, (y) => (y < 9 ? 2 : 1), () => PALE);
  c.put(0, 11, Z, "column_white");
  c.put(0, 12, Z, "dome_gold");
}

/** the two parks beside the church (a pond before the Nativity), trees and lamps on the square */
function parks(c: Cells): void {
  for (let x = -29; x <= 29; x++)
    for (let z = -31; z <= 39; z++) {
      if (c.top(x, z) !== 0) continue;
      const park = Math.abs(x) > 23 && z > -20 && z < 28;
      if (x >= 24 && x <= 28 && ((x - 26) / 2.4) ** 2 + ((z - 4) / 7) ** 2 <= 1) {
        c.remove(x, 0, z);
        continue;
      }
      const n = hash(x, z, 33);
      if (park) {
        if (n < 0.16) c.dress(x, z, "oak_tree");
        else if (n < 0.2) c.dress(x, z, "pine_tree");
        else if (n < 0.27) c.dress(x, z, "bush");
        else if (n < 0.3) c.dress(x, z, "flower_bed");
      } else if (Math.abs(x) <= 21 && (z === 37 || z === -29) && x % 6 === 0) c.dress(x, z, "street_lamp");
      else if (Math.abs(x) >= 21 && Math.abs(x) <= 23 && Math.abs(z) > 14 && n < 0.1) c.dress(x, z, "oak_tree");
    }
}
