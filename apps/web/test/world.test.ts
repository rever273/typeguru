import { describe, expect, it, vi } from "vitest";
import { planWalk, Walkers, walkways } from "../src/world/walkers";
import { portalRects } from "../src/world/portals";
import { Fog, Vector3, OrthographicCamera } from "three";
import { BLOCK_CATEGORIES, BLOCK_TYPES, packChunk, unpackChunk } from "@typeguru/core";
import { WORLD_TILE_CHUNKS, type WorldChangeTuple, type WorldChanges } from "@typeguru/contracts";
import { LANGUAGES } from "../src/i18n";
import { resources } from "../src/i18n/allResources";
import { isPendingId, PENDING_BASE, WorldSync, type SyncBlock } from "../src/world/sync";
import { cornerGeometry, shapeGeometry } from "../src/world/shapes";
import { cornerOf, type Placed } from "../src/world/corners";
import { cornerLight, groundHaze, landShade, plantPose, RING, tuftAt, variesBySite, warmCorners } from "../src/world/ambient";

it("keeps the target clear and the far ground visible at every supported zoom and tilt", () => {
  const fog = new Fog(0xffffff);
  for (const zoom of [0.2, 1, 5]) for (const polar of [0.25, 0.85, 1.22]) {
    groundHaze(fog, 115, polar, 15 / zoom);
    const edge = 115 + (15 / zoom) * Math.tan(polar);
    expect(fog.near).toBeGreaterThan(115);
    expect(fog.far).toBeGreaterThan(edge);
    if (zoom <= 1 && polar >= 0.85) expect(fog.near).toBeLessThan(edge);
  }
});

