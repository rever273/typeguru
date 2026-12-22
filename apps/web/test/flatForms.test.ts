import { describe, expect, it } from "vitest";
import { Ray, Vector3 } from "three";
import { SailingShip, Ufo } from "../src/world/rareSights";
import { blockType, buildShapeError } from "@typeguru/core";
import { FLAT_REACH, flatFormOf, roadBend } from "../src/world/flatForms";
import { flatFormGeometry, shapeGeometry } from "../src/world/shapes";
import { bendArc, connectedRoad, laneAt, MIN_NETWORK, nextLane, onRoute, routeOf } from "../src/world/streetLife";
import { Walkers, walkways } from "../src/world/walkers";
import type { Block } from "../src/world/engine";

type Cell = { x: number; y: number; z: number; type: string; rot: number; id: number };
const world = (cells: Array<[number, number, string, number?]>, y = 1) => {
  const map = new Map<string, Cell>();
  cells.forEach(([x, z, type, rot = 0], id) => map.set(`${x},${y},${z}`, { x, y, z, type, rot, id }));
  const at = (x: number, yy: number, z: number) => map.get(`${x},${yy},${z}`);
  return { map, at, tile: (x: number, z: number) => map.get(`${x},${y},${z}`)! };
};

describe("2026-12-21 flat forms", () => {
  it("bends a road with a road on exactly two perpendicular sides, and nothing else", () => {
    const w = world([[0, 0, "asphalt"], [-1, 0, "asphalt"], [0, 1, "asphalt"]]);
    expect(roadBend(w.tile(0, 0), w.at)).not.toBeNull();
    // the ends are straight, a straight road is straight, a T and a crossing keep their square
    expect(roadBend(w.tile(-1, 0), w.at)).toBeNull();
    const straight = world([[0, 0, "asphalt"], [-1, 0, "asphalt"], [1, 0, "asphalt"]]);
    expect(roadBend(straight.tile(0, 0), straight.at)).toBeNull();
    const tee = world([[0, 0, "asphalt"], [-1, 0, "asphalt"], [1, 0, "asphalt"], [0, 1, "asphalt"]]);
    expect(roadBend(tee.tile(0, 0), tee.at)).toBeNull();
    // a crosswalk does not bend; a marked road does, whatever its turn
    const marked = world([[0, 0, "asphalt_line", 1], [1, 0, "asphalt"], [0, -1, "asphalt"]]);
    expect(flatFormOf(marked.tile(0, 0), marked.at)).toMatch(/^curve:/);
    const zebra = world([[0, 0, "crosswalk"], [1, 0, "asphalt"], [0, -1, "asphalt"]]);
    expect(flatFormOf(zebra.tile(0, 0), zebra.at)).toBe("");
  });

  it("names the corner in the piece's own frame, so a turned piece keeps its place", () => {
    // the neighbours at +x and +z
    const a = world([[0, 0, "asphalt", 0], [1, 0, "asphalt"], [0, 1, "asphalt"]]);
    expect(flatFormOf(a.tile(0, 0), a.at)).toBe("curve:1:1");
    // a quarter turn: the world +x side is the piece's own -z side (turn 1 maps local -z to world -x... checked through the neighbours)
    const b = world([[0, 0, "asphalt", 1], [1, 0, "asphalt"], [0, 1, "asphalt"]]);
    const form = flatFormOf(b.tile(0, 0), b.at);
    expect(form).toMatch(/^curve:-?1:-?1$/);
    expect(form).not.toBe("curve:1:1");
  });

  it("builds the geometries of a curve (marked or plain) and of a paving join", () => {
    for (const id of ["asphalt", "asphalt_line", "asphalt_yellow_line"]) {
      const g = flatFormGeometry(blockType(id)!, "curve:1:-1");
      expect(g.getAttribute("position").count).toBeGreaterThan(30);
      // the quarter disc stays inside the cell and is a thin slab
      g.computeBoundingBox();
      expect(g.boundingBox!.min.y).toBeGreaterThanOrEqual(0);
      expect(g.boundingBox!.max.y).toBeCloseTo(0.125, 5);
      expect(Math.abs(g.boundingBox!.max.x)).toBeLessThanOrEqual(0.5 + 1e-6);
      expect(Math.abs(g.boundingBox!.min.x)).toBeLessThanOrEqual(0.5 + 1e-6);
    }
    const join = flatFormGeometry(blockType("paving_grey")!, "join:-1:1:10");
    expect(join.getAttribute("position").count).toBe(6 + 6 + 24);
  });

  it("joins paving across a corner only when the stones lie across", () => {
    const same = world([[0, 0, "paving_grey"], [-1, 0, "paving_grey"], [0, 1, "paving_grey"]]);
    expect(flatFormOf(same.tile(0, 0), same.at)).toBe("");
    const across = world([[0, 0, "paving_grey"], [-1, 0, "paving_grey", 1], [0, 1, "paving_grey"]]);
    expect(flatFormOf(across.tile(0, 0), across.at)).toMatch(/^join:-?1:-?1:10$|^join:-?1:-?1:01$/);
    // a row of three is no corner
    const row = world([[0, 0, "paving_grey"], [-1, 0, "paving_grey", 1], [1, 0, "paving_grey", 1]]);
    expect(flatFormOf(row.tile(0, 0), row.at)).toBe("");
    // a road is not paving
    expect(flatFormOf(world([[0, 0, "asphalt"]]).tile(0, 0), () => undefined)).toBe("");
  });

  it("drives a car along the arc through a bending tile, without a jump between the two lanes", () => {
    // a road from the west turning south: (-1,0) (0,0) corner (0,1) (0,2)
    const w = world([[-2, 0, "asphalt"], [-1, 0, "asphalt"], [0, 0, "asphalt"], [0, 1, "asphalt"], [0, 2, "asphalt"]]);
    const T = (x: number, z: number) => w.tile(x, z) as unknown as Block;
    const lane = (tile: Block, dx: number, dz: number) => ({ tile, dx, dz, width: 1, x: tile.x - dz * 0.216, z: tile.z + dx * 0.216 });
    const arrive = routeOf({ from: lane(T(-1, 0), 1, 0), to: lane(T(0, 0), 1, 0) }, w.at as never)!;
    const leave = routeOf({ from: lane(T(0, 0), 1, 0), to: lane(T(0, 1), 0, 1) }, w.at as never)!;
    expect(arrive).toBeDefined();
    expect(leave).toBeDefined();
    const end = onRoute(arrive, arrive.length);
    const start = onRoute(leave, 0);
    expect(end[0]).toBeCloseTo(start[0], 6);
    expect(end[1]).toBeCloseTo(start[1], 6);
    expect(end[2]).toBeCloseTo(start[2], 6);
    // a right turn at the inner lane: radius 0.5 - 0.216 round the corner (-0.5, 0.5); the exit is at the lane of the road south
    const out = onRoute(leave, leave.length);
    expect(out[0]).toBeCloseTo(-0.216, 6);
    expect(out[1]).toBeCloseTo(1, 6);
    expect(out[2]).toBeCloseTo(Math.PI / 2, 6);
    // a straight road has no route (the straight line between the lanes)
    expect(routeOf({ from: lane(T(-2, 0), 1, 0), to: lane(T(-1, 0), 1, 0) }, w.at as never)).toBeUndefined();
  });
});

