/**
 * D221: the Sydney Opera House, about three metres to a block, drawn from the published plan and long section: two halls side by side whose
 * axes close in on each other towards the city, the restaurant with its own pair of shells, the podium with the great steps, the round quay
 * on the water side. As in the building, every shell is a piece of one sphere (radius 75 m, here 25 blocks): each half of a shell fans out
 * from its pedestal to the ridge. The harbour is at +z, the city and the steps at -z.
 */
import { columns, Drawing, island, plant, riseRot, type CommunityDesign } from "./draw.js";

type P3 = readonly [number, number, number];
type Axis = (t: number, v: number) => readonly [number, number];
const add = (a: P3, b: P3, k = 1): P3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const sub = (a: P3, b: P3): P3 => add(a, b, -1);
const dot = (a: P3, b: P3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: P3, b: P3): P3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const RADIUS = 25;
/** the level of the platform the halls stand on; the forecourt lies one lower */
const DECK = 4;
const TILE = "color_white";
const EDGE = "plaster_white";
const BETWEEN = "concrete";
const GLASS = "glass_block";

/** the centre of the sphere through three points of a shell's half on the given side: it lies inwards and below */
function centre(a: P3, b: P3, c: P3, side: number): P3 {
  const u = sub(b, a);
  const v = sub(c, a);
  const n = cross(u, v);
  const nn = dot(n, n);
  const o = add(a, add(cross(n, u), cross(v, n), dot(u, u) / dot(v, v)), dot(v, v) / (2 * nn));
  const k = Math.sqrt(Math.max(0, RADIUS * RADIUS - dot(sub(a, o), sub(a, o))) / nn);
  return add(o, n, dot(n, [0, 0.4, side]) > 0 ? -k : k);
}

/** the way from a to b along the great circle round c: the point at `k` (0 to 1) of it */
function arc(c: P3, a: P3, b: P3): (k: number) => P3 {
  const u = sub(a, c);
  const v = sub(b, c);
  const w = Math.acos(Math.max(-1, Math.min(1, dot(u, v) / Math.sqrt(dot(u, u) * dot(v, v)))));
  if (w < 1e-6) return () => a;
  const s = Math.sin(w);
  return (k) => {
    const p = Math.sin((1 - k) * w) / s;
    const q = Math.sin(k * w) / s;
    return [c[0] + u[0] * p + v[0] * q, c[1] + u[1] * p + v[1] * q, c[2] + u[2] * p + v[2] * q];
  };
}

/**
 * The shells of a hall as parts of its length, read from the section, [along the axis, height above the platform]: the tip, the pedestal
 * with its half width, the back of the ridge; `rise` is the end of the small louvre shell that climbs from there into the next mouth.
 */
interface Shell {
  tip: readonly [number, number];
  foot: readonly [number, number, number];
  back: readonly [number, number];
  rise?: readonly [number, number];
}
const HALL: readonly Shell[] = [
  { tip: [0, 0.283], foot: [0.143, 0.09, 0.192], back: [0.215, 0.25], rise: [0.269, 0.265] },
  { tip: [0.158, 0.368], foot: [0.297, 0.05, 0.228], back: [0.392, 0.301], rise: [0.465, 0.325] },
  { tip: [0.338, 0.5], foot: [0.485, 0.025, 0.188], back: [0.692, 0.195] },
  { tip: [1, 0.249], foot: [0.874, 0.03, 0.115], back: [0.692, 0.195] },
];
const RESTAURANT: readonly Shell[] = [
  { tip: [0, 0.46], foot: [0.26, 0.07, 0.29], back: [0.42, 0.36] },
  { tip: [1, 0.54], foot: [0.65, 0.07, 0.3], back: [0.42, 0.36] },
];

/** a hall whose axis runs from one point of the plan to another */
function axis(x0: number, z0: number, x1: number, z1: number): [Axis, number] {
  const len = Math.hypot(x1 - x0, z1 - z0);
  const ex = (x1 - x0) / len;
  const ez = (z1 - z0) / len;
  return [(t, v) => [x0 + ex * t - ez * v, z0 + ez * t + ex * v], len];
}

