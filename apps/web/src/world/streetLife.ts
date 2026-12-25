import * as THREE from "three";
import { soundAt } from "./worldSounds";
import { explorer } from "./explorer";
import { FLOOR_HEIGHT, WORLD } from "@typeguru/core";
import type { Block } from "./scene/blockMap";
import { along, connectedRoad, dirs, junctionTurn, laneAt, level, mailboxBeside, MIN_NETWORK, nextLane, onRoute, road, roadEnd, routeOf, surface, type Lane, type Lookup } from "./life/roads";

export { connectedRoad, junctionTurn, laneAt, mailboxBeside, MIN_NETWORK, nextLane, onRoute, roadExits, routeOf } from "./life/roads";

/** Check for an open exterior column and a clear take-off path before opening a window. */
export function windowFlightClear(w: Block, at: Lookup): boolean {
  const angle = w.rot * Math.PI / 2;
  const dx = Math.round(Math.sin(angle));
  const dz = Math.round(Math.cos(angle));
  for (let y = w.y; y <= WORLD.maxY; y++) {
    if (at(w.x + dx, y, w.z + dz)) return false;
  }
  for (let t = 0.15; t < 3.6; t += 0.15) {
    const distance = Math.round(0.46 + t * 1.45);
    const height = 0.46 + t * t * 0.37;
    for (let y = Math.floor(height - 0.15); y <= Math.floor(height + 0.22); y++) {
      if (at(w.x + dx * distance, w.y + y, w.z + dz * distance)) return false;
    }
  }
  return true;
}

const colours = [0xffb230, 0x42c0c5, 0xf4776b, 0x9788db, 0xe7ecef];
/**
 * D225: how many cars the view holds: one for so many road tiles in it, between these two. A fixed six were lost in a view of a whole town.
 */
const TILES_PER_CAR = 65;
const MIN_CARS = 6;
const MAX_CARS = 14;
type Car = {
  from: Lane; to: Lane; progress: number; colour: number; age: number; exiting: boolean; turn?: Lane[];
  /** TG_013 stage 10: now and then one car is the postal van; it stops once by a mailbox beside its route and a letter flies in */
  van?: { stop: number; letter: number; mailbox?: Block; delivered: boolean };
  /** where it was drawn last (its middle), for a click; and the seconds left of a honk (it hops and flashes its lights) */
  at?: THREE.Vector3;
  honk?: number;
};
/** how long a clicked car honks */
const HONK_S = 0.7;
/** the chance that a new car is the postal van (never two at once), how long it stops and how long the letter flies */
const VAN_CHANCE = 0.12;
const VAN_STOP = 1.6;
const LETTER_FLIGHT = 0.8;
const VAN_COLOUR = 0xd9352f;