describe("2026-12-21 footbridges", () => {
  it("is a bridge in every rule, but drawn differently from the car bridges", () => {
    for (const id of ["footbridge_wood", "footbridge_stone"]) {
      const t = blockType(id)!;
      expect(t.shape).toBe("bridge");
      expect(t.cat).toBe(blockType("bridge_wood")!.cat);
      expect(t.tab).toBe(blockType("bridge_wood")!.tab);
      expect(t.terrain).toBe(true);
      expect(shapeGeometry(t)).not.toBe(shapeGeometry(blockType(id === "footbridge_wood" ? "bridge_wood" : "bridge_stone")!));
    }
  });

  it("is placed on the water at sea level only, like the bridges", () => {
    for (const id of ["footbridge_wood", "footbridge_stone"]) {
      expect(buildShapeError(id, 1, 0, 0, 1)).toBeNull();
      expect(buildShapeError(id, 1, 1, 0, 0)).toBe("BRIDGE_AT_SEA_LEVEL");
    }
  });

  it("is walked at the level of a pavement and only along its length", () => {
    const crowd = new Walkers();
    // a pavement, a footbridge over the water (y 0) along x, and a pavement again: ten tiles in a row
    const row = (x: number, type: string) => ({ x, y: type.startsWith("footbridge") ? 0 : 1, z: 0, type, rot: 1 });
    const blocks = [0, 1, 2, 3].map((x) => row(x, "sidewalk")).concat([4, 5].map((x) => row(x, "footbridge_wood")), [6, 7, 8, 9].map((x) => row(x, "sidewalk")));
    for (const b of blocks) crowd.edit(b, true, () => undefined);
    const tiles = [...(crowd["tiles"] as Set<{ x: number; y: number; z: number; axis?: string }>)];
    expect(tiles).toHaveLength(10);
    expect(tiles.filter((t) => t.axis).map((t) => [t.x, t.y, t.axis])).toEqual([[4, 1, "x"], [5, 1, "x"]]);
    const paths = walkways(tiles, () => undefined);
    expect(paths.size).toBe(10);
    // one walkway across: the bridge joins the two pavements
    expect(paths.get("4,1,0")!.neighbours.map((n) => n.x).sort()).toEqual([3, 5]);
    // a tile beside the deck across its rails is not joined
    const side = walkways([...tiles, { x: 4, y: 1, z: 1 }], () => undefined);
    expect(side.get("4,1,0")!.neighbours.map((n) => n.z)).not.toContain(1);
    // taking the footbridge away removes its tiles
    crowd.edit(blocks[4]!, false, () => undefined);
    expect(crowd["tiles"] as Set<unknown>).toHaveProperty("size", 9);
  });
});