describe("sidewalk walkers", () => {
  it("joins mixed paving and pauses at a tile before resuming", () => {
    const crowd = new Walkers();
    const random = vi.spyOn(Math, "random").mockReturnValue(0.1);
    try {
      const path = ["sidewalk", "crosswalk", "paving_red", "garden_path", "sidewalk", "paving_red", "garden_path", "sidewalk"].map((type, x) => ({ type, x, y: 1, z: 0 }));
      for (const tile of path) crowd.edit(tile, true, clear);
      crowd.sync(1, clear);
      const mesh = crowd.group.children[0] as import("three").InstancedMesh;
      // Track the foot, since the torso moves during the gesture.
      const x = () => mesh.instanceMatrix.array[3 * 16 + 12];
      for (let i = 0; i < 18; i++) crowd.step(0.1);
      const stopped = x();
      const pose = mesh.instanceMatrix.array.slice();
      for (let i = 0; i < 8; i++) crowd.step(0.1);
      expect(x()).toBe(stopped);
      expect(mesh.instanceMatrix.array).not.toEqual(pose);
      for (let i = 0; i < 14; i++) crowd.step(0.1);
      expect(x()).not.toBe(stopped);
      // Even when every roll triggers a gesture, walk straight through the next tile.
      for (let i = 0; i < 20; i++) crowd.step(0.1);
      expect(x()! - stopped!).toBeGreaterThan(1.1);
      crowd.edit(path[1]!, false, clear);
      crowd.edit({ ...path[1]!, type: "asphalt" }, true, clear);
      crowd.sync(1, clear);
      expect(mesh.count).toBe(0);
    } finally {
      random.mockRestore();
      crowd.dispose();
    }
  });
  const tiles = [[0, 0], [1, 0], [1, 1], [1, 2], [1, 3], [1, 4], [1, 5], [1, 6], [4, 4]].map(([x, z]) => ({ x: x!, y: 1, z: z!, type: "sidewalk" }));
  const clear = () => undefined;
  it.each([["wave", 0.1], ["talk", 0.8]] as const)("ends a paired %s when the other walker leaves", (action, roll) => {
    const crowd = new Walkers();
    for (const tile of tiles) crowd.edit(tile, true, clear);
    crowd.sync(2, clear);
    const [a, b] = crowd["people"];
    const paths = crowd["paths"];
    const straight = { offsetX: 0, offsetZ: 0, progress: 0 };
    Object.assign(a!, straight, { from: paths.get("0,1,0"), to: paths.get("1,1,0") });
    Object.assign(b!, straight, { from: paths.get("1,1,0"), to: paths.get("0,1,0") });
    const random = vi.spyOn(Math, "random").mockReturnValue(roll);
    try {
      crowd["stop"](a!);
      expect(a!.gesture).toBe(action);
      expect(b!.gesture).toBe(action);
      expect(Math.abs(a!.facing - b!.facing)).toBeCloseTo(Math.PI);
      crowd.sync(1, clear);
      expect(a!.gesture).toBeNull();
      expect(a!.cooldown).toBeGreaterThanOrEqual(8);
      crowd["stop"](a!);
      if (roll === 0.8) {
        expect(a!.gesture).toBe("type");
        crowd.step(0.1);
        expect((crowd.group.children[0] as import("three").InstancedMesh).count).toBe(16);
      }
    } finally {
      random.mockRestore();
      crowd.dispose();
    }
  });
  it.each(["bench", "door_wood", "door_glass", "door_red"])("approaches a nearby %s and resumes when removed", type => {
    const crowd = new Walkers();
    const random = vi.spyOn(Math, "random").mockReturnValue(0.1);
    const item = { x: 1, y: 1, z: -1, rot: 0, type };
    const at = (x: number, y: number, z: number) => x === 1 && y === 1 && z === -1 ? item : undefined;
    try {
      for (const tile of tiles) crowd.edit(tile, true, at);
      crowd.sync(1, at);
      const mesh = crowd.group.children[0] as import("three").InstancedMesh;
      const body = mesh.count;
      for (let i = 0; i < 31; i++) crowd.step(0.1);
      expect(mesh.instanceMatrix.array[14]).toBeLessThan(-0.65);
      if (type === "bench") {
        // a roll under one half: the walker sits with a small typewriter (four seated-leg boxes and four of the machine)
        expect(crowd["people"][0]!.machine).toBe(true);
        expect(mesh.count).toBe(body + 8);
        for (let i = 0; i < 95; i++) crowd.step(0.1);
        expect(mesh.count).toBe(body + 8);
      }
      crowd.edit(item, false, clear);
      crowd.sync(1, clear);
      expect(mesh.count).toBe(body);
      expect(mesh.instanceMatrix.array[14]).toBeGreaterThan(-0.25);
    } finally {
      random.mockRestore();
      crowd.dispose();
    }
  });
  it("turns corners and rejects isolated, blocked and disconnected tiles", () => {
    const paths = walkways(tiles, clear);
    expect(paths.size).toBe(8);
    expect(paths.get("1,1,0")?.neighbours).toHaveLength(2);
    expect(walkways(tiles, (x, y, z) => x === 1 && y === 2 && z === 0).size).toBe(0);
  });
  it("D202: a door joins a home's floor to the street outside, but not to tiles at its sides", () => {
    // a street along z = 0 (x 0..9), the door at (4, 1, -1) facing +z, a 3x3 parquet room behind it (z -2..-4)
    const street = Array.from({ length: 10 }, (_, x) => ({ x, y: 1, z: 0 }));
    const room = [3, 4, 5].flatMap(x => [-2, -3, -4].map(z => ({ x, y: 1, z })));
    const side = { x: 3, y: 1, z: -1 };
    const door = { x: 4, y: 1, z: -1, rot: 0 };
    const none = () => undefined;
    expect(walkways([...street, ...room], none).has("4,1,-3")).toBe(true);
    const joined = walkways([...street, ...room, side], none, [door]);
    expect(joined.get("4,1,-1")?.neighbours.map(n => `${n.x},${n.z}`).sort()).toEqual(["4,-2", "4,0"]);
    // without a floor on both sides a door is no way through
    expect(walkways(street, none, [door]).has("4,1,-1")).toBe(false);
  });
  it("walks past mailboxes and traffic lights without crossing their centres", () => {
    const crowd = new Walkers();
    const pavement = Array.from({ length: 12 }, (_, x) => ({ x, y: 1, z: 0, type: "sidewalk" }));
    const at = (x: number, y: number, z: number) => {
      if (y !== 2 || z !== 0 || x !== 3 && x !== 4) return undefined;
      return { x, y, z, type: x === 3 ? "mailbox" : "traffic_light", rot: 0 };
    };
    const random = vi.spyOn(Math, "random").mockReturnValue(0);
    try {
      for (const tile of pavement) crowd.edit(tile, true, at);
      crowd.sync(1, at);
      const mesh = crowd.group.children[0] as import("three").InstancedMesh;
      let passed = false;
      for (let i = 0; i < 180; i++) {
        crowd.step(0.1);
        const x = mesh.instanceMatrix.array[12]!;
        const z = mesh.instanceMatrix.array[14]!;
        if (x > 4.5) passed = true;
        if (Math.min(Math.abs(x - 3), Math.abs(x - 4)) < 0.2) expect(z).toBeGreaterThan(0.3);
      }
      expect(passed).toBe(true);
    } finally {
      random.mockRestore();
      crowd.dispose();
    }
  });

  it("D225: people without a home walk where the view is, come back when it moves on, and are not drawn out of it", () => {
    const crowd = new Walkers();
    // two streets far apart
    const street = (z: number) => Array.from({ length: 60 }, (_, x) => ({ x: x - 30, y: 1, z, type: "sidewalk" }));
    const camera = new OrthographicCamera(-16, 16, 9, -9, 0.1, 500);
    const look = (z: number) => { camera.position.set(40, 60, z + 50); camera.lookAt(0, 1, z); camera.updateMatrixWorld(); };
    const none = () => undefined;
    for (const tile of [...street(0), ...street(200)]) crowd.edit(tile, true, none);
    look(0);
    crowd.setView(camera);
    crowd.sync(6, none);
    type P = { from: { x: number; z: number }; unseen?: boolean };
    const people = () => crowd["people"] as unknown as P[];
    const near = (z: number) => people().filter((p) => p.from.z === z && p.unseen === false).length;
    // people stop for a chat or a bench on the way: all of them are there within a while, not at a given second
    const arrive = (z: number) => { for (let t = 0; t < 120 && near(z) < 6; t += 0.1) crowd.step(0.1); return near(z); };
    const run = (s: number) => { for (let t = 0; t < s; t += 0.1) crowd.step(0.1); };
    try {
      crowd.group.visible = true;
      expect(arrive(0)).toBe(6);
      expect(people().every((p) => p.unseen === false)).toBe(true);
      // the view goes to the other street: nobody left behind is drawn, then they walk in there
      look(200);
      crowd.step(0.1);
      const behind = people().map((p) => p.from.z === 0);
      expect(behind.filter(Boolean).length).toBeGreaterThan(2);
      expect(people().every((p, i) => !behind[i] || p.unseen)).toBe(true);
      const drawn = (crowd.group.children[0] as import("three").InstancedMesh).instanceMatrix.array;
      expect(Math.max(...Array.from(drawn.slice(0, 6 * 12 * 16)).map((v, i) => (i % 16 < 3 && behind[Math.floor(i / (12 * 16))] ? Math.abs(v) : 0)))).toBe(0);
      expect(arrive(200)).toBe(6);
      // far out they are specks: nobody is moved
      camera.zoom = 0.2;
      camera.updateProjectionMatrix();
      look(-2000);
      run(10);
      expect(people().every((p) => p.from.z === 200)).toBe(true);
    } finally {
      crowd.dispose();
    }
  });

  it("D225: a pavement laid one tile a step beside a 45 degree road is walked on over its corners, a gap between two gardens is not", () => {
    const pavement = [[-3, 0], [-2, 0], [-1, 0], [0, 0], [1, 1], [2, 2], [3, 3], [4, 3], [5, 3]].map(([x, z]) => ({ x: x!, y: 1, z: z! }));
    const road = new Map([[0, 1], [1, 2], [2, 3]].map(([x, z]) => [`${x},1,${z}`, { type: "asphalt" }]));
    const joined = walkways(pavement, (x, y, z) => road.get(`${x},${y},${z}`));
    expect(joined.size).toBe(9);
    expect(joined.get("1,1,1")!.neighbours.map((n) => `${n.x},${n.z}`).sort()).toEqual(["0,0", "2,2"]);
    // the same tiles with open ground on both sides
    expect(walkways(pavement, () => undefined).size).toBe(0);
  });

  it("chooses connected destinations on different branches within the home area", () => {
    const row = Array.from({ length: 12 }, (_, x) => ({ x, y: 1, z: 0 }));
    const column = Array.from({ length: 10 }, (_, i) => ({ x: 5, y: 1, z: i + 1 }));
    const paths = walkways([...row, ...column], clear);
    const home = { x: 5, z: 0, radius: 5 };
    const start = paths.get("5,1,0")!;
    const previous = paths.get("4,1,0")!;
    const random = vi.spyOn(Math, "random").mockReturnValue(0);
    try {
      const east = planWalk(start, previous, [], home);
      const north = planWalk(start, previous, ["9,1,0", "10,1,0"], home);
      expect(east[0]).toMatchObject({ x: 9, z: 0 });
      expect(north[0]).toMatchObject({ x: 5, z: 4 });
      for (const route of [east, north]) {
        let at = start;
        for (const next of route.toReversed()) {
          expect(at.neighbours).toContain(next);
          expect(Math.abs(next.x - home.x)).toBeLessThanOrEqual(home.radius);
          expect(Math.abs(next.z - home.z)).toBeLessThanOrEqual(home.radius);
          at = next;
        }
      }
    } finally {
      random.mockRestore();
    }
  });
  it("updates a single crowd mesh when presence or the pavement changes", () => {
    const crowd = new Walkers();
    for (const tile of tiles) crowd.edit(tile, true, clear);
    crowd.sync(1, clear);
    const mesh = crowd.group.children[0] as import("three").InstancedMesh;
    const parts = mesh.count;
    expect(parts).toBeGreaterThan(0);
    crowd.sync(8, clear);
    for (let i = 0; i < 200; i++) crowd.step(0.1);
    const batch = crowd.group.children[0] as import("three").InstancedMesh;
    // one batched mesh (a wizard turning into a letter adds a small glyph mesh for a second: not a second crowd)
    expect(crowd.group.children.filter((child) => (child as import("three").InstancedMesh).isInstancedMesh)).toHaveLength(1);
    expect(batch.count).toBeGreaterThanOrEqual(parts * 8);
    expect(batch.count).toBeLessThanOrEqual((parts + 4) * 8);
    const colours = batch.instanceColor!;
    const coats = Array.from({ length: 8 }, (_, i) => {
      const torso = i * parts;
      return [colours.getX(torso), colours.getY(torso), colours.getZ(torso)].join(",");
    });
    expect(new Set(coats).size).toBe(8);
    expect(batch.instanceMatrix.array.every(Number.isFinite)).toBe(true);
    crowd.edit(tiles[1]!, false, clear);
    crowd.sync(8, clear);
    expect(batch.count).toBe(0);
    crowd.dispose();
  });
});