/** Decorative street traffic and an occasional parrot. Only visible props occupy the shared batch. */
export class StreetLife {
  readonly mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshLambertMaterial(), MAX_CARS * 10 + 27);
  private readonly streets = new Set<Block>();
  private readonly windows = new Set<Block>();
  private readonly cars: Car[] = [];
  private readonly pose = new THREE.Object3D();
  private readonly root = new THREE.Matrix4();
  private readonly colour = new THREE.Color();
  private readonly point = new THREE.Vector3();
  private window?: Block;
  private birdTime = -10;
  private spawnIn = 0;
  /** how many cars the roads in view hold (counted at each try to add one) */
  private wanted = MIN_CARS;
  private count = 0;

  constructor() {
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  }

  edit(b: Block, added: boolean) {
    const set = road(b) ? this.streets : b.type.startsWith("window_") ? this.windows : null;
    if (added) set?.add(b);
    else set?.delete(b);
  }

  clear() {
    this.mesh.visible = false;
    this.cars.length = 0;
    this.window = undefined;
    this.birdTime = -10;
  }

  private visible(b: Block, camera: THREE.Camera) {
    const v = this.point.set(b.x, b.y + 0.4, b.z).project(camera);
    return Math.abs(v.x) < 1 && Math.abs(v.y) < 1 && Math.abs(v.z) <= 1;
  }

  private box(x: number, y: number, z: number, w: number, h: number, d: number, colour: number, tilt = 0) {
    this.pose.position.set(x, y, z);
    this.pose.scale.set(w, h, d);
    this.pose.rotation.set(tilt, 0, 0);
    this.pose.updateMatrix();
    this.mesh.setMatrixAt(this.count, this.pose.matrix.premultiply(this.root));
    this.mesh.setColorAt(this.count++, this.colour.setHex(colour));
  }

  private spawn(at: Lookup, camera: THREE.Camera) {
    let seen = 0, tiles = 0, places = 0;
    let route: { start: Lane; next: Lane; entering: boolean } | undefined;
    // no road leads into the view (a ring road whole on the screen): a car may start in the middle of one
    let inside: typeof route;
    const empty = this.cars.length < this.wanted / 2;
    const known = new Map<Block, boolean>();
    const long = (tile: Block) => { let v = known.get(tile); if (v === undefined) known.set(tile, v = connectedRoad(tile, at) >= MIN_NETWORK); return v; };
    for (const from of this.streets) {
      if (!this.visible(from, camera)) continue;
      tiles++;
      if (at(from.x, from.y + 1, from.z)) continue;
      for (const [dx, dz] of dirs) {
        const behind = along(from, -dx, -dz, at);
        const middle = !!behind && this.visible(behind, camera);
        // one place in five or so is looked at closely: a town has hundreds
        if (middle && (!empty || Math.random() > 0.2)) continue;
        if (!along(from, dx, dz, at)) continue;
        const start = laneAt(behind ?? from, dx, dz, at);
        if (start.width > 3 || start.tile !== (behind ?? from)) continue;
        // The entire incoming cross-section must end here. A newly widened
        // shoulder, an inside corner or a parked vehicle is not an entrance.
        if (!behind && !roadEnd(start, at)) continue;
        if (this.cars.some(c => level(c.from.tile) === level(from) &&
          Math.hypot(c.from.x - start.x, c.from.z - start.z) < 4)) continue;
        const next = nextLane(start, at);
        if (!next || (behind && next.tile !== from)) continue;
        const third = nextLane(next, at);
        const fourth = third && nextLane(third, at);
        if (!third || !fourth || fourth.tile === start.tile) continue;
        if (start.width > 1 && (third.dx !== dx || third.dz !== dz || fourth.dx !== dx || fourth.dz !== dz)) continue;
        if (!long(from)) continue;
        if (middle) {
          if (Math.random() * ++places < 1) inside = { start, next, entering: false };
        } else if (Math.random() * ++seen < 1) route = { start, next, entering: !!behind };
      }
    }
    this.wanted = Math.min(MAX_CARS, Math.max(MIN_CARS, Math.round(tiles / TILES_PER_CAR)));
    const within = !route && !!inside;
    route ??= inside;
    if (!route) return;
    const van = !this.cars.some(c => c.van) && Math.random() >= 1 - VAN_CHANCE; // the top of the range, so the other random choices' low draws never make a van
    if (van) explorer.see("van");
    this.cars.push({ from: route.start, to: route.next, age: route.entering ? 1 : 0,
      progress: route.entering || within ? 0 : -0.12, colour: van ? VAN_COLOUR : colours[Math.floor(Math.random() * colours.length)]!, exiting: false,
      ...(van ? { van: { stop: 0, letter: 0, delivered: false } } : {}) });
  }

  update(dt: number, camera: THREE.Camera, at: Lookup) {
    this.count = 0;
    this.spawnIn -= dt;
    if (this.spawnIn <= 0 && this.cars.length < this.wanted) {
      this.spawn(at, camera);
      // a view that has just come to a town fills soon; then one car now and then, as before
      this.spawnIn = this.cars.length < this.wanted / 2 ? 0.5 : 2.5;
    }
    // where every car is as the frame begins, for the distances between them
    const places = this.cars.map((car) => {
      const way = routeOf(car, at);
      return way ? onRoute(way, car.progress * way.length) : [car.from.x + (car.to.x - car.from.x) * car.progress, car.from.z + (car.to.z - car.from.z) * car.progress] as const;
    });
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const car = this.cars[i]!;
      const { from, to } = car;
      if (!this.streets.has(from.tile) || !this.streets.has(to.tile) ||
          (!this.visible(from.tile, camera) && !this.visible(to.tile, camera))) {
        this.cars.splice(i, 1);
        continue;
      }
      car.age += dt;
      // a bending tile is driven along its arc (routeOf); elsewhere the car goes straight from lane to lane
      const route = routeOf(car, at);
      const step = dt * 1.45 / Math.max(0.6, route ? route.length : Math.hypot(to.x - from.x, to.z - from.z));
      const progress = car.progress + step;
      const [x, z] = route ? onRoute(route, progress * route.length) : [from.x + (to.x - from.x) * progress, from.z + (to.z - from.z) * progress];
      const blocked = this.cars.some((other, otherIndex) => {
        if (other === car || level(other.from.tile) !== level(from.tile)) return false;
        const [px, pz] = places[otherIndex]!;
        const ox = px - x;
        const oz = pz - z;
        const ahead = ox * to.dx + oz * to.dz;
        if (ahead < 0 || ahead > 0.88 || Math.abs(ox * to.dz - oz * to.dx) > 0.39) return false;
        // Earlier arrivals have priority at crossings. Followers always yield.
        return (to.dx === other.to.dx && to.dz === other.to.dz) || i > otherIndex;
      });
      const van = car.van;
      if (van && van.stop > 0) {
        // stopped by the mailbox: the letter flies, then the van drives on (the box may go meanwhile: the letter simply vanishes)
        van.stop -= dt;
        van.letter += dt;
        if (van.mailbox && at(van.mailbox.x, van.mailbox.y, van.mailbox.z) !== van.mailbox) van.mailbox = undefined;
      } else if (!blocked) car.progress = progress;
      if (van && !van.delivered && van.stop <= 0 && car.progress >= 0.45 && car.progress < 0.6) {
        const box = mailboxBeside(car.to, at) ?? mailboxBeside(car.from, at);
        if (box && this.visible(box, camera)) {
          van.delivered = true;
          van.mailbox = box;
          van.stop = VAN_STOP;
          van.letter = 0;
        }
      }
      if (car.progress >= 1 && !car.exiting) this.driveOn(car, at);
      if (car.progress >= 1.34) {
        this.cars.splice(i, 1);
        continue;
      }
      this.drawCar(car, dt, at);
    }
    this.birdTime += dt;
    if (this.birdTime >= 0) this.parrot(camera, at);
    this.mesh.visible = this.count > 0;
    this.mesh.count = this.count;
    if (this.count) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.mesh.instanceColor!.needsUpdate = true;
    }
  }

  /** the end of its lane is reached: the next one of a turn begun, or the way the road goes on; with none it leaves */
  private driveOn(car: Car, at: Lookup): void {
    const { to } = car;
    if (!car.turn?.length) car.turn = junctionTurn(to, at);
    const planned = car.turn?.shift();
    const valid = planned && surface(planned.tile.x, level(planned.tile), planned.tile.z, at) === planned.tile;
    if (!valid) car.turn = undefined;
    const next = valid ? planned : nextLane(to, at);
    if (next) {
      car.from = to;
      car.to = next;
      car.progress--;
    } else car.exiting = true;
  }

  private drawCar(car: Car, dt: number, at: Lookup): void {
    const { van } = car;
    const turn = THREE.MathUtils.smoothstep(car.progress, 0, 0.55);
    // the route may have changed with this frame's progress (a car that has moved on): take it again for the final pose
    const now = routeOf(car, at);
    const at2 = now ? onRoute(now, car.progress * now.length) : undefined;
    const dx = at2 ? Math.cos(at2[2]) : THREE.MathUtils.lerp(car.from.dx, car.to.dx, turn);
    const dz = at2 ? Math.sin(at2[2]) : THREE.MathUtils.lerp(car.from.dz, car.to.dz, turn);
    const size = Math.min(1, car.age * 4, (1.34 - car.progress) / 0.34);
    this.root.makeRotationY(Math.atan2(-dz, dx));
    this.root.scale(this.point.setScalar(size));
    const honk = car.honk && car.honk > 0 ? (car.honk = Math.max(0, car.honk - dt)) : 0;
    const hop = honk ? Math.abs(Math.sin((HONK_S - honk) * Math.PI * 2 / HONK_S * 1.5)) * 0.08 : 0;
    this.root.setPosition(at2 ? at2[0] : THREE.MathUtils.lerp(car.from.x, car.to.x, car.progress), level(car.from.tile) + FLOOR_HEIGHT + hop,
      at2 ? at2[1] : THREE.MathUtils.lerp(car.from.z, car.to.z, car.progress));
    (car.at ??= new THREE.Vector3()).setFromMatrixPosition(this.root).y += 0.2;
    this.box(0, 0.124, 0, 0.69, 0.15, 0.34, car.colour);
    this.box(-0.035, 0.247, 0, 0.42, 0.11, 0.3, 0x2b435c);
    this.box(-0.045, 0.31, 0, 0.395, 0.035, 0.317, car.colour);
    for (const s of [-1, 1]) {
      for (const x of [-0.21, 0.21]) this.box(x, 0.068, s * 0.159, 0.13, 0.136, 0.054, 0x242534);
      this.box(0.347, 0.144, 0.107 * s, honk ? 0.05 : 0.018, honk ? 0.08 : 0.051, honk ? 0.11 : 0.08, honk && Math.sin(honk * 30) > 0 ? 0xffffff : 0xfff4b3);
    }
    this.box(-0.348, 0.131, 0, 0.018, 0.045, 0.27, 0xcc3844);
    if (van) {
      // the van: a white band and a yellow roof sign
      this.box(-0.05, 0.19, 0, 0.6, 0.03, 0.345, 0xf4f1ea);
      this.box(-0.05, 0.352, 0, 0.14, 0.05, 0.2, 0xffcf3f);
      if (van.stop > 0 && van.mailbox && van.letter < LETTER_FLIGHT) {
        const k = van.letter / LETTER_FLIGHT;
        const fromX = at2 ? at2[0] : THREE.MathUtils.lerp(car.from.x, car.to.x, car.progress), fromZ = at2 ? at2[1] : THREE.MathUtils.lerp(car.from.z, car.to.z, car.progress);
        const y0 = level(car.from.tile) + FLOOR_HEIGHT + 0.35;
        this.root.identity().setPosition(THREE.MathUtils.lerp(fromX, van.mailbox.x, k), THREE.MathUtils.lerp(y0, van.mailbox.y + 0.75, k) + Math.sin(Math.PI * k) * 0.6,
          THREE.MathUtils.lerp(fromZ, van.mailbox.z, k));
        this.box(0, 0, 0, 0.2, 0.02, 0.13, 0xfffdf6);
      }
    }
  }

  /** how far the moving car nearest to (x, z) is (Infinity: none) */
  nearestCar(x: number, z: number): number {
    let best = Infinity;
    for (const car of this.cars) if (car.at) best = Math.min(best, Math.hypot(car.at.x - x, car.at.z - z));
    return best;
  }

  /** a click: the moving car the ray passes nearest (within its size, nearer than `limit`) honks; false when none is hit */
  honk(ray: THREE.Ray, limit = Infinity): boolean {
    let best: Car | undefined;
    let bestAlong = limit;
    for (const car of this.cars) {
      if (!car.at || ray.distanceSqToPoint(car.at) > 0.45 * 0.45) continue;
      const along = ray.origin.distanceTo(car.at);
      if (along < bestAlong) {
        best = car;
        bestAlong = along;
      }
    }
    if (!best) return false;
    best.honk = HONK_S;
    return true;
  }

  private parrot(camera: THREE.Camera, at: Lookup) {
    if (!this.window) {
      let seen = 0;
      for (const w of this.windows) {
        if (!this.visible(w, camera)) continue;
        if (!windowFlightClear(w, at)) continue;
        if (Math.random() * ++seen < 1) this.window = w;
      }
      if (this.window) {
        explorer.see("parrot");
        soundAt("squawk", this.window.x, this.window.z);
      }
    }
    const w = this.window;
    const t = this.birdTime;
    if (!w || t > 4 || !this.windows.has(w)) {
      this.window = undefined;
      this.birdTime = -20 - Math.random() * 35;
      return;
    }
    const a = w.rot * Math.PI / 2;
    this.root.makeRotationY(a);
    const opening = THREE.MathUtils.smoothstep(Math.min(t, 2.4 - t), 0, 0.42);
    if (opening > 0) {
      this.root.setPosition(w.x, w.y, w.z);
      this.box(0, 0.5, 0.506, 0.64, 0.59 * opening, 0.012, 0x222738);
      const tilt = opening * 1.32;
      // The sash copies the placed window: a frame in its own colour around four glass panes.
      const frame = w.type === "window_wood" ? 0x8a5a3b : w.type === "window_shutters" ? 0x3f7a5a : 0xf4f4f0;
      const cos = Math.cos(tilt), sin = Math.sin(tilt);
      const part = (lx: number, ly: number, pw: number, ph: number, depth: number, colour: number) =>
        this.box(lx, 0.795 + ly * cos + 0.015 * sin, 0.523 - ly * sin + 0.015 * cos, pw, ph, depth, colour, -tilt);
      part(0, -0.295, 0.655, 0.59, 0.02, frame);
      for (const [lx, ly] of [[-0.145, -0.1475], [0.145, -0.1475], [-0.145, -0.4425], [0.145, -0.4425]] as const)
        part(lx, ly, 0.24, 0.245, 0.034, 0x8fcbe6);
      part(0, -0.295, 0.05, 0.59, 0.04, frame);
      part(0, -0.295, 0.655, 0.05, 0.04, frame);
    }
    if (t < 0.42) return;
    const flight = t - 0.42;
    this.root.scale(this.point.setScalar(Math.min(1, 4 - t)));
    this.root.setPosition(w.x + Math.sin(a) * (0.46 + flight * 1.45), w.y + 0.46 + flight * flight * 0.37, w.z + Math.cos(a) * (0.46 + flight * 1.45));
    this.box(0, 0, 0, 0.15, 0.15, 0.25, 0xe63c32);
    this.box(0, 0.078, 0.11, 0.145, 0.143, 0.14, 0xfc5344);
    this.box(0, 0.061, 0.197, 0.09, 0.07, 0.075, 0xffc237);
    this.box(0, -0.025, -0.2, 0.103, 0.046, 0.22, 0x366cda);
    for (const s of [-1, 1]) {
      this.box(s * 0.073, 0.102, 0.133, 0.02, 0.028, 0.025, 0x151929);
      this.box(s * 0.16, 0.051 + 0.11 * Math.sin(18 * t), 0, 0.203, 0.048, 0.157, 0x22b5c1);
    }
  }

  dispose() {
    this.mesh.dispose();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