function shells(d: Drawing, [at, len]: [Axis, number], list: readonly Shell[], deck: number): void {
  // a white tile wins over what lies between the shells, and that over glass
  const order = [GLASS, BETWEEN, EDGE, TILE];
  const skin = new Map<number, [number, number, number, string]>();
  // a surface is sampled three times a cell each way, so most samples fall into the cell of the one before
  let lastKey = -1;
  let lastType = "";
  const cell = ([t, h, v]: P3, type: string): void => {
    const [px, pz] = at(t, v);
    const x = Math.round(px);
    const y = deck + Math.round(h);
    const z = Math.round(pz);
    const key = ((x + 128) * 256 + z + 128) * 256 + y;
    if (y <= deck || (key === lastKey && type === lastType)) return;
    lastKey = key;
    lastType = type;
    if (order.indexOf(type) > order.indexOf(skin.get(key)?.[3] ?? "")) skin.set(key, [x, y, z, type]);
  };
  const pt = (p: readonly number[], side = 0): P3 => [p[0]! * len, p[1]! * len, (p[2] ?? 0) * len * side];
  const steps = (a: P3, b: P3): number => Math.ceil(Math.hypot(...sub(a, b)) * 3) + 1;
  /** one half of a shell: ribs from the pedestal up to the ridge, the circle in which the sphere meets the middle plane */
  const fan = (foot: P3, a: P3, b: P3, side: number, type: string): void => {
    const c = centre(foot, a, b, side);
    const turn = (p: P3): number => Math.atan2(p[1] - c[1], p[0] - c[0]);
    const r = Math.hypot(a[1] - c[1], a[0] - c[0]);
    const n = steps(a, b);
    for (let i = 0; i <= n; i++) {
      const w = turn(a) + ((turn(b) - turn(a)) * i) / n;
      const q: P3 = [c[0] + r * Math.cos(w), c[1] + r * Math.sin(w), 0];
      const m = steps(foot, q);
      const rib = arc(c, foot, q);
      for (let k = 0; k <= m; k++) cell(rib(k / m), i < 2 && type === TILE ? EDGE : type);
    }
  };
  for (const [i, s] of list.entries())
    for (const side of [-1, 1]) {
      const foot = pt(s.foot, side);
      fan(foot, pt(s.tip), pt(s.back), side, TILE);
      const next = list[i + 1];
      if (!next) continue;
      // between two shells, a little lower than their ridges: the louvre shell, and the side shell over a glass arch
      const far = pt(next.foot, side);
      const top = add(pt(s.back), [0, -1.4, 0]);
      if (s.rise) fan(far, top, pt(s.rise), side, BETWEEN);
      const c = centre(foot, far, top, side);
      const n = steps(foot, far);
      const edge = arc(c, foot, far);
      for (let k = 0; k <= n; k++) {
        const low = edge(k / n);
        const m = steps(top, low);
        const rib = arc(c, low, top);
        for (let j = 0; j <= m; j++) {
          const p = rib(j / m);
          cell(p, p[1] < low[1] + 0.09 * len * Math.sin((k / n) * Math.PI) ? GLASS : BETWEEN);
        }
        for (let y = 1; y < low[1]; y += 0.5) cell([low[0], y, low[2]], GLASS);
      }
    }
  const heights = new Map<string, number[]>();
  for (const [x, y, z, type] of skin.values()) {
    d.put(x, y, z, type);
    const key = `${x},${z}`;
    const column = heights.get(key);
    if (column) column.push(y);
    else heights.set(key, [y]);
  }
  // the glass of the mouths hangs under the shell in the line of the pedestals; towards the harbour its foot steps outwards
  for (const [i, s] of list.entries()) {
    const outer = i === 0 || i === list.length - 1;
    const out = Math.sign(s.tip[0] - s.foot[0]);
    const line = outer ? s.foot[0] * len - out * 0.6 : list[i - 1]!.rise![0] * len;
    const half = s.foot[2] * len;
    for (let v = -half; v <= half; v += 0.3) {
      const [x, z] = at(line, v).map(Math.round) as [number, number];
      const ys = heights.get(`${x},${z}`);
      if (!ys) continue;
      for (let y = outer ? deck + 1 : Math.min(...ys); y < (outer ? Math.min(...ys) : Math.max(...ys)); y++) d.fill(x, y, z, outer ? GLASS : "window_wood");
      if (i === 0 && s.rise)
        for (let k = 0; k <= 9; k++) {
          const [px, pz] = at(line + out * (k / 3), v);
          d.fill(Math.round(px), deck + Math.round(4 - k / 3), Math.round(pz), GLASS);
        }
    }
    for (const side of [-1, 1]) {
      const [x, z] = at(s.foot[0] * len, half * side).map(Math.round) as [number, number];
      for (let y = deck + 1; y <= deck + Math.max(1, Math.round(s.foot[1] * len)); y++) d.put(x, y, z, "concrete");
    }
  }
}