describe("Magic Portal", () => {
  it("joins full upright rectangles across region boundaries in either plane", () => {
    for (const rot of [0, 1]) for (const [w, h] of [[2, 2], [2, 3], [3, 2]] as const) {
      const cells = Array.from({ length: w * h }, (_, i) => ({
        x: rot ? 4 : -1 + i % w, z: rot ? -1 + i % w : 4, y: 1 + Math.floor(i / w), rot: rot + i % 2 * 2,
      })).reverse();
      const mid = -1 + (w - 1) / 2;
      expect([...portalRects(cells).values()]).toEqual([{ x: rot ? 4 : mid, z: rot ? mid : 4, width: w, height: h }]);
      cells.pop();
      expect([...portalRects(cells).values()].reduce((sum, p) => sum + p.width * p.height, 0)).toBe(cells.length);
    }
  });
  it("leaves gaps and perpendicular panels separate", () => {
    const cells = [0, 1, 2, 3].map(i => ({ x: i % 2, y: i >> 1, z: 0, rot: i === 3 ? 1 : 0 }));
    expect(portalRects(cells).size).toBe(4);
    expect(portalRects(cells.slice(0, 3)).size).toBe(3);
  });
});

describe("TypeWorld corner lighting", () => {
  it("warms only the vertices shared with a nearby light", () => {
    for (const type of ["torch", "street_lamp", "lava"]) {
      expect(warmCorners(type, 8)).toBe(15);
      RING.forEach(([dx, dz], i) => {
        for (let corner = 0; corner < 4; corner++) {
          const x = corner & 1 ? 1 : -1;
          const z = corner & 2 ? 1 : -1;
          expect(!!(warmCorners(type, i) & (1 << corner))).toBe(dx * x >= 0 && dz * z >= 0);
        }
      });
    }
    expect(warmCorners("stone", 8)).toBe(0);
  });
  const bit = (x: number, z: number) => 1 << RING.findIndex(([dx, dz]) => dx === x && dz === z);
  it("shades only the corners beside a wall or a diagonal neighbour", () => {
    expect(cornerLight[0]).toEqual([1, 1, 1, 1]);
    expect(cornerLight[bit(1, 0)]).toEqual([1, 0.73, 1, 0.73]);
    expect(cornerLight[bit(-1, 1)]).toEqual([1, 1, 0.87, 1]);
  });
  it("does not count a diagonal hidden behind two walls twice", () => {
    const walls = bit(-1, 0) | bit(0, -1);
    expect(cornerLight[walls]).toEqual(cornerLight[walls | bit(-1, -1)]);
    expect(cornerLight[255]).toEqual([0.54, 0.54, 0.54, 0.54]);
  });
});