describe("2026-12-21 round 2: wide roads, S-bends, networks", () => {
  it("rounds only a true L bend: the cell between the two roads must be no road", () => {
    // the end of a road three tiles wide stays square, whatever its corner tile's neighbours
    const wide = world([[0, 0, "asphalt_line"], [0, 1, "asphalt"], [0, -1, "asphalt"], [1, 0, "asphalt_line"], [1, 1, "asphalt"], [1, -1, "asphalt"]]);
    for (const z of [-1, 0, 1]) expect(flatFormOf(wide.tile(0, z), wide.at)).toBe("");
    // a wide road that turns keeps its corner square, a single-tile L is rounded
    const turn = world([[0, 0, "asphalt"], [1, 0, "asphalt"], [0, 1, "asphalt"], [1, 1, "asphalt"], [2, 0, "asphalt"], [0, 2, "asphalt"]]);
    expect(flatFormOf(turn.tile(1, 1), turn.at)).toBe("");
    const bend = world([[0, 0, "asphalt"], [1, 0, "asphalt"], [0, 1, "asphalt"]]);
    expect(flatFormOf(bend.tile(0, 0), bend.at)).toMatch(/^curve:/);
  });

  it("drives both arcs of an S-bend along their tangent, in all 8 orientations", () => {
    const base: Array<[number, number]> = [[-2, 0], [-1, 0], [0, 0], [0, 1], [1, 1], [2, 1]];
    for (let k = 0; k < 4; k++) for (const mirror of [false, true]) {
      const map = ([x, z]: [number, number]): [number, number] => {
        let [a, b] = [x, mirror ? -z : z];
        for (let i = 0; i < k; i++) [a, b] = [-b, a];
        return [a, b];
      };
      const cells = base.map((c) => map(c));
      const w = world(cells.map(([x, z]) => [x, z, "asphalt"] as [number, number, string]));
      const T = (i: number) => w.tile(...cells[i]!) as unknown as Block;
      const [d0] = [map([1, 0])].map(([x, z]) => [x - map([0, 0])[0], z - map([0, 0])[1]] as const);
      let lane = { tile: T(1), dx: d0[0], dz: d0[1], width: 1, x: T(1).x - d0[1] * 0.216, z: T(1).z + d0[0] * 0.216 };
      const lanes = [lane];
      for (let i = 0; i < 4; i++) {
        const next = nextLane(lane, w.at as never)!;
        expect(next).toBeDefined();
        lanes.push(next);
        lane = next;
      }
      // the corners are cells 2 and 3: the routes into and out of both, and between them
      let arcs = 0;
      for (let i = 0; i + 1 < lanes.length; i++) {
        const route = routeOf({ from: lanes[i]!, to: lanes[i + 1]! }, w.at as never);
        if (!route) continue;
        arcs++;
        for (let s = 0.05; s < route.length - 0.05; s += 0.05) {
          const [x0, z0, h] = onRoute(route, s);
          const [x1, z1] = onRoute(route, s + 0.001);
          const run = Math.hypot(x1 - x0, z1 - z0);
          expect(run).toBeGreaterThan(0);
          // the car's nose (cos h, sin h) points where it moves
          expect((x1 - x0) / run * Math.cos(h) + (z1 - z0) / run * Math.sin(h)).toBeGreaterThan(0.999);
        }
      }
      expect(arcs).toBeGreaterThanOrEqual(3);
    }
  });

  it("lets cars run only on a connected road of at least 8 tiles", () => {
    const short = world(Array.from({ length: 7 }, (_, i) => [i, 0, "asphalt"] as [number, number, string]));
    const long = world(Array.from({ length: 8 }, (_, i) => [i, 0, "asphalt"] as [number, number, string]));
    expect(MIN_NETWORK).toBe(8);
    expect(connectedRoad(short.tile(0, 0) as unknown as Block, short.at as never)).toBe(7);
    expect(connectedRoad(long.tile(0, 0) as unknown as Block, long.at as never)).toBe(8);
  });
});

describe("2026-12-21 round 2: clicks on the sights of sky and sea", () => {
  const down = (x: number, y: number, z: number) => new Ray(new Vector3(x, y + 10, z), new Vector3(0, -1, 0));
  it("answers a click on the saucer and the ship once, and ignores a miss or an empty sky", () => {
    const ufo = new Ufo();
    expect(ufo.poke(down(0, 20, 0), Infinity)).toBe(false);
    ufo["wait"] = 0;
    ufo.update(0.1, 0, () => ({ from: new Vector3(0, 20, 0), dir: new Vector3(1, 0, 0), length: 10 }), () => 1);
    const at = ufo["craft"].position;
    expect(ufo.poke(down(at.x + 5, at.y, at.z), Infinity)).toBe(false);
    expect(ufo.poke(down(at.x, at.y, at.z), Infinity)).toBe(true);
    // while it answers, a second click does nothing; the wobble and zip end by themselves
    expect(ufo.poke(down(at.x, at.y, at.z), Infinity)).toBe(false);
    for (let i = 0; i < 20; i++) ufo.update(0.1, i * 0.1, () => null, () => 1);
    expect(ufo["zip"]).toBe(0);
    const ship = new SailingShip();
    expect(ship.poke(down(0, 0, 0), Infinity)).toBe(false);
    ship["wait"] = 0;
    ship.update(1, 0, () => ({ from: new Vector3(0, 0, 0), dir: new Vector3(0, 0, 1), length: 40 }), 0);
    ship.update(8, 1, () => null, 0);
    const p = ship["ship"].position;
    expect(ship.poke(down(p.x, p.y + 1, p.z), Infinity)).toBe(true);
    ship.update(0.5, 2, () => null, 0);
    expect(ship["foam"].visible).toBe(true);
    ship.update(2, 3, () => null, 0);
    expect(ship["foam"].visible).toBe(false);
  });
});

