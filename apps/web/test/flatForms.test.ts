import { describe, expect, it } from "vitest";
import { Ray, Vector3 } from "three";
import { SailingShip, Ufo } from "../src/world/rareSights";
import { blockType, buildShapeError } from "@typeguru/core";
import { Birds } from "../src/world/ambient";
import { FLAT_REACH, flatFormOf, roadBend } from "../src/world/flatForms";
import { flatFormGeometry, shapeGeometry } from "../src/world/shapes";
import { connectedRoad, laneAt, MIN_NETWORK, nextLane, onRoute, routeOf } from "../src/world/streetLife";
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
    expect(flatFormOf(marked.tile(0, 0), marked.at)).toMatch(/^turn:/);
    // an unmarked one has nothing to turn: the plain tile
    expect(flatFormOf(w.tile(0, 0), w.at)).toBe("");
    const zebra = world([[0, 0, "crosswalk"], [1, 0, "asphalt"], [0, -1, "asphalt"]]);
    expect(flatFormOf(zebra.tile(0, 0), zebra.at)).toBe("");
  });

  it("names the corner in the piece's own frame, so a turned piece keeps its place", () => {
    // the neighbours at +x and +z
    const a = world([[0, 0, "asphalt_line", 0], [1, 0, "asphalt"], [0, 1, "asphalt"]]);
    expect(flatFormOf(a.tile(0, 0), a.at)).toBe("turn:1:1");
    // a quarter turn: the world +x side is the piece's own -z side (turn 1 maps local -z to world -x... checked through the neighbours)
    const b = world([[0, 0, "asphalt_line", 1], [1, 0, "asphalt"], [0, 1, "asphalt"]]);
    const form = flatFormOf(b.tile(0, 0), b.at);
    expect(form).toMatch(/^turn:-?1:-?1$/);
    expect(form).not.toBe("turn:1:1");
  });

  it("D225: a turning road keeps its whole square, so no gap opens against the pavement; its line runs from side to side at 45 degrees", () => {
    for (const id of ["asphalt_line", "asphalt_yellow_line"]) {
      const g = flatFormGeometry(blockType(id)!, "turn:1:-1");
      const p = g.getAttribute("position");
      let area = 0;
      for (let i = 0; i < p.count; i += 3) {
        if ([0, 1, 2].some((k) => p.getY(i + k) < 0.1)) continue;
        area += Math.abs((p.getX(i + 1) - p.getX(i)) * (p.getZ(i + 2) - p.getZ(i)) - (p.getX(i + 2) - p.getX(i)) * (p.getZ(i + 1) - p.getZ(i))) / 2;
      }
      expect(area).toBeCloseTo(1, 6);
      const paint = g.groups.find((group) => group.materialIndex === 0)!;
      expect(paint.count).toBeGreaterThan(0);
      for (let i = paint.start; i < paint.start + paint.count; i++) expect(Math.abs(p.getX(i) - p.getZ(i) - 0.5)).toBeLessThanOrEqual((3 / 64) * Math.SQRT2 + 1e-6);
      g.computeBoundingBox();
      expect(g.boundingBox!.min.toArray().map((v) => Math.round(v * 1e6) / 1e6)).toEqual([-0.5, 0, -0.5]);
      expect(g.boundingBox!.max.toArray().map((v) => Math.round(v * 1e6) / 1e6)).toEqual([0.5, 0.125, 0.5]);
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
  it("turns the line only in a true L bend: the cell between the two roads must be no road", () => {
    // the end of a road three tiles wide stays square, whatever its corner tile's neighbours
    const wide = world([[0, 0, "asphalt_line"], [0, 1, "asphalt"], [0, -1, "asphalt"], [1, 0, "asphalt_line"], [1, 1, "asphalt"], [1, -1, "asphalt"]]);
    for (const z of [-1, 0, 1]) expect(flatFormOf(wide.tile(0, z), wide.at)).toBe("");
    // a wide road that turns keeps its line straight, a single-tile L turns it
    const turn = world([[0, 0, "asphalt"], [1, 0, "asphalt"], [0, 1, "asphalt"], [1, 1, "asphalt"], [2, 0, "asphalt"], [0, 2, "asphalt"]]);
    expect(flatFormOf(turn.tile(1, 1), turn.at)).toBe("");
    const bend = world([[0, 0, "asphalt_line"], [1, 0, "asphalt"], [0, 1, "asphalt"]]);
    expect(flatFormOf(bend.tile(0, 0), bend.at)).toMatch(/^turn:/);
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
    // D27f: its spin has its own phase: a click long after the page opened does not whirl it
    ufo.poke(down(at.x, at.y, at.z), Infinity);
    let turn = ufo["craft"].rotation.y;
    for (let i = 1; i <= 10; i++) {
      ufo.update(0.016, 900 + i * 0.016, () => null, () => 1);
      expect(Math.abs(ufo["craft"].rotation.y - turn)).toBeLessThan(0.2);
      turn = ufo["craft"].rotation.y;
    }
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

describe("D229: a sight ends for nobody's eyes only", () => {
  const way = () => ({ from: new Vector3(-20, 0, 0), dir: new Vector3(1, 0, 0), length: 40 });
  const voyage = (seen: () => (p: Vector3) => boolean, steer?: (at: Vector3, heading: number) => number) => {
    const ship = new SailingShip();
    ship["wait"] = 0;
    return { ship, at: ship["ship"].position, sail: (s: number) => { for (let t = 0; t < s; t += 0.25) ship.update(0.25, t, way, 0, (p) => seen()(p), steer); } };
  };

  it("one that nobody saw ends when the view has gone, and comes again soon", () => {
    let seen = (p: Vector3) => Math.abs(p.x) < 15;
    const { ship, sail } = voyage(() => seen);
    sail(3);
    expect(ship.sailing).toBe(true);
    seen = () => false;
    sail(1.5);
    expect(ship.sailing).toBe(false);
    expect(ship["wait"]).toBeLessThan(31);
    // the view comes back over the way it has already gone: it is not kept waiting for that
    let late = () => false;
    const other = voyage(() => late);
    other.ship["wait"] = 0;
    other.ship.update(0.25, 0, way, 0, () => true);
    other.ship["voyage"]!.travelled = 41;
    late = () => false;
    other.ship.update(0.25, 0, way, 0, (p) => p.x < 15);
    expect(other.ship.sailing).toBe(false);
  });

  it("one that was seen goes on past the edge and the end of its way while the player follows, and for a minute out of the view", () => {
    let middle = 0;
    const { ship, at, sail } = voyage(() => (p) => Math.abs(p.x - middle) < 15);
    sail(30); // out of the view, on its way
    expect(at.x).toBeGreaterThan(15);
    expect(ship.sailing).toBe(true);
    for (let i = 0; i < 100; i++) { middle = at.x; sail(1); }
    // far past the end of its way (x = 20), without a jump
    expect(at.x).toBeGreaterThan(130);
    expect(ship.sailing).toBe(true);
    expect(ship["ship"].scale.x).toBe(1);
    middle = -500;
    sail(50);
    expect(ship.sailing).toBe(true);
    sail(15);
    expect(ship.sailing).toBe(false);
    expect(ship["wait"]).toBeGreaterThan(500);
  });

  it("a followed ship turns aside gently where the sea ends", () => {
    // the sea ends at x = 40: the course is changed 14 cells before it
    const { at, ship, sail } = voyage(() => () => true, (p, heading) => (p.x > 26 ? 0 : heading));
    const track: Array<[number, number]> = [];
    for (let i = 0; i < 400; i++) { sail(0.25); track.push([at.x, at.z]); }
    expect(ship.sailing).toBe(true);
    expect(Math.max(...track.map(([x]) => x))).toBeLessThan(33);
    expect(at.z).toBeGreaterThan(40);
    for (let i = 1; i < track.length; i++) expect(Math.hypot(track[i]![0] - track[i - 1]![0], track[i]![1] - track[i - 1]![1])).toBeLessThan(0.4);
  });

  it("birds and the saucer fly on while they are seen", () => {
    const birds = new Birds();
    birds["wait"] = 0;
    for (let i = 0; i < 300; i++) birds.update(0.1, i * 0.1, way, () => true);
    expect(birds.flying).toBe(true);
    expect(birds["flock"]!.travelled).toBeGreaterThan(160);
    const ufo = new Ufo();
    ufo["wait"] = 0;
    // it is gone only when it has left the view, however wide
    let last = 0;
    for (let i = 0; i < 1200 && (i === 0 || ufo["visit"]); i++) {
      ufo.update(0.05, i * 0.05, () => ({ ...way(), from: new Vector3(-20, 20, 0) }), () => 1, (p) => p.x < 100);
      if (ufo["visit"]) last = ufo["craft"].position.x;
    }
    expect(ufo["visit"]).toBeNull();
    expect(last).toBeGreaterThan(100);
  });
});

describe("D229: a road built as a staircase", () => {
  const stairs: Array<[number, number, string]> = [[0, 0, "asphalt_line"], [1, 0, "asphalt_line"], [1, 1, "asphalt_line"], [2, 1, "asphalt_line"], [2, 2, "asphalt_line"], [3, 2, "asphalt_line"], [3, 3, "asphalt_line"]];

  it("stays a staircase of square turns, and a pavement beside it stays whole", () => {
    const w = world(stairs);
    const forms = stairs.map(([x, z]) => flatFormOf(w.tile(x, z), w.at));
    expect(forms.slice(1, -1).every((f) => f.startsWith("turn:"))).toBe(true);
    const plain = world(stairs.map(([x, z]) => [x, z, "asphalt"]));
    for (const [x, z] of stairs) expect(flatFormOf(plain.tile(x, z), plain.at)).toBe("");
    // one tile a step on each side
    const paved = world([...stairs, [2, 0, "sidewalk"], [3, 1, "sidewalk"], [0, 1, "sidewalk"], [1, 2, "sidewalk"]]);
    for (const [x, z] of [[2, 0], [3, 1], [0, 1], [1, 2]] as const) expect(flatFormOf(paved.tile(x, z), paved.at)).toBe("");
  });

  it("is driven bend by bend, without a jump", () => {
    const w = world(stairs);
    const at = w.at as never;
    const lanes = [laneAt(w.tile(0, 0) as never, 1, 0, at)];
    for (let i = 0; i < 6; i++) lanes.push(nextLane(lanes[i]!, at)!);
    expect(lanes.map((l) => `${l.tile.x},${l.tile.z}`)).toEqual(stairs.map(([x, z]) => `${x},${z}`));
    let last: readonly [number, number, number] | undefined;
    for (let k = 1; k < lanes.length; k++) {
      const r = routeOf({ from: lanes[k - 1]!, to: lanes[k]! }, at)!;
      for (let s = 0; s <= r.length; s += 0.05) {
        const q = onRoute(r, s);
        if (last) expect(Math.hypot(q[0] - last[0], q[1] - last[1])).toBeLessThan(0.12);
        last = q;
      }
    }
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

  // a road laid corner to corner, x = z
  const road = Array.from({ length: 6 }, (_, i) => [i, i, "asphalt_line"] as [number, number, string]);

  it("cuts nothing off a pavement laid with two tiles per step where the second one stands; that one shows only its corner", () => {
    const w = world([...road, ...steps(1, 0, 8, "sidewalk")]);
    // the second tile: nothing but its outer corner is cut; the tile beside the road gives a corner to it
    expect(formAt(w, 3, 1)).toMatch(/^\+0000(1000|0100|0010|0001)0{16}$/);
    expect(formAt(w, 2, 1)).toMatch(/^\+\d{4}0000\d{16}$/);
    // the road itself is drawn as without the pavement
    expect(formAt(w, 3, 3)).toMatch(/^x:/);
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

  it("D225: a road laid corner to corner, one tile a step, is one straight 45 degree road, 1 wide, its pavements without a gap or an overlap", () => {
    const line: Array<[number, number]> = [[-4, 0], [-3, 0], [-2, 0], [-1, 0], [0, 0], [1, 1], [2, 2], [3, 3], [4, 3], [5, 3], [6, 3]];
    const above = { one: [[-4, -1], [-3, -1], [-2, -1], [-1, -1], [0, -1], [1, 0], [2, 1], [3, 2], [4, 2], [5, 2], [6, 2]], two: [[1, -1], [2, 0], [3, 1]] };
    const below = { one: [[-4, 1], [-3, 1], [-2, 1], [-1, 1], [0, 1], [1, 2], [2, 3], [3, 4], [4, 4], [5, 4], [6, 4]], two: [[0, 2], [1, 3], [2, 4]] };
    // the centre line turns in the middles of (0, 0) and (3, 3); half the diagonal road's width along an axis
    const h = Math.SQRT1_2, t = Math.tan(Math.PI / 8) / 2;
    // the edges of the road and of the pavements, above (the smaller z) and below, at x
    const roadTop = (x: number) => (x < t ? -0.5 : x < 3 + t ? x - h : 2.5), roadLow = (x: number) => (x < -t ? 0.5 : x < 3 - t ? x + h : 3.5);
    const top = (x: number) => (x < 0.5 ? -1.5 : x < 3.5 ? x - 2 : 1.5), low = (x: number) => (x < -0.5 ? 1.5 : x < 2.5 ? x + 2 : 4.5);
    let random = 11;
    const rnd = () => ((random = (random * 48271) % 2147483647) / 2147483647);
    for (let turn = 0; turn < 4; turn++) for (const mirror of [false, true]) for (const two of [false, true]) {
      const map = (x: number, z: number): [number, number] => {
        let [a, b] = [x, mirror ? -z : z];
        for (let i = 0; i < turn; i++) [a, b] = [-b, a];
        return [a + 0, b + 0];
      };
      const w = world([
        ...line.map(([x, z]) => [...map(x, z), "asphalt_line", Math.floor(rnd() * 4)] as [number, number, string, number]),
        ...[...above.one, ...below.one, ...(two ? [...above.two, ...below.two] : [])].map(([x, z]) => [...map(x!, z!), "sidewalk", Math.floor(rnd() * 4)] as [number, number, string, number]),
      ]);
      const count = over(w);
      for (let i = 0; i < 700; i++) {
        const x = -4 + rnd() * 10, z = -2.5 + rnd() * 8;
        const edges = [top(x), roadTop(x), roadLow(x), low(x)];
        if (edges.some((e) => Math.abs(z - e) < 0.006)) continue;
        const [a, b] = map(x, z);
        const where = `turn ${turn} mirror ${mirror} two ${two} at ${x.toFixed(2)},${z.toFixed(2)}`;
        const onRoad = z > edges[1]! && z < edges[2]!;
        expect(count(a, b, true), `road, ${where}`).toBe(onRoad ? 1 : 0);
        expect(count(a, b, false), `pavement, ${where}`).toBe(!onRoad && z > edges[0]! && z < edges[3]! ? 1 : 0);
      }
    }
  });

  it("D225: tiles that touch by a corner are joined only over open ground or pavement, and never beside another road", () => {
    const pair: Array<[number, number, string]> = [[0, 0, "asphalt"], [1, 1, "asphalt"]];
    expect(formAt(world(pair), 0, 0)).toMatch(/^x:1000:0110:0000$/);
    expect(formAt(world([...pair, [1, 0, "sidewalk"]]), 0, 0)).toMatch(/^x:1000:/);
    for (const thing of ["red_brick", "fence_wood", "oak_parquet", "crosswalk", "asphalt"]) expect(formAt(world([...pair, [1, 0, thing]]), 0, 0), thing).not.toMatch(/^x:/);
    // a crossing, a bike lane and pavement do not go on over a corner
    for (const other of ["crosswalk", "bike_lane", "sidewalk"]) expect(formAt(world([[0, 0, "asphalt"], [1, 1, other]]), 0, 0)).toBe("");
    // a wall beside the road keeps that corner of its tile whole
    expect(formAt(world([...pair, [-1, 1, "asphalt"], [0, -1, "red_brick"]]), 0, 0)).not.toMatch(/^x:\d{4}:1/);
    // a V keeps its pavement in one piece, cut on both sides
    const v = world([[-1, 0, "asphalt"], [0, 1, "asphalt"], [1, 0, "asphalt"], [0, 0, "sidewalk"]]);
    const p = flatFormGeometry(blockType("sidewalk")!, formAt(v, 0, 0)).getAttribute("position");
    let lowest = -1;
    for (let i = 0; i < p.count; i++) if (Math.abs(p.getX(i)) < 0.01) lowest = Math.max(lowest, p.getZ(i));
    expect(lowest).toBeCloseTo(1 - Math.SQRT1_2, 5);
  });

  it("reads no farther than FLAT_REACH, so the engine's kept looks are right after any change", () => {
    let random = 5;
    const rnd = () => ((random = (random * 48271) % 2147483647) / 2147483647);
    const kinds = ["asphalt", "asphalt_line", "sidewalk", "paving_grey", "crosswalk", "oak_parquet", "red_brick"];
    let far = 0;
    for (let round = 0; round < 1200; round++) {
      const size = 9, mid = 4, cells: Array<[number, number, string, number]> = [];
      // half of the rounds: a staircase of pavement or a corner to corner road through the middle, with noise round it
      const lay = new Map<string, string>();
      for (let x = 0; x < size; x++) for (let z = 0; z < size; z++) if (rnd() < (round % 2 ? 0.12 : 0.5)) lay.set(`${x},${z}`, kinds[Math.floor(rnd() * kinds.length)]!);
      if (round % 2) for (const [x, z] of round % 4 === 1 ? steps(0, 0, 16, "sidewalk") : road) lay.set(`${x},${z}`, round % 4 === 1 ? "sidewalk" : "asphalt");
      for (const [k, type] of lay) { const [x, z] = k.split(",").map(Number) as [number, number]; cells.push([x, z, type, Math.floor(rnd() * 4)]); }
      const before = world(cells);
      const without = world(cells.filter(([x, z]) => x !== mid || z !== mid));
      for (const [x, z] of cells) {
        const d = Math.max(Math.abs(x - mid), Math.abs(z - mid));
        if (!d || flatFormOf(before.tile(x, z), before.at) === flatFormOf(without.tile(x, z), without.at)) continue;
        far = Math.max(far, d);
        expect(d).toBeLessThanOrEqual(FLAT_REACH);
      }
    }
    expect(far).toBe(FLAT_REACH);
  });
});

describe("D27g: a road laid corner to corner that ends at a wide one", () => {
  it("leads onto it without sliding sideways across its width", () => {
    const diagonal = Array.from({ length: 6 }, (_, i) => [i, i, "asphalt"] as [number, number, string]);
    const across = Array.from({ length: 7 }, (_, i) => [6, i + 2, "asphalt"] as [number, number, string]);
    const w = world([...diagonal, ...across]);
    const at = w.at as never;
    const next = nextLane(laneAt(w.tile(5, 5) as never, Math.SQRT1_2, Math.SQRT1_2, at), at)!;
    expect(next.tile).toBe(w.tile(6, 5));
    expect(Math.hypot(next.x - next.tile.x, next.z - next.tile.z)).toBeLessThan(0.5);
  });
});