describe("TypeWorld shapes", () => {
  it("keeps site-specific plant poses stable and inside the cell limits", () => {
    const scale = new Vector3();
    const turn = plantPose(-7, 3, scale);
    const repeat = new Vector3();
    expect(plantPose(-7, 3, repeat)).toBe(turn);
    expect(repeat).toEqual(scale);
    expect(plantPose(-6, 3, repeat)).not.toBe(turn);
    // a flower bed turns by quarter turns only and keeps its width: its square bed stays on the grid
    for (let x = 0; x < 20; x++) {
      const turn = plantPose(x, 5, repeat, "flowers");
      expect(Math.abs(turn / (Math.PI / 2) - Math.round(turn / (Math.PI / 2)))).toBeLessThan(1e-9);
      expect([repeat.x, repeat.z]).toEqual([1, 1]);
    }
    for (const t of BLOCK_TYPES.filter((type) => variesBySite(type.shape) && type.shape !== "flowers")) {
      const positions = shapeGeometry(t).getAttribute("position");
      let radius = 0;
      for (let i = 0; i < positions.count; i++)
        radius = Math.max(radius, Math.hypot(positions.getX(i), positions.getZ(i)));
      expect(radius, t.id).toBeLessThanOrEqual(0.55);
    }
  });

  it("gives all 26 letters distinct, full-height faces on both sides of the pedestal", () => {
    const letters = BLOCK_TYPES.filter((t) => t.shape === "letter");
    expect(letters).toHaveLength(26);
    expect(new Set(letters.map((t) => JSON.stringify(t.glyph))).size).toBe(26);
    for (const t of letters) {
      const geometry = shapeGeometry(t);
      const face = geometry.groups.find((group) => group.materialIndex === 1)!;
      const positions = geometry.getAttribute("position");
      const normals = geometry.getAttribute("normal");
      for (const sign of [-1, 1]) {
        const heights: number[] = [];
        for (let i = face.start; i < face.start + face.count; i++) {
          if (normals.getZ(i) * sign > 0.99) heights.push(positions.getY(i));
        }
        expect(Math.max(...heights) - Math.min(...heights), t.id).toBeGreaterThan(0.8);
      }
    }
  });

  it("keeps the folded canopy separate from solid slabs and road stripes", () => {
    const type = (id: string) => BLOCK_TYPES.find((t) => t.id === id)!;
    const canopy = shapeGeometry(type("canvas"));
    expect(canopy).not.toBe(shapeGeometry(type("slab_stone")));
    expect(canopy.boundingBox!.max.y).toBeLessThanOrEqual(0.5);
    expect(type("crosswalk").faces[0]!.p).toBe("zebra");
    for (const id of ["canvas", "awning_red", "awning_blue", "awning_green", "food_cart"])
      expect(type(id).faces.some((face) => face.p === "fabric"), id).toBe(true);
  });

  it("every block type has a geometry inside its cell (up to two high) that uses only the surfaces it names", () => {
    for (const t of BLOCK_TYPES) {
      const g = shapeGeometry(t);
      expect(g.groups.length, t.id).toBeGreaterThan(0);
      for (const group of g.groups) expect(group.materialIndex!, t.id).toBeLessThan(t.faces.length);
      const box = g.boundingBox!;
      expect(Math.max(-box.min.x, box.max.x, -box.min.z, box.max.z), t.id).toBeLessThanOrEqual(0.55);
      expect(box.min.y, t.id).toBeGreaterThanOrEqual(-0.1);
      expect(box.max.y, t.id).toBeLessThanOrEqual(2);
    }
  });
  it("all block models have finite positions, normals and texture coordinates", () => {
    for (const t of BLOCK_TYPES) {
      const g = shapeGeometry(t);
      for (const name of ["position", "normal", "uv"])
        expect(g.getAttribute(name).array.every(Number.isFinite), t.id + " " + name).toBe(true);
    }
  });
  it("D162: the corner forms of roofs and stairs stay inside their cell and use only the surfaces of their type", () => {
    for (const t of BLOCK_TYPES.filter((b) => b.shape === "roof" || b.shape === "stairs"))
      for (const kind of ["outer", "inner"] as const)
        for (const side of [1, -1] as const) {
          const g = cornerGeometry(t, kind, side);
          for (const group of g.groups) expect(group.materialIndex!).toBeLessThan(t.faces.length);
          const box = g.boundingBox!;
          expect(Math.max(-box.min.x, box.max.x, -box.min.z, box.max.z, box.max.y - 0.5)).toBeLessThanOrEqual(0.5 + 1e-6);
        }
  });
  it("D163: on every slope of a roof, plain or corner, the rows of tiles run along its eave and the texture runs down from the ridge", () => {
    const roofs = BLOCK_TYPES.filter((b) => b.shape === "roof");
    const forms = roofs.flatMap((t) => [shapeGeometry(t), ...(["outer", "inner"] as const).flatMap((kind) => ([1, -1] as const).map((side) => cornerGeometry(t, kind, side)))]);
    let slopes = 0;
    for (const g of forms) {
      const pos = g.getAttribute("position");
      const uv = g.getAttribute("uv");
      const idx = g.index;
      const count = idx ? idx.count : pos.count;
      for (let i = 0; i < count; i += 3) {
        const at = [0, 1, 2].map((k) => (idx ? idx.getX(i + k) : i + k));
        const p = at.map((j) => [pos.getX(j), pos.getY(j), pos.getZ(j)] as const);
        const [ax, ay, az] = [p[1]![0] - p[0]![0], p[1]![1] - p[0]![1], p[1]![2] - p[0]![2]];
        const [bx, by, bz] = [p[2]![0] - p[0]![0], p[2]![1] - p[0]![1], p[2]![2] - p[0]![2]];
        const n = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
        const len = Math.hypot(n[0]!, n[1]!, n[2]!);
        if (len < 1e-9 || n[1]! / len < 0.3 || n[1]! / len > 0.95) continue;
        slopes++;
        // e runs along the eave; in the plane of the slope v = alpha·(p·e) + gamma·y + c
        const h = Math.hypot(n[0]!, n[2]!);
        const e = [-n[2]! / h, n[0]! / h];
        const rows = p.map((q) => [q[0] * e[0]! + q[2] * e[1]!, q[1], 1]);
        const vs = at.map((j) => uv.getY(j));
        const det = (m: number[][]) => m[0]![0]! * (m[1]![1]! * m[2]![2]! - m[1]![2]! * m[2]![1]!) - m[0]![1]! * (m[1]![0]! * m[2]![2]! - m[1]![2]! * m[2]![0]!) + m[0]![2]! * (m[1]![0]! * m[2]![1]! - m[1]![1]! * m[2]![0]!);
        const d = det(rows);
        const alpha = det(rows.map((r, k) => [vs[k]!, r[1]!, r[2]!])) / d;
        const gamma = det(rows.map((r, k) => [r[0]!, vs[k]!, r[2]!])) / d;
        expect(Math.abs(alpha)).toBeLessThan(1e-6);
        expect(gamma).toBeLessThan(0);
      }
    }
    expect(slopes).toBeGreaterThan(0);
  });
  it("D161: the patches and tufts of the land are the same on every page, within a few percent", () => {
    expect(landShade(12, -7)).toBe(landShade(12, -7));
    expect(tuftAt(3, 4)).toEqual(tuftAt(3, 4));
    let shown = 0;
    for (let x = 0; x < 40; x++)
      for (let z = 0; z < 40; z++) {
        const k = landShade(x, z);
        expect(k).toBeGreaterThanOrEqual(0.94);
        expect(k).toBeLessThan(1.04);
        if (tuftAt(x, z).show) shown++;
      }
    expect(shown / 1600).toBeGreaterThan(0.4);
    expect(shown / 1600).toBeLessThan(0.6);
  });
});

describe("TypeWorld texts", () => {
  it.each(LANGUAGES.map((l) => l.code))("%s names every block type and category, and nothing else", (code) => {
    const tr = resources[code].translation as unknown as { worldBlocks: Record<string, string>; world: { cat: Record<string, string> } };
    expect(Object.keys(tr.worldBlocks).sort()).toEqual(BLOCK_TYPES.map((b) => b.id).sort());
    for (const c of BLOCK_CATEGORIES) expect(tr.world.cat[c]).toBeTruthy();
  });
});

/** a map that records what is drawn */
const sinkOf = () => {
  const blocks = new Map<number, SyncBlock>();
  return {
    blocks,
    add: (b: SyncBlock) => void blocks.set(b.id, b),
    remove: (id: number) => void blocks.delete(id),
    blocksInChunk: (cx: number, cz: number) => [...blocks.values()].filter((b) => Math.floor(b.x / 16) === cx && Math.floor(b.z / 16) === cz),
  };
};
const empty = { land: 0, blocks: 0, typed: 0, builders: 0, builtTotal: 0, destroyedTotal: 0 };
const wallet = { balance: 0, earned: 0, buildSpent: 0, destroySpent: 0, built: 0, destroyed: 0 };
const build = (id: number, x: number, y: number, z: number): WorldChangeTuple => [id, "build", x, y, z, "grass", 0, id];
const destroy = (id: number, block: number, x: number, y: number, z: number): WorldChangeTuple => [id, "destroy", x, y, z, "grass", 0, block];