describe("2026-12-21 round 3: staircase roads as a 45 degree road", () => {
  const stairs: Array<[number, number, string]> = [[0, 0, "asphalt"], [1, 0, "asphalt"], [1, 1, "asphalt"], [2, 1, "asphalt"], [2, 2, "asphalt"], [3, 2, "asphalt"], [3, 3, "asphalt"]];

  it("finds the tiles inside a staircase of bends; the ends, steps of another length and branches stay single bends", () => {
    const w = world(stairs);
    const form = (x: number, z: number) => flatFormOf(w.tile(x, z), w.at).split(":")[0];
    expect([[1, 0], [1, 1], [2, 1], [2, 2], [3, 2]].map(([x, z]) => form(x!, z!))).toEqual(["diag", "diag", "diag", "diag", "diag"]);
    expect(form(0, 0)).toBe("");
    expect(form(3, 3)).toBe("");
    // a long straight approach changes nothing; an S-bend (only two bends in a row) and a lone bend stay arcs
    const long = world([[0, 0, "asphalt"], [1, 0, "asphalt"], [2, 0, "asphalt"], [2, 1, "asphalt"], [3, 1, "asphalt"], [3, 2, "asphalt"], [4, 2, "asphalt"]]);
    expect([[2, 0], [2, 1], [3, 1], [3, 2]].map(([x, z]) => flatFormOf(long.tile(x!, z!), long.at).split(":")[0])).toEqual(["diag", "diag", "diag", "diag"]);
    const s = world([[0, 0, "asphalt"], [1, 0, "asphalt"], [1, 1, "asphalt"], [2, 1, "asphalt"]]);
    expect([[1, 0], [1, 1]].map(([x, z]) => flatFormOf(s.tile(x!, z!), s.at).split(":")[0])).toEqual(["curve", "curve"]);
    // a step of two tiles in the middle of a staircase (east, south, east, east, south...) breaks it there: the bends beside it are arcs
    const step = world([[0, 0, "asphalt"], [1, 0, "asphalt"], [1, 1, "asphalt"], [2, 1, "asphalt"], [3, 1, "asphalt"], [3, 2, "asphalt"], [4, 2, "asphalt"]]);
    expect([[1, 0], [1, 1], [3, 1], [3, 2]].map(([x, z]) => flatFormOf(step.tile(x!, z!), step.at).split(":")[0])).toEqual(["curve", "curve", "curve", "curve"]);
    // a branch off the staircase makes a T: no bend, so the neighbours cannot be diagonal either
    const branch = world([...stairs, [1, 2, "asphalt"]]);
    expect(flatFormOf(branch.tile(1, 1), branch.at)).toBe("");
    expect(flatFormOf(branch.tile(2, 1), branch.at)).toBe(""); // the branch fills the cell between its two roads: no L any more
    // a staircase of a road two tiles wide stays square
    const wide = world([...stairs, [0, 1, "asphalt"], [1, 2, "asphalt"], [2, 3, "asphalt"], [3, 1, "asphalt"], [4, 2, "asphalt"], [4, 3, "asphalt"]]);
    expect(flatFormOf(wide.tile(2, 1), wide.at)).toBe("");
  });

  it("draws a diagonal piece as the cell without its far corner and with a bit past the corner its neighbours share: as wide across as a straight road", () => {
    const area = (id: string) => {
      const g = flatFormGeometry(blockType(id)!, "diag:1:1");
      const p = g.getAttribute("position");
      let total = 0;
      for (let i = 0; i < p.count; i += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => [p.getX(i + k), p.getY(i + k), p.getZ(i + k)] as const);
        if (a[1] < 0.1 || b[1] < 0.1 || c[1] < 0.1) continue;
        total += Math.abs((b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2])) / 2;
      }
      return total;
    };
    // the centre line is √2/2 long inside a tile, and the strip is 1 wide
    expect(area("asphalt")).toBeCloseTo(Math.SQRT1_2, 5);
    // the marked road has the same outline, dashes included
    expect(area("asphalt_line")).toBeCloseTo(area("asphalt"), 5);
    const g = flatFormGeometry(blockType("asphalt")!, "diag:1:1");
    g.computeBoundingBox();
    expect(g.boundingBox!.max.x).toBeCloseTo(Math.SQRT1_2, 6);
    expect(g.boundingBox!.max.z).toBeCloseTo(Math.SQRT1_2, 6);
  });

  it("keeps every diagonal tile inside one 45 degree strip, 1 wide, of the whole staircase", () => {
    const w = world(stairs);
    for (const [x, z] of [[1, 1], [2, 1], [2, 2]] as const) {
      const tile = w.tile(x, z);
      const [, sx, sz] = flatFormOf(tile, w.at).split(":").map((v, i) => (i ? Number(v) : 0)) as [number, number, number];
      const p = flatFormGeometry(blockType("asphalt")!, `diag:${sx}:${sz}`).getAttribute("position");
      let low = Infinity, high = -Infinity;
      for (let i = 0; i < p.count; i++) {
        const d = (tile.x + p.getX(i)) - (tile.z + p.getZ(i));
        low = Math.min(low, d);
        high = Math.max(high, d);
      }
      // the staircase's centre line is x - z = 0.5; the strip is 1 wide across (√2 along an axis), and a tile reaches both edges of it
      expect(low).toBeCloseTo(0.5 - Math.SQRT1_2, 6);
      expect(high).toBeCloseTo(0.5 + Math.SQRT1_2, 6);
    }
  });

  it("drives a car along one straight 45 degree line through the staircase, heading along it", () => {
    const w = world(stairs);
    const T = (x: number, z: number) => w.tile(x, z) as unknown as Block;
    let lane = { tile: T(0, 0), dx: 1, dz: 0, width: 1, x: 0, z: 0.216 };
    const lanes = [lane];
    for (let i = 0; i < 6; i++) {
      const next = nextLane(lane, w.at as never)!;
      lanes.push(next);
      lane = next;
    }
    const routes = lanes.slice(0, -1).map((from, i) => routeOf({ from, to: lanes[i + 1]! }, w.at as never)!);
    expect(routes.every(Boolean)).toBe(true);
    // the pieces that are straight at 45 degrees (the diagonal tiles' halves) lie on one line x - z = const
    const line: number[] = [];
    let diagonals = 0;
    for (const route of routes) for (const piece of route.pieces) {
      if (piece.len < 0.1) continue;
      const [x0, z0, h0] = piece.at(0), [x1, z1, h1] = piece.at(1);
      if (Math.abs(h0 - Math.PI / 4) > 1e-9 || Math.abs(h1 - h0) > 1e-9) continue;
      diagonals++;
      // the nose is the way it moves
      expect(((x1 - x0) * Math.cos(h0) + (z1 - z0) * Math.sin(h0)) / piece.len).toBeCloseTo(1, 6);
      line.push(x0 - z0, x1 - z1);
    }
    expect(diagonals).toBe(6);
    for (const v of line) expect(v).toBeCloseTo(line[0]!, 6);
    // a link between two diagonal tiles has no length: the halves meet
    expect(routes[2]!.pieces[1]!.len).toBeLessThan(1e-9);
    expect(routes[3]!.pieces[1]!.len).toBeLessThan(1e-9);
    // and a car coming back runs the line the other way, on its own side (the other lane)
    const back = [...stairs].reverse();
    const wb = world(back);
    const Tb = (x: number, z: number) => wb.tile(x, z) as unknown as Block;
    let l = { tile: Tb(3, 3), dx: 0, dz: -1, width: 1, x: 3 + 0.216, z: 3 };
    const ls = [l];
    for (let i = 0; i < 6; i++) { l = nextLane(l, wb.at as never)!; ls.push(l); }
    const rb = ls.slice(0, -1).map((from, i) => routeOf({ from, to: ls[i + 1]! }, wb.at as never)!);
    const heads = rb.flatMap((r) => r.pieces.filter((p) => p.len > 0.1 && Math.abs(p.at(0)[2] - p.at(1)[2]) < 1e-9).map((p) => p.at(0)[2]));
    const diagonal = heads.filter((h) => Math.abs(h + 3 * Math.PI / 4) < 1e-6);
    expect(diagonal).toHaveLength(6);
    for (const h of diagonal) expect(h).toBeCloseTo(-3 * Math.PI / 4, 6);
  });
});