/** the inside of a hall: the stage under the highest shell with the organ behind it, and rows of seats that climb towards the harbour */
function auditorium(d: Drawing, [at, len]: [Axis, number], half: number): void {
  const put = (t: number, v: number, y: number, type: string, rot = 0): void => {
    const [x, z] = at(t, v);
    const c = [Math.round(x), DECK + y, Math.round(z)] as const;
    // nothing can stand on a seat, so none goes right under a shell
    if (type !== "chair" || !d.has(c[0], c[1] + 1, c[2])) d.fill(...c, type, rot);
  };
  for (let v = -half; v <= half; v++) {
    for (let k = 0; k <= 3; k++) put(len * 0.5 + k, v, 1, "walnut_parquet");
    for (let y = 1; y <= 5 - Math.abs(v) * 0.5; y++) put(len * 0.5 + 5, v, y, Math.abs(v) % 2 ? "oak_planks" : "column_white");
    for (let row = 0; row < 4; row++) {
      if (v === 0) continue;
      for (let y = 1; y <= row; y++) put(len * 0.45 - row * 2, v, y, "oak_planks");
      put(len * 0.45 - row * 2, v, row + 1, "chair", riseRot(0, 1));
    }
  }
  put(len * 0.5 + 1, 0, 1, "dining_table");
}

export function opera(): CommunityDesign {
  const d = new Drawing();
  // the podium: the platform of the halls and the lower forecourt, walls of pink granite with a band of windows
  const platform = (x: number, z: number): boolean => Math.abs(x) <= 18 && z >= -13 && z <= 30 - Math.max(0, Math.abs(x) - 11) * 0.5;
  const forecourt = (x: number, z: number): boolean => x >= -15 && x <= 18 && z < -13 && z >= -28;
  const podium = columns(36, 36, (x, z) => platform(x, z) || forecourt(x, z));
  d.outline(podium, 1, "pink_granite");
  d.outline(podium, 2, "pink_granite");
  d.outline(podium.filter(([x, z]) => platform(x, z)), 3, "pink_granite");
  for (const [x, z] of podium) d.put(x, platform(x, z) ? DECK : DECK - 1, z, platform(x, z) ? "travertine" : "limestone");
  for (let z = -26; z <= 25; z++) for (const x of [z < -13 ? -15 : -18, 18]) if (z % 4) d.put(x, 2, z, "window_wood", 1);
  for (let x = -10; x <= 10; x++) if (x % 4) d.put(x, 2, 30, "window_wood");
  // the great steps down to the city, and the ones from the forecourt up to the halls
  for (let x = -14; x <= 17; x++) {
    for (let k = 0; k < 3; k++) {
      for (let y = 1; y < 3 - k; y++) d.put(x, y, -29 - k, "limestone");
      d.put(x, 3 - k, -29 - k, "stairs_sandstone", riseRot(0, 1));
    }
    if (x < 3) d.put(x, DECK, -14, "stairs_sandstone", riseRot(0, 1));
  }

  const concert = axis(9.5, 28, 3.5, -12.5);
  const theatre = axis(-12, 25, -7.5, -7);
  shells(d, concert, HALL, DECK);
  shells(d, theatre, HALL, DECK);
  shells(d, axis(10.5, -12, 10.5, -27), RESTAURANT, DECK - 1);
  auditorium(d, concert, 5);
  auditorium(d, theatre, 3);
  // the forecourt and the quay
  for (const x of [-14, -8, -2, 4]) (d.put(x, DECK, -27, "column_stone"), d.put(x, DECK + 1, -27, "torch"));
  for (const x of [-11, -7, -3]) (d.put(x, DECK, -19, "dining_table"), d.put(x - 1, DECK, -19, "chair", 3), d.put(x + 1, DECK, -19, "chair", 1));
  plant(d, [[-20, 22], [20, 22], [-20, 12], [20, 12], [-20, 0], [20, 0], [-20, -12], [20, -12], [-9, 33], [0, 34], [9, 33]], "street_lamp");
  plant(d, [[-5, 34], [5, 34]], "bench", 2);
  plant(d, [[-20, 6], [20, 6], [-20, -6], [20, -6]], "bench", 1);
  plant(d, [[-18, -16], [-17, -21], [-18, -26], [-20, -18], [-20, -24], [20, -17], [20, -22], [20, -27]], "palm_tree");

  // a narrow quay along the sides, the round one before the harbour, a green on the city's side
  const shape = (x: number, z: number): number => (z > 8 ? Math.max(Math.abs(x) / 20, Math.hypot(x / 25, z / 37)) : Math.max(Math.abs(x) / 20, -z / 35));
  const land = island(d, 20, 37, shape, (x, z) => (z > -14 ? "gravel" : (x * 7 + z * 13) % 6 === 0 ? "meadow" : "grass"));
  return { blocks: d.blocks(), island: land };
}