describe("TypeWorld chunk wire form", () => {
  it("packs and unpacks a chunk, negative cells included", () => {
    const blocks = [{ id: 40, x: -16, y: 3, z: -1, type: "red_brick", rot: 2 }, { id: 7, x: -1, y: 0, z: -16, type: "grass", rot: 0 }, { id: 9, x: -5, y: 1, z: -5, type: "red_brick", rot: 3 }];
    const packed = packChunk(-1, -1, blocks);
    expect(packed.types).toEqual(["grass", "red_brick"]);
    expect(unpackChunk(-1, -1, packed.types, packed.data)).toEqual([...blocks].sort((a, b) => a.id - b.id));
  });
});

describe("TypeWorld sync", () => {
  it.each(["chunks", "tiles"])("waits for an already loading area via %s before the recap can highlight it", async (mode) => {
    const sink = sinkOf();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const chunk = { cx: 0, cz: 0, revision: 1, ...packChunk(0, 0, [{ id: 1, x: 0, y: 0, z: 0, type: "grass", rot: 0 }]) };
    const sync = new WorldSync(sink, {
      chunks: async () => {
        await gate;
        return { revision: 1, chunks: [chunk] };
      },
      changes: async () => ({ revision: 1, changes: [], more: false, figures: empty, wallet }),
      ...(mode === "tiles" ? {
        tileIndex: async () => ({ revision: 1, tiles: [[0, 0, "1.1.1"]] as Array<[number, number, string]> }),
        tile: async (tx: number, tz: number, key: string) => {
          await gate;
          return { tx, tz, key, revision: 1, chunks: [chunk] };
        },
      } : {}),
    });
    const camera = sync.ensure([[0, 0]]);
    let ready = false;
    const recap = sync.ensure([[0, 0]]).then(() => { ready = true; });
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(ready).toBe(false);
    release();
    await Promise.all([camera, recap]);
    expect(sink.blocks.has(1)).toBe(true);
    expect(sync.requests).toBe(mode === "tiles" ? 2 : 1);
  });

  it("2026-12-22: draws a kept tile at once; the same key makes it known without reading it, a changed key reads it again", async () => {
    const sink = sinkOf();
    const grass = (id: number, x: number, z: number) => ({ id, x, y: 0, z, type: "grass", rot: 0 });
    const tileOf = (tx: number, key: string, revision: number, ids: number[]) => ({ tx, tz: 0, key, revision, chunks: [{ cx: tx * WORLD_TILE_CHUNKS, cz: 0, revision, ...packChunk(tx * WORLD_TILE_CHUNKS, 0, ids.map((id, i) => grass(id, tx * WORLD_TILE_CHUNKS * 16 + i, 0))) }] });
    const read: string[] = [];
    let since = -1;
    const sync = new WorldSync(sink, {
      chunks: async () => ({ revision: 0, chunks: [] }),
      changes: async (s) => ((since = s), { revision: 9, changes: [], more: false, figures: empty, wallet }),
      tileIndex: async () => ({ revision: 9, tiles: [[0, 0, "1.3.2"], [1, 0, "1.8.2"]] as Array<[number, number, string]> }),
      tile: async (tx, _tz, key) => (read.push(key), tileOf(tx, key, 9, [11, 14])),
      keptTile: async (tx, _tz, key) => (tx === 2 ? null : tileOf(tx, key, 5, tx === 0 ? [1, 2] : [11, 12])),
    });
    expect(await sync.warm([[0, 0, "1.3.2"], [1, 0, "1.7.2"], [2, 0, "1.1.1"]])).toBe(2);
    expect([...sink.blocks.keys()].sort((a, b) => a - b)).toEqual([1, 2, 11, 12]);
    expect(sync.isLoaded(0, 0)).toBe(false);
    // only the first tile is in view: the other one drawn from the browser's copy is settled with it
    await sync.ensure([[0, 0]]);
    expect(read).toEqual(["1.8.2"]);
    expect([...sink.blocks.keys()].sort((a, b) => a - b)).toEqual([1, 2, 11, 14]);
    expect(sync.isLoaded(0, 0) && sync.isLoaded(WORLD_TILE_CHUNKS, 0)).toBe(true);
    sync.begin(12);
    expect(sync.since).toBe(9);
    await sync.poll();
    expect(since).toBe(9);
    expect(sync.keysOf([[0, 0], [WORLD_TILE_CHUNKS, 0]])).toEqual([[0, 0, "1.3.2"], [1, 0, "1.8.2"]]);
  });

  it("applies the actions after a snapshot once, in order; a late snapshot never brings back a removed block", async () => {
    const sink = sinkOf();
    const changes: WorldChanges = { revision: 12, changes: [build(10, 1, 0, 0), destroy(11, 3, 0, 0, 0), build(12, -1, 0, -1)], more: false, figures: empty, wallet };
    const sync = new WorldSync(sink, {
      chunks: async (keys) => ({ revision: 9, chunks: keys.map(([cx, cz]) => ({ cx, cz, revision: 9, ...packChunk(cx, cz, cx === 0 && cz === 0 ? [{ id: 3, x: 0, y: 0, z: 0, type: "grass", rot: 0 }] : []) })) }),
      changes: async () => changes,
    });
    sync.since = 9;
    await sync.ensure([[0, 0], [-1, -1]]);
    expect([...sink.blocks.keys()]).toEqual([3]);
    await sync.poll();
    expect([...sink.blocks.keys()].sort((a, b) => a - b)).toEqual([10, 12]);
    expect(sync.since).toBe(12);
    // the same answer again changes nothing
    await sync.poll();
    expect([...sink.blocks.keys()].sort((a, b) => a - b)).toEqual([10, 12]);
    // an old snapshot of chunk 0:0 (revision 9) is older than what the chunk has: ignored
    sync.applySnapshot({ cx: 0, cz: 0, revision: 9, ...packChunk(0, 0, [{ id: 3, x: 0, y: 0, z: 0, type: "grass", rot: 0 }]) });
    // a known chunk is not asked for again
    await sync.ensure([[0, 0], [-1, -1]]);
    expect(sync.requests).toBe(1);
    expect(sink.blocks.has(3)).toBe(false);
    // D226: put back later, it comes under its old id and is drawn again
    sync.applyChange([13, "build", 0, 0, 0, "grass", 0, 3]);
    expect(sink.blocks.has(3)).toBe(true);
    // removed again and put back while this page was away: it learns of it from a newer snapshot, not from an older one
    sync.applyOwn([20, "destroy", 0, 0, 0, "grass", 0, 3]);
    const again = packChunk(0, 0, [{ id: 3, x: 0, y: 0, z: 0, type: "grass", rot: 0 }]);
    sync.applySnapshot({ cx: 0, cz: 0, revision: 19, ...again });
    expect(sink.blocks.has(3)).toBe(false);
    sync.applySnapshot({ cx: 0, cz: 0, revision: 21, ...again });
    expect(sink.blocks.has(3)).toBe(true);
  });

  it("forgets the farthest blocks outside the view when too many are loaded, never those of the view", async () => {
    const base = sinkOf();
    const sink = { ...base, get blockCount() { return base.blocks.size; } };
    const chunks = async (keys: ReadonlyArray<readonly [number, number]>) => ({ revision: 1, chunks: keys.map(([cx, cz]) => ({ cx, cz, revision: 1, ...packChunk(cx, cz, [{ id: cx + 1, x: cx * 16, y: 0, z: 0, type: "grass", rot: 0 }]) })) });
    const sync = new WorldSync(sink, { chunks, changes: async () => ({ revision: 1, changes: [], more: false, figures: empty, wallet }) }, () => {}, 2);
    await sync.ensure([[0, 0], [1, 0]]);
    await sync.ensure([[5, 0], [6, 0]]);
    expect([...sink.blocks.keys()].sort((a, b) => a - b)).toEqual([6, 7]);
    // a view larger than the limit stays whole
    await sync.ensure([[5, 0], [6, 0], [7, 0]]);
    expect(sink.blocks.size).toBe(3);
  });

  it("only the latest view trims: an earlier view's late answer keeps what is on screen", async () => {
    const base = sinkOf();
    const sink = { ...base, get blockCount() { return base.blocks.size; } };
    const snapshot = (cx: number, cz: number) => ({ cx, cz, revision: 1, ...packChunk(cx, cz, [{ id: cx + 1, x: cx * 16, y: 0, z: 0, type: "grass", rot: 0 }]) });
    let release = () => {};
    const held = new Promise<void>((done) => (release = done));
    const chunks = async (keys: ReadonlyArray<readonly [number, number]>) => {
      if (keys[0]![0] === 0) await held;
      return { revision: 1, chunks: keys.map(([cx, cz]) => snapshot(cx, cz)) };
    };
    const sync = new WorldSync(sink, { chunks, changes: async () => ({ revision: 1, changes: [], more: false, figures: empty, wallet }) }, () => {}, 2);
    const old = sync.ensure([[0, 0]]);
    await sync.ensure([[5, 0], [6, 0]]);
    release();
    await old;
    expect([...sink.blocks.keys()]).toEqual(expect.arrayContaining([6, 7]));
  });

  it("an own change shows at once and the chunk still takes the earlier actions of others", async () => {
    const sink = sinkOf();
    const sync = new WorldSync(sink, { chunks: async (keys) => ({ revision: 5, chunks: keys.map(([cx, cz]) => ({ cx, cz, revision: 5, types: [], data: [] })) }), changes: async () => ({ revision: 7, changes: [build(6, 2, 0, 2), build(7, 3, 0, 3)], more: false, figures: empty, wallet }) });
    sync.since = 5;
    await sync.ensure([[0, 0]]);
    sync.applyOwn(build(7, 3, 0, 3));
    expect(sink.blocks.has(7)).toBe(true);
    await sync.poll();
    expect([...sink.blocks.keys()].sort()).toEqual([6, 7]);
    // a chunk out of view stays known (no request when the view comes back)
    await sync.ensure([[5, 5]]);
    expect(sink.blocks.size).toBe(2);
    expect(sync.loadedChunks).toBe(2);
  });
  it("loads chunk requests a few at a time, nearest part first, and keeps the rest when one fails", async () => {
    const sink = sinkOf();
    let inFlight = 0;
    let most = 0;
    const asked: string[] = [];
    let fail = false;
    const sync = new WorldSync(sink, {
      chunks: async (keys) => {
        asked.push(`${keys[0]![0]}:${keys[0]![1]}`);
        inFlight++;
        most = Math.max(most, inFlight);
        await new Promise((ok) => setTimeout(ok, 5));
        inFlight--;
        if (fail) throw new Error("limit");
        return { revision: 1, chunks: keys.map(([cx, cz]) => ({ cx, cz, revision: 1, types: [], data: [] })) };
      },
      changes: async () => ({ revision: 1, changes: [], more: false, figures: empty, wallet }),
    });
    const keys: Array<[number, number]> = [];
    for (let cx = 0; cx < 20; cx++) for (let cz = 0; cz < 20; cz++) keys.push([cx, cz]);
    await sync.ensure(keys);
    expect(sync.loadedChunks).toBe(400);
    expect(sync.requests).toBe(7);
    expect(most).toBe(3);
    expect(asked[0]).toBe("0:0");
    // a failure is reported once; the chunks of the failed part wait for their pause, nothing stays "loading"
    fail = true;
    const more: Array<[number, number]> = [];
    for (let cx = 30; cx < 50; cx++) for (let cz = 0; cz < 10; cz++) more.push([cx, cz]);
    await expect(sync.ensure(more)).rejects.toThrow("limit");
    fail = false;
    await sync.ensure(more);
    expect(sync.loadedChunks).toBeLessThan(600);
    expect(sync.isLoaded(30, 0)).toBe(false);
  });

  it("reads new ground by tiles: one key request, sea tiles need nothing more, a tile under the read key is current up to the key request", async () => {
    const sink = sinkOf();
    const asked: string[] = [];
    const tile = (tx: number, tz: number, key: string, revision: number, blocks: SyncBlock[]) => ({
      tx,
      tz,
      key,
      revision,
      chunks: Array.from({ length: 16 }, (_, i) => {
        const cx = tx * 4 + Math.floor(i / 4);
        const cz = tz * 4 + (i % 4);
        return { cx, cz, revision, ...packChunk(cx, cz, blocks.filter((b) => Math.floor(b.x / 16) === cx && Math.floor(b.z / 16) === cz)) };
      }),
    });
    const sync = new WorldSync(sink, {
      chunks: async () => {
        throw new Error("not used");
      },
      changes: async () => ({ revision: 50, changes: [], more: false, figures: empty, wallet }),
      tileIndex: async (tiles) => {
        asked.push(`index ${tiles.map((t) => t.join(":")).join(",")}`);
        return { revision: 50, tiles: [[0, 0, "1.10.1"], [1, 0, "1.12.1"]] };
      },
      tile: async (tx, tz, key) => {
        asked.push(`tile ${tx}:${tz}`);
        // tile 0:0 is served under the key read (an old cached answer made at revision 20); tile 1:0 changed since (sent on to a newer key)
        return tx === 0 ? tile(0, 0, key, 20, [{ id: 10, x: 1, y: 0, z: 1, type: "grass", rot: 0 }]) : tile(1, 0, "1.60.2", 60, [{ id: 12, x: 70, y: 0, z: 1, type: "grass", rot: 0 }, { id: 60, x: 71, y: 0, z: 1, type: "grass", rot: 0 }]);
      },
    });
    sync.since = 50;
    await sync.ensure([[0, 0], [4, 0], [8, 0], [1, 0]]);
    expect(asked[0]).toBe("index 0:0,1:0,2:0");
    expect(asked.filter((a) => a.startsWith("tile")).sort()).toEqual(["tile 0:0", "tile 1:0"]);
    expect([...sink.blocks.keys()].sort((a, b) => a - b)).toEqual([10, 12, 60]);
    // the whole of a fetched tile is known (it is not fetched again for its other chunks); of the sea tile only the asked chunk, empty
    expect(sync.isLoaded(8, 0) && !sync.isLoaded(9, 0) && sync.isLoaded(1, 0) && sync.isLoaded(2, 3) && sync.isLoaded(7, 3)).toBe(true);
    // labels: the old cached tile counts up to the key request (50), the newer one up to its own revision: the poll cursor never goes back
    expect(sync.since).toBe(50);
  });

  it("a snapshot landing while a poll is in flight keeps the cursor down, so the next poll brings the actions it missed", async () => {
    const sink = sinkOf();
    let release: () => void = () => {};
    const asked: number[] = [];
    const sync = new WorldSync(sink, {
      chunks: async () => ({ revision: 0, chunks: [] }),
      changes: async (since) => {
        asked.push(since);
        if (asked.length === 1) await new Promise<void>((ok) => (release = ok));
        return since < 101 ? { revision: 102, changes: [build(101, 1, 0, 1), build(102, 40, 0, 40)], more: false, figures: empty, wallet } : { revision: 102, changes: [build(102, 40, 0, 40)], more: false, figures: empty, wallet };
      },
    });
    sync.since = 101;
    sync.applySnapshot({ cx: 2, cz: 2, revision: 101, types: [], data: [] });
    const first = sync.poll();
    await Promise.resolve();
    // a slow tile: chunk 0:0 complete up to 100 only
    sync.applySnapshot({ cx: 0, cz: 0, revision: 100, types: [], data: [] });
    release();
    await first;
    expect(sync.since).toBe(100);
    await sync.poll();
    expect(asked).toEqual([101, 100]);
    expect(sink.blocks.has(101)).toBe(true);
  });

  it("does not take the answer of a poll a slow tile has overtaken: the chunk's earlier actions would be skipped for good", async () => {
    const sink = sinkOf();
    let release: () => void = () => {};
    let polls = 0;
    const sync = new WorldSync(sink, {
      chunks: async () => ({ revision: 0, chunks: [] }),
      changes: async (since) => {
        if (++polls === 1) await new Promise<void>((ok) => (release = ok));
        const all = [build(101, 1, 0, 1), build(102, 2, 0, 2)];
        return { revision: 102, changes: all.filter((c) => c[0] > since), more: false, figures: empty, wallet };
      },
    });
    sync.since = 101;
    const first = sync.poll();
    await Promise.resolve();
    // the tile lands during the poll, complete up to 100 only
    sync.applySnapshot({ cx: 0, cz: 0, revision: 100, types: [], data: [] });
    release();
    await first;
    await sync.poll();
    expect([...sink.blocks.keys()].sort()).toEqual([101, 102]);
  });

  it("catches up a chunk that loads during a full refresh without reloading the other chunks again", async () => {
    const sink = sinkOf();
    let release!: () => void;
    let started!: () => void;
    const waiting = new Promise<void>((resolve) => { release = resolve; });
    const reloading = new Promise<void>((resolve) => { started = resolve; });
    const asked: number[] = [];
    const snapshot = (cx: number, cz: number, revision: number) => ({ cx, cz, revision, types: [], data: [] });
    const sync = new WorldSync(sink, {
      chunks: async (keys) => {
        started();
        await waiting;
        return { revision: 100, chunks: keys.map(([cx, cz]) => snapshot(cx, cz, 100)) };
      },
      changes: async (since) => {
        asked.push(since);
        return {
          revision: 100,
          changes: since < 6 ? [build(6, 17, 0, 0)] : [],
          more: asked.length === 1,
          figures: empty,
          wallet,
        };
      },
    });
    sync.since = 10;
    sync.applySnapshot(snapshot(0, 0, 10));
    const poll = sync.poll();
    await reloading;
    sync.applySnapshot(snapshot(1, 0, 5));
    release();
    await poll;
    await sync.poll();
    expect(asked).toEqual([10, 5]);
    expect(sink.blocks.has(6)).toBe(true);
    expect(sync.since).toBe(100);
    expect(sync.requests).toBe(1);
  });

  it("a confirmed own build takes its real id in place; a build stored differently is replaced as before", async () => {
    const blocks = new Map<number, SyncBlock>();
    let adds = 0;
    let removes = 0;
    const sink = {
      add: (b: SyncBlock) => {
        if (blocks.has(b.id)) return;
        adds++;
        blocks.set(b.id, b);
      },
      remove: (id: number) => void (blocks.delete(id) && removes++),
      blocksInChunk: (cx: number, cz: number) => [...blocks.values()].filter((b) => Math.floor(b.x / 16) === cx && Math.floor(b.z / 16) === cz),
      rekey: (from: number, to: number) => {
        const b = blocks.get(from);
        if (!b || blocks.has(to)) return false;
        blocks.delete(from);
        b.id = to;
        blocks.set(to, b);
        return true;
      },
    };
    const sync = new WorldSync(sink, { chunks: async (keys) => ({ revision: 4, chunks: keys.map(([cx, cz]) => ({ cx, cz, revision: 4, types: [], data: [] })) }), changes: async () => ({ revision: 6, changes: [], more: false, figures: empty, wallet }) });
    sync.since = 4;
    await sync.ensure([[0, 0]]);
    const a = { id: PENDING_BASE + 1, x: 1, y: 0, z: 1, type: "grass", rot: 0 };
    sync.addPending(a);
    adds = 0;
    sync.confirmPending(PENDING_BASE + 1, build(7, 1, 0, 1));
    sync.dropPending(PENDING_BASE + 1);
    sync.applyOwn(build(7, 1, 0, 1));
    expect([...blocks.keys()]).toEqual([7]);
    expect(adds + removes).toBe(0);
    // stored with another turn: the shown block goes and the stored one comes
    const b = { id: PENDING_BASE + 2, x: 2, y: 0, z: 2, type: "grass", rot: 1 };
    sync.addPending(b);
    sync.confirmPending(PENDING_BASE + 2, build(8, 2, 0, 2));
    sync.dropPending(PENDING_BASE + 2);
    sync.applyOwn(build(8, 2, 0, 2));
    expect([...blocks.keys()].sort()).toEqual([7, 8]);
    expect(blocks.get(8)!.rot).toBe(0);
  });

  it("D152: a build shown before the answer survives a snapshot, gives way to a real block in its cell and goes when dropped", async () => {
    const sink = sinkOf();
    const sync = new WorldSync(sink, { chunks: async (keys) => ({ revision: 4, chunks: keys.map(([cx, cz]) => ({ cx, cz, revision: 4, types: [], data: [] })) }), changes: async () => ({ revision: 6, changes: [build(6, 2, 0, 2)], more: false, figures: empty, wallet }) });
    sync.since = 4;
    await sync.ensure([[0, 0]]);
    const a = { id: PENDING_BASE + 1, x: 1, y: 0, z: 1, type: "grass", rot: 0 };
    const b = { id: PENDING_BASE + 2, x: 2, y: 0, z: 2, type: "grass", rot: 0 };
    sync.addPending(a);
    sync.addPending(b);
    expect(isPendingId(a.id) && !isPendingId(6)).toBe(true);
    // a newer snapshot redraws the chunk: both stay
    sync.applySnapshot({ cx: 0, cz: 0, revision: 5, types: [], data: [] });
    expect(sink.blocks.has(a.id) && sink.blocks.has(b.id)).toBe(true);
    // a real block in b's cell takes its place (b is confirmed, or refused); a stays until its answer
    await sync.poll();
    expect(sink.blocks.has(b.id)).toBe(false);
    expect(sink.blocks.has(6)).toBe(true);
    sync.dropPending(a.id);
    expect(sink.blocks.has(a.id)).toBe(false);
    // dropping again, or dropping one already replaced, changes nothing
    sync.dropPending(b.id);
    expect(sink.blocks.has(6)).toBe(true);
  });
  it("D154: a real piece of decor on another wall of the cell leaves a pending piece in place", async () => {
    const sink = sinkOf();
    const decor = (id: number, rot: number): WorldChangeTuple => [id, "build", 1, 1, 1, "ivy", rot, id];
    const sync = new WorldSync(sink, { chunks: async (keys) => ({ revision: 4, chunks: keys.map(([cx, cz]) => ({ cx, cz, revision: 4, types: [], data: [] })) }), changes: async () => ({ revision: 6, changes: [decor(5, 0), decor(6, 1)], more: false, figures: empty, wallet }) });
    sync.since = 4;
    await sync.ensure([[0, 0]]);
    const a = { id: PENDING_BASE + 1, x: 1, y: 1, z: 1, type: "painting_landscape", rot: 2 };
    const b = { id: PENDING_BASE + 2, x: 1, y: 1, z: 1, type: "painting_landscape", rot: 1 };
    sync.addPending(a);
    sync.addPending(b);
    await sync.poll();
    expect(sink.blocks.has(a.id)).toBe(true);
    expect(sink.blocks.has(b.id)).toBe(false);
  });
  it("keeps rapid removals of shared-cell decor independent across a snapshot, a refusal and a confirmation", async () => {
    const sink = sinkOf();
    const first = { id: 3, x: 1, y: 1, z: 1, type: "ivy", rot: 0 };
    const second = { ...first, id: 4, rot: 1 };
    const sync = new WorldSync(sink, {
      chunks: async (keys) => ({
        revision: 9,
        chunks: keys.map(([cx, cz]) => ({ cx, cz, revision: 9, ...packChunk(cx, cz, [first, second]) })),
      }),
      changes: async () => ({ revision: 9, changes: [], more: false, figures: empty, wallet }),
    });
    await sync.ensure([[0, 0]]);
    sync.hide(first.id);
    sync.hide(second.id);
    await sync.reloadAll();
    expect(sink.blocks.size).toBe(0);

    sync.unhide(first);
    expect([...sink.blocks.keys()]).toEqual([first.id]);
    sync.applyOwn(destroy(10, second.id, second.x, second.y, second.z));
    sync.forget(second.id);
    await sync.reloadAll();
    expect([...sink.blocks.keys()]).toEqual([first.id]);
  });

  it("D144: a removal waiting for its undo hides the block from snapshots and polls; undo brings it back", async () => {
    const sink = sinkOf();
    const block = { id: 3, x: 0, y: 0, z: 0, type: "grass", rot: 0 };
    const sync = new WorldSync(sink, {
      chunks: async (keys) => ({ revision: 9, chunks: keys.map(([cx, cz]) => ({ cx, cz, revision: 9, ...packChunk(cx, cz, [block]) })) }),
      changes: async () => ({ revision: 9, changes: [], more: false, figures: empty, wallet }),
    });
    sync.since = 9;
    await sync.ensure([[0, 0]]);
    sync.hide(3);
    expect(sink.blocks.has(3)).toBe(false);
    await sync.reloadAll();
    expect(sink.blocks.has(3)).toBe(false);
    sync.unhide(block);
    expect(sink.blocks.has(3)).toBe(true);
    // sent and confirmed: gone for good
    sync.hide(3);
    sync.applyOwn(destroy(10, 3, 0, 0, 0));
    sync.forget(3);
    sync.unhide(block);
    expect(sink.blocks.has(3)).toBe(false);
  });
});