describe("2026-12-21 staircase built piece by piece (the engine's look cache)", () => {
  // the engine caches a piece's form and drops the cache of the pieces a change can touch (WorldEngine.touch): this repeats it, placing one
  // tile at a time and reading every form between placements, as the app does while a road is built
  const build = (reach: number, sidesOnly = false) => {
    const map = new Map<string, Cell>();
    const at = (x: number, y: number, z: number) => map.get(`${x},${y},${z}`);
    const looks = new Map<Cell, string>();
    const look = (c: Cell) => {
      if (!looks.has(c)) looks.set(c, flatFormOf(c as never, at as never));
      return looks.get(c)!;
    };
    let x = 0;
    let z = 0;
    for (let i = 0; i < 13; i++) {
      const c: Cell = { x, y: 1, z, type: "asphalt_line", rot: 0, id: i };
      map.set(`${x},1,${z}`, c);
      for (let dx = -reach; dx <= reach; dx++) for (let dz = -reach; dz <= reach; dz++) {
        if (sidesOnly && Math.abs(dx) + Math.abs(dz) > 1) continue;
        const n = at(x + dx, 1, z + dz);
        if (n) looks.delete(n);
      }
      for (const n of map.values()) look(n);
      if (i % 2 === 0) x++;
      else z++;
    }
    return [...map.values()].map(look);
  };
  it("shows diagonal pieces once the engine drops the looks FLAT_REACH cells around a change", () => {
    const forms = build(FLAT_REACH);
    expect(forms.filter((f) => f.startsWith("diag:")).length).toBeGreaterThanOrEqual(10);
    expect(forms.filter((f) => f.startsWith("curve:")).length).toBe(0);
  });
  it("would leave arcs in the middle of the staircase if only the four sides were dropped (as before)", () => {
    expect(build(1, true).filter((f) => f.startsWith("diag:")).length).toBeLessThan(10);
  });
});

