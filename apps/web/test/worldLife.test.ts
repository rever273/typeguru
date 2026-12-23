import { afterEach, describe, expect, it, vi } from "vitest";
import { OrthographicCamera, Ray, Vector3 } from "three";
import { StreetLife, connectedRoad, junctionTurn, laneAt, nextLane, roadExits, windowFlightClear } from "../src/world/streetLife";
import { talents } from "../src/world/reactions";
import { Walkers } from "../src/world/walkers";
import { WorldLife, roofRoute } from "../src/world/worldLife";
import type { Block } from "../src/world/engine";

const tiles = [[0, 0], [1, 0], [1, 1], [1, 2], [1, 3], [1, 4], [1, 5], [1, 6]].map(([x, z]) => ({ x: x!, y: 1, z: z!, type: "sidewalk" }));
const clear = () => undefined;
const crowdOf = () => {
  const crowd = new Walkers();
  for (const tile of tiles) crowd.edit(tile, true, clear);
  return crowd;
};

afterEach(() => vi.restoreAllMocks());

describe("D173 walker looks", () => {
  it("dresses each walker by its code: the last digit the kind, the tens the colours", () => {
    const crowd = crowdOf();
    crowd.sync(3, clear, [7, 17, 3]);
    const people = crowd["people"] as { code: number; outfit: { style: string }; shirt: number }[];
    expect(people.map(p => p.code).sort()).toEqual([17, 3, 7]);
    const by = (code: number) => people.find(p => p.code === code)!;
    expect(by(7).outfit.style).toBe(by(17).outfit.style);
    expect(by(7).shirt).not.toBe(by(17).shirt);
    expect(by(3).outfit.style).not.toBe(by(7).outfit.style);
    // the same codes again keep the same people; one code leaving removes only its walker
    const kept = by(3);
    crowd.sync(2, clear, [3, 7]);
    expect(crowd["people"]).toHaveLength(2);
    expect(crowd["people"]).toContain(kept);
    crowd.dispose();
  });

  it("ten kinds for the ten digits", () => {
    const crowd = crowdOf();
    crowd.sync(10, clear, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    const styles = new Set((crowd["people"] as { outfit: { style: string } }[]).map(p => p.outfit.style));
    expect(styles.size).toBe(10);
    crowd.dispose();
  });

  it("a free walker claps; none claps when everybody is busy", () => {
    const crowd = crowdOf();
    crowd.sync(1, clear, [5]);
    expect(crowd.applaud()).toBe(true);
    expect(crowd["people"][0]!.gesture).toBe("clap");
    expect(crowd.applaud()).toBe(false);
    crowd.dispose();
  });
});

describe("D173 world life", () => {
  const camera = () => {
    const c = new OrthographicCamera(-10, 10, 10, -10, 0.1, 200);
    c.position.set(0, 50, 0.01);
    c.lookAt(0, 0, 0);
    c.updateMatrixWorld();
    return c;
  };

  it("applauds a letter once and only draws the latest firework when its shared location is in view", () => {
    let now = 120_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const life = new WorldLife();
    const walkers = { applaud: vi.fn(() => true) } as unknown as Walkers;
    const view = camera();
    life.notify({ letter: 1000 }, { kind: "medium", at: 61_000, x: 1, y: 14, z: 0 });
    life.update(0.05, view, clear, walkers, false);
    expect(walkers.applaud).toHaveBeenCalledTimes(1);
    expect(life["sparks"].visible).toBe(true);
    expect(life["burstKind"]).toBe("medium");
    now += 5_000;
    life.notify(undefined, { kind: "colorful", at: 121_000, x: 3, y: 16, z: 2 });
    for (let i = 0; i < 50; i++) life.update(0.05, view, clear, walkers, false);
    expect(life["burstKind"]).toBe("medium");
    now = 135_000;
    life.update(1, view, clear, walkers, false);
    expect(life["burstKind"]).toBe("colorful");
    expect(life["sparks"].visible).toBe(true);
    expect(life["sparks"].position.toArray()).toEqual([3, 16, 2]);
    view.position.x += 100;
    view.updateMatrixWorld();
    life.update(0.05, view, clear, walkers, false);
    expect(life["sparks"].visible).toBe(false);
    for (let i = 0; i < 80; i++) life.update(0.05, view, clear, walkers, false);
    expect(life["sparks"].visible).toBe(false);
    now += 15_000;
    life.notify({ letter: 1000 }, { kind: "small", at: 150_000, x: 3, y: 14, z: 2 });
    life.update(1, view, clear, walkers, false);
    life.update(1, camera(), clear, walkers, false);
    expect(life["sparks"].visible).toBe(false);
    expect(walkers.applaud).toHaveBeenCalledTimes(1);
    life.dispose();
  });

  it("holds right through a three-wide crossing in both directions, then merges onto a bridge", () => {
    const cells: Block[] = [];
    const add = (x: number, z: number, type: string, y = 1) => cells.push({ x, y, z, type, id: cells.length, rot: 1 });
    for (let x = 0; x < 14; x++) for (const z of [-1, 0, 1])
      add(x, z, x === 4 || x === 8 ? "crosswalk" : z === 0 ? "asphalt_line" : "asphalt");
    for (let x = 5; x <= 7; x++) for (const z of [-4, -3, -2, 2, 3, 4]) add(x, z, "asphalt");
    add(14, 0, "asphalt_line");
    add(15, 0, "bridge_wood", 0);
    add(16, 0, "bridge_wood", 0);
    add(17, 0, "asphalt_line");
    const at = (x: number, y: number, z: number) => cells.find(b => b.x === x && b.y === y && b.z === z);
    for (const d of [-1, 1]) {
      let lane = laneAt(at(d === 1 ? 0 : 13, 1, 0)!, d, 0, at);
      for (let i = 0; i < 13; i++) {
        lane = nextLane(lane, at)!;
        expect(lane.dx).toBe(d);
        expect(lane.z).toBeCloseTo(d * 0.88);
      }
      if (d === 1) for (let x = 14; x <= 17; x++) {
        lane = nextLane(lane, at)!;
        expect(lane.x).toBe(x);
        expect(lane.z).toBeCloseTo(0.216);
      }
      expect(nextLane(lane, at)).toBeUndefined();
    }
  });

  it.each([1, 2, 3])("chooses straight, right or left once across a %i-wide junction", width => {
    const cells = new Map<string, Block>();
    for (let x = -5; x <= 6; x++) for (let z = -5; z <= 6; z++) {
      if ((x < 0 || x >= width) && (z < 0 || z >= width)) continue;
      cells.set([x, z].join(), { x, y: 1, z, rot: 0, type: x === -1 ? "crosswalk" : "asphalt", id: cells.size });
    }
    const at = (x: number, y: number, z: number) => y === 1 ? cells.get([x, z].join()) : undefined;
    const before = laneAt(at(-1, 1, 0)!, 1, 0, at);
    expect(junctionTurn(before, at, () => 0.9)).toBeUndefined();
    const entry = nextLane(before, at)!;
    expect(junctionTurn(entry, at, () => 0.3)).toBeUndefined();
    const left = junctionTurn(entry, at, () => 0.9);
    const rolls = [0.8, 0.1];
    const near = junctionTurn(entry, at, () => rolls.shift()!)!;
    expect(near.at(-1)).toEqual(laneAt(at(0, 1, width)!, 0, 1, at));
    expect(left?.at(-1)).toEqual(laneAt(at(width - 1, 1, -1)!, 0, -1, at));
    expect(left).toHaveLength(width * 2 - 1);
    if (width > 1) expect(junctionTurn(nextLane(entry, at)!, at, () => 0.9)).toBeUndefined();
  });

  it("enters a wide road only at its ends, including when it narrows", () => {
    const row: Block[] = [];
    for (let x = -8; x <= 8; x++) for (const z of Math.abs(x) < 4 ? [0] : [-1, 0, 1])
      row.push({ x, y: 1, z, id: row.length, rot: 1, type: "asphalt" });
    const at = (x: number, y: number, z: number) => row.find(b => b.x === x && b.y === y && b.z === z);
    const street = new StreetLife();
    for (const b of row) street.edit(b, true);
    street.update(0.1, camera(), at);
    expect(Math.abs(street["cars"][0]!.from.x)).toBe(8);
    expect(street["cars"][0]!.from.dx).toBe(-Math.sign(street["cars"][0]!.from.x));
    street.dispose();
  });

  it("pauses traffic in overview and resumes the same car on zoom in", () => {
    const life = new WorldLife();
    const crowd = new Walkers();
    const view = camera();
    const road = Array.from({ length: 15 }, (_, id) => ({ id, x: id - 7, y: 1, z: 0, rot: 1, type: "asphalt" }));
    for (const b of road) life.edit(b, true);
    const tick = (close: boolean) => life.update(0.1, view,
      (x, y, z) => y === 1 && z === 0 ? road[x + 7] : undefined, crowd, close);
    const street = life["street"];
    tick(true);
    const car = street["cars"][0]!;
    const age = car.age;
    for (let i = 0; i < 50; i++) tick(false);
    expect(street.mesh.visible).toBe(false);
    expect(car.age).toBe(age);
    tick(true);
    expect(street.mesh.visible).toBe(true);
    expect(street["cars"][0]).toBe(car);
    expect(car.age).toBeCloseTo(age + 0.1);
    life.dispose();
    crowd.dispose();
  });

  it("enters from outside the frame when neither end is visible", () => {
    const street = new StreetLife();
    const road = Array.from({ length: 61 }, (_, id) => ({ id, x: id - 30, y: 1, z: 0, rot: 1, type: "asphalt" }));
    for (const b of road) street.edit(b, true);
    street.update(0.1, camera(), (x, y, z) => y === 1 && z === 0 ? road[x + 30] : undefined);
    const car = street["cars"][0]!;
    expect(Math.abs(car.from.x)).toBeGreaterThanOrEqual(10);
    expect(Math.abs(car.to.x)).toBeLessThan(10);
    street.dispose();
  });

  it("keeps a car alive past 45 seconds while it still has open road ahead", () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    const street = new StreetLife();
    const road = Array.from({ length: 120 }, (_, x) => ({ x, y: 1, z: 0, id: x, rot: 1, type: "asphalt" }));
    const at = (x: number, y: number, z: number) => y === 1 && z === 0 ? road[x] : undefined;
    for (const b of road) street.edit(b, true);
    const view = camera();
    view.zoom = 0.05;
    view.updateProjectionMatrix();
    street.update(0.1, view, at);
    const first = street["cars"][0]!;
    expect(first).toBeDefined();
    expect(first.from.x).toBe(119);
    street["spawnIn"] = 90;
    for (let i = 0; i < 470; i++) street.update(0.1, view, at);
    expect(street["cars"][0]).toBe(first);
    expect(first.age).toBeGreaterThan(45);
    street.dispose();
  });

  it("D225: a ring road whole in view, with no way in, still gets cars; more road holds more of them", () => {
    const ring = (n: number) => Array.from({ length: n * 4 }, (_, i) => {
      const side = Math.floor(i / n), k = i % n;
      const [x, z] = [[k, 0], [n, k], [n - k, n], [0, n - k]][side]!;
      return { id: i, x: x! - n / 2, y: 1, z: z! - n / 2, type: "asphalt", rot: 0 } as Block;
    });
    const cars = (blocks: Block[], seconds: number) => {
      const street = new StreetLife();
      const cells = new Map(blocks.map((b) => [`${b.x},${b.y},${b.z}`, b]));
      for (const b of blocks) street.edit(b, true);
      const view = camera();
      view.zoom = 0.2;
      view.updateProjectionMatrix();
      for (let t = 0; t < seconds; t += 0.1) street.update(0.1, view, (x, y, z) => cells.get(`${x},${y},${z}`));
      const n = street["cars"].length;
      street.dispose();
      return n;
    };
    expect(cars(ring(14), 30)).toBeGreaterThanOrEqual(3);
    // many streets: more than the six there were, and never more than the mesh holds
    const town = Array.from({ length: 12 }, (_, r) => Array.from({ length: 60 }, (_, i) => ({ id: r * 60 + i, x: i - 30, y: 1, z: r * 4 - 22, type: "asphalt", rot: 0 }) as Block)).flat();
    const many = cars(town, 40);
    expect(many).toBeGreaterThan(6);
    expect(many).toBeLessThanOrEqual(14);
  });

  it("D225: a car drives through a road laid corner to corner and out of its other end, along its lane at 45 degrees", () => {
    const line: Array<[number, number]> = [[-3, 0], [-2, 0], [-1, 0], [0, 0], [1, 1], [2, 2], [3, 3], [4, 3], [5, 3]];
    const cells = new Map(line.map(([x, z], id) => [`${x},1,${z}`, { id, x, y: 1, z, type: "asphalt", rot: 0 } as Block]));
    const at = (x: number, y: number, z: number) => cells.get(`${x},${y},${z}`);
    for (const way of [line, [...line].reverse()]) {
      let lane = laneAt(at(way[0]![0], 1, way[0]![1])!, Math.sign(way[1]![0] - way[0]![0]), 0, at);
      const tiles = [lane.tile];
      for (let i = 1; i < way.length; i++) {
        const from = lane;
        lane = nextLane(lane, at)!;
        tiles.push(lane.tile);
        // it moves where it points (within the few degrees of the shift between two lanes)
        const [vx, vz] = [lane.x - from.x, lane.z - from.z];
        expect((vx * lane.dx + vz * lane.dz) / Math.hypot(vx, vz)).toBeGreaterThan(0.98);
        // on its own side of the road, inside it
        if (Math.abs(lane.dx) < 0.9) expect(Math.abs((lane.x - lane.tile.x) * -lane.dz + (lane.z - lane.tile.z) * lane.dx)).toBeCloseTo(0.216, 6);
      }
      expect(tiles.map((t) => [t.x, t.z])).toEqual(way);
      expect(nextLane(lane, at)).toBeUndefined();
    }
    expect(connectedRoad(at(-3, 1, 0)!, at)).toBe(8);
  });

  it("routes traffic around a bend and clears cars at road ends and obstructions", () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    const street = new StreetLife();
    const row = tiles.slice(0, 8).map((tile, id) => ({ ...tile, id, rot: 0, type: id === 1 ? "crosswalk" : "asphalt" }));
    const at = (x: number, y: number, z: number) => row.find(b => b.x === x && b.y === y && b.z === z);
    for (const b of row) street.edit(b, true);
    expect(roadExits(row[1]!, row[0], at)).toEqual([row[2]]);
    const view = camera();
    street.update(0.1, view, at);
    expect(street.mesh.count).toBe(10);
    street["spawnIn"] = 1000;
    for (let i = 0; i < 120; i++) street.update(0.1, view, at);
    expect(street.mesh.visible).toBe(false);
    row.push({ ...row[2]!, y: 2, type: "van" });
    street.update(0.4, view, at);
    expect(street.mesh.visible).toBe(false);
    street.dispose();
  });

  it("keeps opposing walkers on their left and greets a click", () => {
    const crowd = crowdOf();
    crowd.sync(2, clear, [1, 2]);
    const [p, q] = crowd["people"];
    const paths = crowd["paths"];
    const a = paths.get("1,1,2")!, b = paths.get("1,1,3")!;
    Object.assign(p!, { from: a, to: b, progress: 0.5 });
    Object.assign(q!, { from: b, to: a, progress: 0.5 });
    crowd.step(0);
    const matrices = crowd["mesh"]!.instanceMatrix.array;
    expect(matrices[12]).toBeGreaterThan(1.19);
    expect(matrices[12 * 16 + 12]).toBeLessThan(0.81);
    expect(crowd.greet(new Ray(new Vector3(1.22, 5, 2.5), new Vector3(0, -1, 0)), Infinity)).toBe(true);
    expect(p!.gesture).toBe("wave");
    expect(q!.gesture).toBeNull();
    crowd.dispose();
  });

  it("renders two distinct reactions per outfit within the instance budget", () => {
    const crowd = crowdOf();
    crowd.sync(10, clear, Array.from({ length: 10 }, (_, i) => i));
    expect(new Set(Object.values(talents).flat()).size).toBe(20);
    for (const slot of [0, 1] as const) {
      for (const p of crowd["people"]) {
        p.gesture = talents[p.outfit.style][slot];
        p.duration = 2;
        p.elapsed = 0.8;
      }
      crowd.step(0.1);
      const mesh = crowd["mesh"]!;
      expect(mesh.count).toBeLessThanOrEqual(mesh.instanceMatrix.count);
      expect(mesh.instanceMatrix.array.every(Number.isFinite)).toBe(true);
    }
    crowd.dispose();
  });

  it("holds the wizard's original 3D letter at a readable angle halfway through the spin", () => {
    const crowd = crowdOf();
    crowd.sync(1, clear, [0]);
    const wizard = crowd["people"][0]!;
    wizard.gesture = "letter";
    wizard.duration = 1.8;
    crowd.step(.65);
    const letter = crowd["glyphs"][0]!.mesh;
    expect(letter.visible).toBe(true);
    expect(letter.scale.x).toBe(.75);
    letter.geometry.computeBoundingBox();
    expect(letter.geometry.boundingBox!.min.y).toBeGreaterThan(0);
    for (const yaw of [.7, -1.3]) {
      crowd.turnLetters(yaw);
      expect(letter.rotation.y - yaw).toBeCloseTo(.32);
      expect(letter.rotation.x).toBe(0);
      crowd.step(.2);
    }
    crowd.step(.6);
    crowd.turnLetters(.7);
    expect(letter.rotation.y - .7).toBeGreaterThan(.32);
    crowd.step(.3);
    expect(letter.visible).toBe(false);
    crowd.dispose();
  });

  it("a cat comes onto an open roof in view and leaves when something is built on it", () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    const life = new WorldLife();
    const roof: Block = { id: 1, x: 0, y: 1, z: 0, rot: 0, type: "roof_red" } as unknown as Block;
    const walkers = { applaud: () => false } as unknown as Walkers;
    let above: Block | undefined;
    const row = [roof, { ...roof, id: 3, x: 1 }, { ...roof, id: 4, x: 2 }];
    const at = (x: number, y: number, z: number) => x === 0 && y === 2 && z === 0 ? above : row.find(b => b.x === x && b.z === z && b.y === y);
    expect(roofRoute(roof, at)).toBeUndefined();
    row.push({ ...roof, id: 5, x: 2, z: 1, rot: 1 });
    expect(roofRoute(roof, at)).toHaveLength(4);
    for (const b of row) life.edit(b, true);
    life.update(15, camera(), at, walkers);
    // not yet: the first wait
    expect(life["cat"].visible).toBe(false);
    life.update(6, camera(), at, walkers);
    expect(life["cat"].visible).toBe(true);
    life["catTime"] = 6.2;
    life.update(0.1, camera(), at, walkers);
    expect(life["cat"].position.y).toBeGreaterThan(1.9);
    expect(life["cat"].scale.x).toBe(1);
    // a far view sends the cat away
    life.update(0.1, camera(), at, walkers, false);
    expect(life["cat"].visible).toBe(false);
    life["catTime"] = 0;
    life.update(0.1, camera(), at, walkers);
    expect(life["cat"].visible).toBe(true);
    above = { id: 2, x: 0, y: 2, z: 0, rot: 0, type: "stone" } as unknown as Block;
    life.update(0.1, camera(), at, walkers);
    expect(life["cat"].visible).toBe(false);
    life.dispose();
  });
});