describe("D162: roof pieces and stairs turn corners", () => {
  const map = (blocks: Placed[]) => (x: number, y: number, z: number) => blocks.find((b) => b.x === x && b.y === y && b.z === z);
  const roof = (x: number, z: number, rot: number, type = "roof_red"): Placed => ({ x, y: 5, z, type, rot });
  it("a hip where two eaves meet at the outer corner of a building, whichever way the corner piece is turned", () => {
    // the north eave rises towards +z (turn 2), the west eave towards +x (turn 3)
    const rows = [roof(0, -1, 2), roof(1, -1, 2), roof(-1, 0, 3), roof(-1, 1, 3)];
    expect(cornerOf(roof(-1, -1, 2), map(rows))).toEqual({ kind: "outer", side: -1 });
    expect(cornerOf(roof(-1, -1, 3), map(rows))).toEqual({ kind: "outer", side: 1 });
    // the rows themselves stay straight
    expect(cornerOf(rows[0]!, map([...rows, roof(-1, -1, 2)]))).toBeNull();
    expect(cornerOf(rows[2]!, map([...rows, roof(-1, -1, 2)]))).toBeNull();
  });
  it("a valley where a piece in front rises across it; stairs do the same, and shapes do not mix", () => {
    expect(cornerOf(roof(0, 0, 0), map([roof(0, 1, 1)]))).toEqual({ kind: "inner", side: -1 });
    const stairs = (x: number, z: number, rot: number): Placed => ({ x, y: 1, z, type: "stairs_stone", rot });
    expect(cornerOf(stairs(0, 0, 0), map([stairs(0, -1, 3)]))).toEqual({ kind: "outer", side: 1 });
    expect(cornerOf(roof(0, 0, 0), map([{ ...stairs(0, -1, 3), y: 5 }]))).toBeNull();
  });
  it("no corner in a straight row, a gable ridge or across a row that goes on", () => {
    // a ridge: the piece behind rises the other way
    expect(cornerOf(roof(0, 0, 0), map([roof(0, -1, 2)]))).toBeNull();
    // the piece behind rises across, but the row of this piece goes on beside it
    expect(cornerOf(roof(0, 0, 0), map([roof(0, -1, 1), roof(1, 0, 0)]))).toBeNull();
  });
});