describe("2026-12-21 round 5: where a straight road meets a run of diagonal pieces", () => {
  // east x5, then south/east steps, then east again: the owner's layout
  const layout = () => {
    const cells: Array<[number, number, string]> = [];
    let x = 0, z = 0;
    const go = (m: string) => { if (m === "E") x++; else z++; cells.push([x, z, "asphalt_line"]); };
    cells.push([0, 0, "asphalt_line"]);
    for (const m of "EEEEESESESESEEEEE") go(m);
    return world(cells);
  };

  it("draws the end tile of a run as the diagonal pieces are, its centre line meeting the straight road's in the middle of their side", () => {
    const w = layout();
    const form = (x: number, z: number) => flatFormOf(w.tile(x, z), w.at);
    for (const [x, z] of [[5, 0], [5, 1], [8, 4]] as const) expect(form(x, z)).toMatch(/^diag:/);
    expect(form(4, 0)).toBe("");
    expect(form(9, 4)).toBe("");
    // a dead end after the last step is such an end too
    const dead = world([[0, 0, "asphalt"], [1, 0, "asphalt"], [1, 1, "asphalt"], [2, 1, "asphalt"], [2, 2, "asphalt"], [3, 2, "asphalt"]]);
    for (const [x, z] of [[1, 0], [2, 1], [2, 2]] as const) expect(flatFormOf(dead.tile(x, z), dead.at)).toMatch(/^diag:/);
    // every dash of the centre line lies on one straight 45 degree line from the middle of one side to the middle of the other
    for (const sx of [1, -1]) for (const sz of [1, -1]) {
      const g = flatFormGeometry(blockType("asphalt_line")!, `diag:${sx}:${sz}`);
      const p = g.getAttribute("position");
      const paint = g.groups.find((group) => group.materialIndex === 0)!;
      for (let i = paint.start; i < paint.start + paint.count; i++) expect(Math.abs(p.getX(i) * sx + p.getZ(i) * sz - 0.5)).toBeLessThanOrEqual((3 / 64) * Math.SQRT2 + 1e-6);
    }
  });

  it("drives a car through the ramp with its heading easing from 0 to 45 degrees, with no jump into or out of the diagonal", () => {
    const w = layout();
    const at = w.at as never;
    // a car as the game drives it: lane by lane from the straight, through the ramp at (5, 0), along the stairs
    const lanes = [laneAt(w.tile(3, 0) as never, 1, 0, at)];
    for (let i = 0; i < 6; i++) lanes.push(nextLane(lanes[i]!, at)!);
    expect(lanes.map((l) => `${l.tile.x},${l.tile.z}`)).toEqual(["3,0", "4,0", "5,0", "5,1", "6,1", "6,2", "7,2"]);
    const route = routeOf({ from: lanes[1]!, to: lanes[2]! }, at)!;
    expect(route).toBeDefined();
    // the car's path across the ramp and on: no jump, the heading never turns by more than a few degrees per step
    let pos: readonly [number, number, number] | undefined;
    for (let k = 2; k < 5; k++) {
      const r = routeOf({ from: lanes[k - 1]!, to: lanes[k]! }, at)!;
      for (let s = 0; s <= r.length; s += 0.05) {
        const q = onRoute(r, s);
        if (pos && k > 2 && s === 0) expect(Math.hypot(q[0] - pos[0], q[1] - pos[1])).toBeLessThan(0.3);
        pos = q;
      }
    }
    const headings: number[] = [];
    let last: readonly [number, number, number] | undefined;
    const ramp = bendArc(w.tile(5, 0) as never, 1, 0, at)!;
    for (let t = 0; t <= 1.0001; t += 0.05) {
      const [x, z, h] = t <= 0.5 ? ramp.first.at(t * 2) : ramp.second.at((t - 0.5) * 2);
      if (last) expect(Math.hypot(x - last[0], z - last[1])).toBeLessThan(0.12);
      headings.push(h);
      last = [x, z, h];
    }
    expect(headings[0]).toBeCloseTo(0, 5);
    expect(headings[headings.length - 1]).toBeCloseTo(Math.PI / 4, 5);
    // the lane is off the middle and the way short, so the heading may swing a few degrees past 45 and back, never further
    for (const h of headings) {
      expect(h).toBeGreaterThanOrEqual(-1e-6);
      expect(h).toBeLessThanOrEqual(Math.PI / 4 + 0.15);
    }
    // it leaves where the diagonal piece beyond picks it up (a lane of the diagonal), and back the other way round
    const diag = bendArc(w.tile(5, 1) as never, 0, 1, at)!;
    expect(Math.hypot(ramp.out[0] - diag.entry[0], ramp.out[1] - diag.entry[1])).toBeLessThan(1e-6);
    expect(ramp.out[2]).toBeCloseTo(diag.out[2], 5);
    // and from the stairs back to the straight: the heading eases from 45 degrees to 0 and the car leaves square to the side
    const rev = bendArc(w.tile(5, 0) as never, 0, -1, at)!;
    expect(rev.exit).toEqual([-1, 0]);
    expect(rev.first.at(0)[2]).toBeCloseTo(-Math.PI * 3 / 4, 5);
    expect(rev.out[2]).toBeCloseTo(Math.PI, 5);
  });
});