describe("D173 walker cap", () => {
  it("never puts more walkers than the cap, sampling every kind", async () => {
    const { MAX_WALKERS } = await import("../src/world/walkers");
    const crowd = new Walkers();
    for (let x = 0; x < 100; x++) crowd.edit({ x, y: 1, z: 0, type: "sidewalk" }, true, clear);
    const codes = Array.from({ length: 3000 }, (_, i) => Math.floor(i / 30));
    crowd.sync(3000, clear, codes);
    const people = crowd["people"] as { code: number }[];
    expect(people).toHaveLength(MAX_WALKERS);
    expect(new Set(people.map(p => p.code % 10)).size).toBe(10);
    crowd.dispose();
  });
});

it("opens a window for a bird only towards a clear exterior flight path", () => {
  const window: Block = { id: 1, x: 0, y: 2, z: 0, rot: 1, type: "window_white" };
  const solidAt = (x: number, y: number, z: number) =>
    (a: number, b: number, c: number) => a === x && b === y && c === z
      ? { id: 2, x, y, z, rot: 0, type: "red_brick" } : undefined;
  expect(windowFlightClear(window, clear)).toBe(true);
  expect(windowFlightClear(window, solidAt(1, 5, 0))).toBe(false);
  expect(windowFlightClear(window, solidAt(3, 3, 0))).toBe(false);
  expect(windowFlightClear(window, solidAt(-1, 3, 0))).toBe(true);
});