describe("2026-12-22 pavement at 45 degrees", () => {
  const steps = (x: number, z: number, n: number, type: string): Array<[number, number, string]> => {
    const cells: Array<[number, number, string]> = [[x, z, type]];
    for (let i = 0; i < n; i++) cells.push([i % 2 ? x : ++x, i % 2 ? ++z : z, type]);
    return cells;
  };
  const formAt = (w: ReturnType<typeof world>, x: number, z: number) => flatFormOf(w.tile(x, z), w.at);

  it("cuts a staircase of any pavement, of mixed kinds too", () => {
    for (const id of ["sidewalk", "paving_grey", "paving_red", "garden_path", "cobble_pavers", "brick_path", "gravel_path", "marble_tiles", "terracotta_floor"]) {
      const w = world(steps(0, 0, 6, id));
      expect([1, 2, 3].map((i) => formAt(w, ...(steps(0, 0, 6, id)[i]!.slice(0, 2) as [number, number])))).toEqual([expect.stringMatching(/^diag:/), expect.stringMatching(/^diag:/), expect.stringMatching(/^diag:/)]);
    }
    const mixed = world(steps(0, 0, 6, "sidewalk").map(([x, z], i) => [x, z, i % 2 ? "cobble_pavers" : "sidewalk"]));
    expect(formAt(mixed, 1, 1)).toMatch(/^diag:/);
  });

  it("keeps squares, wide pavements and a single corner square", () => {
    const plaza = world(Array.from({ length: 25 }, (_, i) => [i % 5, Math.floor(i / 5), "paving_grey"] as [number, number, string]));
    for (let x = 0; x < 5; x++) for (let z = 0; z < 5; z++) expect(formAt(plaza, x, z)).toBe("");
    const corner = world([[0, 0, "sidewalk"], [1, 0, "sidewalk"], [1, 1, "sidewalk"]]);
    expect(formAt(corner, 1, 0)).toBe("");
    const wide = world([...steps(0, 0, 8, "sidewalk"), ...steps(0, 1, 8, "sidewalk"), ...steps(-1, 1, 8, "sidewalk")]);
    expect(formAt(wide, 1, 1)).toBe("");
  });

  it("does not cut against a wall", () => {
    const w = world([...steps(0, 0, 6, "sidewalk"), [2, 0, "stone_bricks"]]);
    expect(formAt(w, 1, 0)).toBe("");
  });

  it("does not cut against anything standing in the open cells or on the cut corner, however thin", () => {
    // the corner at (1,0) opens towards (2,0), (1,-1) and, between them, (2,-1)
    expect(formAt(world(steps(0, 0, 6, "sidewalk")), 1, 0)).toMatch(/^diag:/);
    for (const thing of ["glass_pane", "fence_wood", "door_wood"]) {
      expect(blockType(thing), thing).toBeDefined();
      for (const [x, z] of [[2, 0], [1, -1], [2, -1]] as const) expect(formAt(world([...steps(0, 0, 6, "sidewalk"), [x, z, thing]]), 1, 0)).toBe("");
    }
  });

  it("never cuts the floor of a room", () => {
    for (const id of ["oak_parquet", "walnut_parquet", "floorboards", "tatami", "slate_floor"]) {
      const cells = steps(0, 0, 6, id);
      const w = world(cells);
      expect(cells.map(([x, z]) => formAt(w, x, z))).toEqual(cells.map(() => ""));
    }
  });

  // a diagonal road on d = x - z in {0, 1}; d = 2 and 3 lie on one side of it, d = -1 on the other
  const road = steps(0, 0, 10, "asphalt_line");

  it("cuts nothing off a pavement laid with two tiles per step where the second one stands; that one shows only its corner", () => {
    const w = world([...road, ...steps(2, 0, 8, "sidewalk")]);
    expect(formAt(w, 4, 1)).toMatch(/^tip:-?1:-?1$/);
    // the tile beside the road: a corner given to the road, a flap on both road sides, none over the second tile, its own outer corner cut
    const inner = formAt(w, 3, 1);
    expect(inner).toMatch(/^\+\d{16}$/);
    const part = (k: number) => [...inner.slice(1 + 4 * k, 5 + 4 * k)].filter((c) => c !== "0").length;
    expect([part(0), part(1), part(2), part(3)]).toEqual([1, 2, 0, 1]);
    // the road itself is drawn as without the pavement
    expect(formAt(w, 3, 3)).toMatch(/^diag:/);
  });

  /** how many top triangles of these tiles, drawn in their place and turn, lie over a point */
  const over = (w: ReturnType<typeof world>) => {
    const tris: Array<{ road: boolean; p: number[] }> = [];
    for (const c of w.map.values()) {
      const t = blockType(c.type)!;
      const form = flatFormOf(c as never, w.at as never);
      const p = (form ? flatFormGeometry(t, form) : shapeGeometry(t)).getAttribute("position");
      const [cos, sin] = [[1, 0], [0, 1], [-1, 0], [0, -1]][c.rot & 3]! as [number, number];
      for (let i = 0; i < p.count; i += 3) {
        const k = [i, i + 1, i + 2];
        if (k.some((j) => p.getY(j) < 0.05)) continue;
        // a piece turned `rot` quarter turns about y: x' = x cos + z sin, z' = z cos - x sin
        tris.push({ road: t.id.startsWith("asphalt"), p: k.flatMap((j) => [c.x + p.getX(j) * cos + p.getZ(j) * sin, c.z + p.getZ(j) * cos - p.getX(j) * sin]) });
      }
    }
    return (x: number, z: number, road: boolean) => tris.filter((t) => {
      if (t.road !== road) return false;
      const [ax, az, bx, bz, cx, cz] = t.p as [number, number, number, number, number, number];
      const s1 = (bx - ax) * (z - az) - (bz - az) * (x - ax), s2 = (cx - bx) * (z - bz) - (cz - bz) * (x - bx), s3 = (ax - cx) * (z - cz) - (az - cz) * (x - cx);
      return (s1 > 0 && s2 > 0 && s3 > 0) || (s1 < 0 && s2 < 0 && s3 < 0);
    }).length;
  };

  it("D221: a road and its pavements are exactly as wide at 45 degrees as straight, with no gap and nothing drawn twice, every way round", () => {
    // a straight road into a diagonal one into a straight one, with a pavement on each side: one tile per step or two
    const line: Array<[number, number]> = [[-4, 0], [-3, 0], [-2, 0], [-1, 0], [0, 0], [0, 1], [1, 1], [1, 2], [2, 2], [2, 3], [3, 3], [4, 3], [5, 3], [6, 3]];
    const above = { one: [[-4, -1], [-3, -1], [-2, -1], [-1, -1], [0, -1], [1, 0], [2, 1], [3, 2], [4, 2], [5, 2], [6, 2]], two: [[1, -1], [2, 0], [3, 1]] };
    const below = { one: [[-4, 1], [-3, 1], [-2, 1], [-1, 1], [0, 2], [1, 3], [2, 4], [3, 4], [4, 4], [5, 4], [6, 4]], two: [[-1, 2], [0, 3], [1, 4]] };
    // its centre line: the two turns are in the middle of the sides between the straight and the diagonal tiles
    const P = [-0.5, 0] as const, Q = [2.5, 3] as const;
    const offset = (x: number, z: number): number => {
      const k = Math.SQRT1_2;
      const beforeP = (x - P[0]) * (1 + k) + (z - P[1]) * k < 0, afterQ = (x - Q[0]) * (1 + k) + (z - Q[1]) * k > 0;
      return beforeP ? z : afterQ ? z - 3 : (z - P[1] - (x - P[0])) * k;
    };
    let random = 7;
    const rnd = () => ((random = (random * 48271) % 2147483647) / 2147483647);
    for (let turn = 0; turn < 4; turn++) for (const mirror of [false, true]) for (const two of [false, true]) {
      const map = (x: number, z: number): [number, number] => {
        let [a, b] = [x, mirror ? -z : z];
        for (let i = 0; i < turn; i++) [a, b] = [-b, a];
        return [a + 0, b + 0];
      };
      const pavement = [...above.one, ...below.one, ...(two ? [...above.two, ...below.two] : [])];
      const w = world([
        ...line.map(([x, z]) => [...map(x, z), "asphalt_line", Math.floor(rnd() * 4)] as [number, number, string, number]),
        ...pavement.map(([x, z]) => [...map(x!, z!), "sidewalk", Math.floor(rnd() * 4)] as [number, number, string, number]),
      ]);
      const count = over(w);
      for (let i = 0; i < 700; i++) {
        const x = -4 + rnd() * 10, z = -2.5 + rnd() * 8;
        const o = Math.abs(offset(x, z));
        if (Math.abs(o - 0.5) < 0.004 || Math.abs(o - 1.5) < 0.004) continue;
        const [a, b] = map(x, z);
        const where = `turn ${turn} mirror ${mirror} two ${two} at ${x.toFixed(2)},${z.toFixed(2)}`;
        expect(count(a, b, true), `road, ${where}`).toBe(o < 0.5 ? 1 : 0);
        expect(count(a, b, false), `pavement, ${where}`).toBe(o > 0.5 && o < 1.5 ? 1 : 0);
      }
    }
  });

  it("reaches as far as FLAT_REACH: a road laid after the pavement still changes it", () => {
    const map = new Map<string, Cell>();
    const at = (x: number, y: number, z: number) => map.get(`${x},${y},${z}`);
    const looks = new Map<Cell, string>();
    const all = [...steps(2, 0, 8, "sidewalk"), ...road];
    all.forEach(([x, z, type], id) => {
      const c = { x, y: 1, z, type, rot: 0, id };
      map.set(`${x},1,${z}`, c);
      for (let dx = -FLAT_REACH; dx <= FLAT_REACH; dx++) for (let dz = -FLAT_REACH; dz <= FLAT_REACH; dz++) {
        const n = at(x + dx, 1, z + dz);
        if (n) looks.delete(n);
      }
      for (const n of map.values()) if (!looks.has(n)) looks.set(n, flatFormOf(n as never, at as never));
    });
    for (const c of map.values()) expect(looks.get(c)).toBe(flatFormOf(c as never, at as never));
  });
});
