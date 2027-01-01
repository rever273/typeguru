import * as THREE from "three";
import { FLOOR_HEIGHT, isRoadway, restsOnFloor } from "@typeguru/core";
import { talents } from "./reactions";
import { arriveX, arriveZ, BYPASS_OFFSET, gestures, laneX, laneZ, pause, resume, spawn, VISIT_KNOCK, VISIT_STEP, visitLength, worldX, worldZ, type Person } from "./life/walker";
import { parts, WalkerFigures } from "./life/walkerFigures";
import { directions, doors, findVisit, homeSidewalk, inArea, keyOf, pick, planWalk, walkable, walkways, type Lookup, type Path, type Tile, type VisitHome } from "./life/walkways";

export { VISIT_INSIDE, VISIT_KNOCK, VISIT_STEP, visitPose } from "./life/walker";
export { findVisit, HOME_FRONT_MIN, HOME_WALK_RADIUS, homeSidewalk, planWalk, walkways } from "./life/walkways";

/** The people of the world: who is in the crowd, where each walks and what each stops for (one person: walker.ts, the drawing: walkerFigures.ts). */

const LETTER_DURATION = 1.8;
/** 2026-12-21: a footbridge deck is walked at the level of a pavement (one cell above its block) and only along its length, never through its rails */
const footbridges = new Set(["footbridge_wood", "footbridge_stone"]);

export interface HomeResident {
  key: string;
  plot: readonly [number, number, number, number];
  /** open pages of the owner: all of them are one person, shown once */
  pages: number;
}
/** the UTC day of a time: a walker goes into the same home at most once a day */
export const visitDay = (ms: number): number => Math.floor(ms / 86_400_000);
/** the look of a home's person: from the home's public key, never from the owner's own costume */
export const residentCode = (key: string): number => parseInt(key.slice(-2), 16) % 100;

/** D173: at most this many walkers however many pages are online (each one is ~20 boxes a frame) */
export const MAX_WALKERS = 40;
/** TG_013 stage 9: at most this many of them are anchored to a home (they count inside MAX_WALKERS) */
const MAX_RESIDENTS = 12;
/** D225: from this zoom on people gather in the view (farther out they are specks); how long one is out of it first, and the pavement each needs */
const GATHER_ZOOM = 0.35;
const AWAY_S = 2;
/** D229: somebody just beyond the edge (so far from the middle, 1 being the edge) is left alone longer: the player may be going after them */
const NEAR_EDGE = 1.6;
const NEAR_EDGE_S = 15;
const TILES_PER_PERSON = 6;

/** the person of a home, on the sidewalk before it */
interface Anchor {
  key: string;
  anchor: Path;
  radius: number;
  pages: number;
}

export class Walkers {
  private at: Lookup = () => undefined;
  private houses: readonly VisitHome[] = [];
  private self?: { code: number; home?: string };
  private changed = false;
  /** home keys this page's own walker went into today (`day:key`): each is reported once */
  private readonly reported = new Set<string>();
  /** called when this page's own walker goes into a finished home */
  onVisit?: (key: string) => void;
  readonly group = new THREE.Group();
  private readonly tiles = new Set<Tile>();
  private readonly doorways = new Set<Tile & { rot: number }>();
  private paths = new Map<string, Path>();
  private people: Person[] = [];
  private dirty = false;
  private count = 0;
  private codes?: readonly number[];
  private homes?: readonly HomeResident[];
  private readonly figures = new WalkerFigures(this.group);
  private get mesh() {
    return this.figures.mesh;
  }
  private get glyphs() {
    return this.figures.glyphs;
  }

  /** the walking tile of each footbridge block (one cell above it, so a pavement beside its end joins it) */
  private readonly decks = new Map<object, Tile>();

  edit(block: Tile & { type: string; rot?: number }, added: boolean, at: (x: number, y: number, z: number) => { type: string } | undefined) {
    if (footbridges.has(block.type)) {
      const deck = this.decks.get(block);
      if (deck) {
        this.tiles.delete(deck);
        this.decks.delete(block);
      }
      if (added) {
        const tile = { x: block.x, y: block.y + 1, z: block.z, axis: (block.rot ?? 0) % 2 === 0 ? "z" as const : "x" as const };
        this.decks.set(block, tile);
        this.tiles.add(tile);
      }
    } else if (walkable.has(block.type)) {
      if (added) this.tiles.add(block);
      else this.tiles.delete(block);
    } else if (doors.has(block.type)) {
      const door = block as Tile & { type: string; rot?: number };
      if (added) this.doorways.add({ x: door.x, y: door.y, z: door.z, rot: door.rot ?? 0 });
      else for (const d of this.doorways) if (d.x === door.x && d.y === door.y && d.z === door.z) this.doorways.delete(d);
    } else if (block.type !== "bench" && !isRoadway(block.type) &&
      (this.dirty || !this.tiles.size || !walkable.has(at(block.x, block.y - 1, block.z)?.type ?? ""))) return;
    this.dirty = true;
  }

  private camera?: THREE.OrthographicCamera;
  private gather = 0;
  private readonly spot = new THREE.Vector3();
  /** D225: the view: the people without a home walk where it is, and whoever is out of it is not drawn */
  setView(camera: THREE.OrthographicCamera) {
    this.camera = camera;
  }
  /** how far a place is from the middle of the view: 1 at its edge */
  private reach(x: number, y: number, z: number): number {
    const p = this.spot.set(x, y + 0.4, z).project(this.camera!);
    return Math.max(Math.abs(p.x), Math.abs(p.y));
  }
  private readonly shown = (t: Tile): boolean => this.reach(t.x, t.y, t.z) < 0.95;

  /**
   * D225: people without a home who have been out of the view for a while come back into it: from a pavement just beyond its edge, so they walk
   * in; where no pavement leads into the view, on one inside it. Never more of them than the pavement in view has room for. Their number in
   * the world does not change: before, they walked about the whole loaded map, mostly where nobody was looking.
   */
  private bring(dt: number): void {
    if (!this.camera || this.camera.zoom < GATHER_ZOOM) return;
    let inside = 0;
    const lost: Person[] = [];
    for (const p of this.people) {
      const reach = this.reach(worldX(p), p.from.y, worldZ(p));
      if (reach < 1.05) {
        p.away = 0;
        inside++;
      } else if (!p.home && !p.gesture && (p.away = (p.away ?? 0) + dt) > (reach < NEAR_EDGE ? NEAR_EDGE_S : AWAY_S)) lost.push(p);
    }
    this.gather -= dt;
    if (!lost.length || this.gather > 0) return;
    this.gather = 0.5;
    const edge: Path[] = [], middle: Path[] = [];
    for (const t of this.paths.values()) {
      if (!t.neighbours.length || t.bypass) continue;
      const r = this.reach(t.x, t.y, t.z);
      if (r < 0.95) middle.push(t);
      else if (r > 1.05 && r < 1.3) edge.push(t);
    }
    const inward = (t: Path) => t.neighbours.reduce((a, b) => (this.reach(b.x, b.y, b.z) < this.reach(a.x, a.y, a.z) ? b : a));
    const ways = edge.filter((t) => { const n = inward(t); return this.reach(n.x, n.y, n.z) < this.reach(t.x, t.y, t.z) - 0.005; });
    const room = Math.max(2, Math.floor(middle.length / TILES_PER_PERSON)) - inside;
    // a few at a time, so a crowd does not march in as one
    for (const p of lost.slice(0, Math.max(0, Math.min(3, room)))) {
      if (!middle.length) return;
      const free = (ways.length ? ways : middle).filter((t) => !this.people.some((o) => o.from === t));
      if (!free.length) return;
      const from = pick(free);
      p.from = from;
      p.to = ways.length ? inward(from) : pick(from.neighbours);
      p.route = p.turn = undefined;
      p.progress = p.away = 0;
      p.age = ways.length ? undefined : 0;
      p.heading = NaN;
      p.offsetX = laneX(p);
      p.offsetZ = laneZ(p);
    }
  }

  /** the finished homes in view that passing walkers may visit */
  setHouses(houses: readonly VisitHome[]) {
    this.houses = houses;
  }

  /** this page's own walker: its look code, and its home when it lives at one (then the home's person is this page's walker) */
  setSelf(code: number | undefined, home?: string) {
    const next = code === undefined ? undefined : { code, home };
    if (next?.code === this.self?.code && next?.home === this.self?.home) return;
    this.self = next;
    this.changed = true;
  }

  sync(count: number, occupied: Lookup, codes?: readonly number[], homes?: readonly HomeResident[]) {
    this.at = occupied;
    if (!this.dirty && !this.changed && this.count === count && this.codes === codes && this.homes === homes) return;
    this.changed = false;
    this.codes = codes;
    this.homes = homes;
    const changedPaths = this.dirty;
    if (changedPaths) this.paths = walkways(this.tiles, occupied, this.doorways);
    this.dirty = false;
    this.count = count;
    const available = [...this.paths.values()];
    const anchors = available.length ? this.anchors(homes ?? []) : [];
    let poolCount = count;
    for (const a of anchors) poolCount = Math.max(0, poolCount - a.pages);
    const target = available.length ? Math.min(poolCount, MAX_WALKERS - anchors.length) : 0;
    const self = this.self;
    const selfAnchored = self?.home !== undefined && anchors.some(a => a.key === self.home);
    const needed = this.looksNeeded(target, anchors, selfAnchored);
    const wanted = new Map(anchors.map(a => [a.key, a]));
    // who is no longer here goes
    this.people = this.people.filter(p => {
      if (p.home) {
        const keep = wanted.has(p.home.key);
        if (!keep) resume(p);
        return keep;
      }
      const left = needed.get(p.code) ?? 0;
      if (!left) resume(p);
      else needed.set(p.code, left - 1);
      return left > 0;
    });
    const used = new Set<Path>();
    for (const person of this.people) this.settle(person, occupied, wanted, available, used, changedPaths);
    // and who is new comes: the people of the homes, then the rest on free tiles
    for (const a of wanted.values()) {
      const p: Person = spawn(a.anchor, residentCode(a.key));
      p.home = { key: a.key, x: a.anchor.x, z: a.anchor.z, radius: a.radius };
      p.offsetX = laneX(p);
      p.offsetZ = laneZ(p);
      this.people.push(p);
      used.add(a.anchor);
    }
    const free = available.filter(p => !used.has(p));
    for (const [code, missing] of needed) for (let n = 0; n < missing; n++) {
      const i = Math.floor(Math.random() * free.length);
      const start = free[i] ?? pick(available);
      if (free.length) {
        free[i] = free[free.length - 1]!;
        free.pop();
      }
      const p = spawn(start, code);
      p.offsetX = laneX(p);
      p.offsetZ = laneZ(p);
      this.people.push(p);
    }
    const mine = (p: Person) => self !== undefined && (selfAnchored ? p.home?.key === self.home : !p.home && p.code === self.code);
    const own = this.people.find(p => p.own && mine(p)) ?? this.people.find(mine);
    for (const p of this.people) p.own = p === own;
    const total = target + anchors.length;
    if (!total) {
      if (this.mesh) this.mesh.count = 0;
      return;
    }
    this.figures.reserve(total);
    this.step(0, true);
  }

  /** the homes of people who are here, with a real sidewalk: each one's open pages become a single person at the home */
  private anchors(homes: readonly HomeResident[]): Anchor[] {
    const anchors: Anchor[] = [];
    for (const h of homes) {
      if (anchors.length >= MAX_RESIDENTS || h.pages < 1) continue;
      const walk = homeSidewalk(h.plot, this.paths);
      if (walk) anchors.push({ key: h.key, ...walk, pages: h.pages });
    }
    return anchors;
  }

  /** how many people of each look (beside those at the homes) the crowd of `target` needs */
  private looksNeeded(target: number, anchors: readonly Anchor[], selfAnchored: boolean): Map<number, number> {
    const { codes, self } = this;
    let pool = codes ? [...codes] : undefined;
    for (const a of anchors) {
      for (let i = 0; i < a.pages && pool?.length; i++) {
        const at = pool.indexOf(residentCode(a.key));
        pool.splice(at < 0 ? pool.length - 1 : at, 1);
      }
    }
    if (!anchors.length) pool = codes ? [...codes] : undefined;
    // a crowd larger than the cap: an even sample of the codes ordered by kind, so every kind keeps its share
    const ordered = pool && pool.length > target ? pool.sort((a, b) => a % 10 - b % 10 || a - b) : pool;
    const needed = new Map<number, number>();
    for (let i = 0; i < target; i++) {
      const code = ordered?.length ? ordered[Math.floor(i * ordered.length / target)]! : i % 100;
      needed.set(code, (needed.get(code) ?? 0) + 1);
    }
    // this page's own walker is always in the crowd (a sample of a large crowd could leave it out): the most common look gives up one
    if (self && !selfAnchored && target > 0 && !needed.has(self.code)) {
      let top = -1, most = 0;
      for (const [code, k] of needed) if (k > most) { most = k; top = code; }
      if (most === 1) needed.delete(top);
      else needed.set(top, most - 1);
      needed.set(self.code, 1);
    }
    return needed;
  }

  /** a person who stays: on the same way if it is still there, else somewhere else */
  private settle(person: Person, occupied: Lookup, wanted: Map<string, Anchor>, available: readonly Path[], used: Set<Path>, changedPaths: boolean): void {
    const f = person.fixture;
    if (f && occupied(f.x, f.y, f.z) !== f) resume(person);
    const from = this.paths.get(keyOf(person.from));
    const to = this.paths.get(keyOf(person.to));
    const a = person.home ? wanted.get(person.home.key) : undefined;
    if (a) {
      if (person.home?.x !== a.anchor.x || person.home.z !== a.anchor.z) person.route = undefined;
      person.home = { key: a.key, x: a.anchor.x, z: a.anchor.z, radius: a.radius };
      wanted.delete(a.key);
    }
    if (changedPaths) person.route = undefined;
    if (from && to && from.neighbours.includes(to) && inArea(from, person.home) && inArea(to, person.home)) {
      person.from = from;
      person.to = to;
      used.add(from);
    } else {
      resume(person);
      person.from = a ? a.anchor : pick(available);
      person.to = pick(person.from.neighbours);
      person.turn = undefined;
      person.route = undefined;
      person.progress = 0;
      person.offsetX = person.from.bypass ? BYPASS_OFFSET : laneX(person);
      person.offsetZ = person.from.bypass ? BYPASS_OFFSET : laneZ(person);
      used.add(person.from);
    }
  }

  applaud() {
    const free = this.people.filter(p => !p.gesture && !p.cooldown);
    if (!free.length) return false;
    const p = pick(free);
    pause(p, "clap", 2.4, Math.atan2(p.to.x - p.from.x, p.to.z - p.from.z));
    return true;
  }

  greet(ray: THREE.Ray, limit: number, sound?: (voice: number) => void) {
    if (!this.mesh || !this.group.visible || !this.mesh.count) return false;
    const centre = new THREE.Vector3();
    let hit: Person | undefined;
    for (const [i, p] of this.people.entries()) {
      if (p.gesture === "visit") continue;
      centre.fromArray(this.mesh.instanceMatrix.array, i * parts * 16 + 12);
      const distance = centre.distanceTo(ray.origin);
      if (distance >= limit || ray.distanceSqToPoint(centre) > 0.081) continue;
      hit = p;
      limit = distance;
    }
    if (!hit) return false;
    resume(hit);
    pause(hit, "wave", 1.8, Math.atan2(-ray.direction.x, -ray.direction.z));
    sound?.(hit.code);
    return true;
  }

  /** a walker that has just reached a tile by a finished home's door goes in, once a day for each home */
  private knockIn(p: Person) {
    const spot = findVisit(p.from.x, p.from.y, p.from.z, this.at, this.houses, p.home?.key);
    if (!spot) return false;
    const day = visitDay(Date.now());
    if (p.visited?.get(spot.key) === day || (p.own && this.reported.has(`${day}:${spot.key}`))) return false;
    if (this.people.some(other => other.fixture === spot.door)) return false;
    const { door, dx, dz } = spot;
    const sx = worldX(p), sz = worldZ(p);
    const kx = door.x - dx * 0.62, kz = door.z - dz * 0.62;
    const walk = Math.max(0.6, Math.hypot(kx - sx, kz - sz) / p.speed);
    pause(p, "visit", visitLength(walk), Math.atan2(dx, dz));
    p.fixture = door;
    p.visit = { key: spot.key, sx, sz, kx, kz, ix: door.x + dx * 0.15, iz: door.z + dz * 0.15, walk, fired: false };
    return true;
  }

  private stop(p: Person) {
    const { x, y, z } = p.from;
    for (const [dx, dz] of directions) {
      const base = this.at(x + dx, y, z + dz);
      const neighbour = this.at(x + dx, y + 1, z + dz);
      if (p.outfit.style === "explorer" && (doors.has(base?.type ?? "") || neighbour?.type.startsWith("window_") || base?.type.startsWith("window_"))) {
        pause(p, "photo", 2.5, Math.atan2(dx, dz));
        return;
      }
      const mailbox = base?.type === "mailbox" ? base : neighbour?.type === "mailbox" ? neighbour : null;
      if (mailbox && !this.people.some(other => other.fixture === mailbox)) {
        const [fx, fz] = directions[mailbox.rot]!;
        if (fx !== -dx || fz !== -dz) continue;
        pause(p, "post", 3.6, Math.atan2(dx, dz));
        p.fixture = mailbox;
        p.targetX = mailbox.x - dx * 0.55;
        p.targetZ = mailbox.z - dz * 0.55;
        return;
      }
      if (base?.type === "fountain") {
        pause(p, "coin", 1.6, Math.atan2(dx, dz));
        return;
      }
      if (base?.type === "keyboard_statue" || this.at(x + dx, y + 1, z + dz)?.type === "keyboard_statue") {
        pause(p, "photo", 2.5, Math.atan2(dx, dz));
        return;
      }
      const item = base?.type === "bench" || doors.has(base?.type ?? "") ? base : this.at(x + dx, y + 1, z + dz);
      if (!item || (item.type !== "bench" && !doors.has(item.type))) continue;
      const [fx, fz] = directions[item.rot]!;
      const seat = item.type === "bench";
      if (seat ? fx !== -dx || fz !== -dz : fx * dx + fz * dz === 0) continue;
      if (item.y > y && (!seat || !restsOnFloor(item.type, base?.type))) continue;
      if (this.people.some(other => other.fixture === item)) continue;
      pause(p, seat ? "sit" : "knock", seat ? 12 + Math.random() * 10 : 3.6, Math.atan2(dx, dz));
      p.fixture = item;
      p.machine = seat && Math.random() < 0.5;
      p.targetX = item.x - dx * (seat ? 0.055 : 0.26);
      p.targetZ = item.z - dz * (seat ? 0.055 : 0.26);
      p.seatHeight = 0.39 - (item.y === y ? FLOOR_HEIGHT : 0);
      return;
    }
    for (const other of this.people) {
      if (other === p || other.gesture || other.cooldown || other.from.y !== y) continue;
      const dx = worldX(other) - worldX(p), dz = worldZ(other) - worldZ(p);
      const distance = dx * dx + dz * dz;
      if (distance < 0.25 || distance > 1.44) continue;
      if (other.from !== p.from && !p.from.neighbours.includes(other.from)) continue;
      if (dx * (other.to.x - other.from.x) + dz * (other.to.z - other.from.z) >= 0) continue;
      const action = Math.random() < 0.5 ? "wave" : "talk";
      const duration = action === "wave" ? 1.8 : 4 + Math.random() * 3;
      pause(p, action, duration, Math.atan2(dx, dz));
      pause(other, action, duration, Math.atan2(-dx, -dz));
      p.partner = other;
      other.partner = p;
      p.reply = false;
      other.reply = true;
      return;
    }
    const action = Math.random() < 0.45 ? pick(talents[p.outfit.style]) : pick(gestures);
    pause(p, action, action === "letter" ? LETTER_DURATION : action === "type" || action === "read" ? 3.8 : 1.6 + Math.random() * 1.2,
      Math.atan2(p.to.x - x, p.to.z - z));
  }

  step(dt: number, paint = false) {
    const { figures } = this;
    if (!this.mesh?.count || !this.group.visible && !paint) return;
    if (dt > 0) this.bring(dt);
    for (const p of this.people) {
      if (p.gesture) this.perform(p, dt);
      else this.advance(p, dt);
      if (p.progress >= 1) this.arrive(p);
    }
    figures.begin(this.people.length, paint);
    for (const p of this.people) {
      // out of the view: the walk goes on, only the picture is put away
      if (!paint && this.camera && this.reach(worldX(p), p.from.y, worldZ(p)) > 1.25) figures.hide(p);
      else figures.draw(p, dt);
    }
    figures.end();
  }

  /** time passes in a gesture or a visit */
  private perform(p: Person, dt: number): void {
    p.elapsed += dt;
    const v = p.visit;
    if (v && !v.fired && p.elapsed >= v.walk + VISIT_KNOCK + VISIT_STEP) {
      // inside: this walker has been here today; this page's own walker reports it (once a day for each home)
      v.fired = true;
      const day = visitDay(Date.now());
      (p.visited ??= new Map()).set(v.key, day);
      if (p.own && !this.reported.has(`${day}:${v.key}`)) {
        this.reported.add(`${day}:${v.key}`);
        this.onVisit?.(v.key);
      }
    }
    if (p.elapsed >= p.duration) resume(p);
  }

  /** a step on the way, or round the end of it */
  private advance(p: Person, dt: number): void {
    p.cooldown = Math.max(0, p.cooldown - dt);
    if (p.turn) {
      p.turn.a += dt * p.speed / Math.hypot(p.turn.lx, p.turn.lz);
      if (p.turn.a >= Math.PI) {
        p.offsetX = -p.turn.lx;
        p.offsetZ = -p.turn.lz;
        p.turn = undefined;
        p.progress = 0;
      }
    } else p.progress += dt * p.speed / Math.hypot(p.to.x - p.from.x, p.to.z - p.from.z);
    if (p.age !== undefined && (p.age += dt) > 0.5) p.age = undefined;
  }

  /** the next tile is reached: where to go from it, or what to stop for */
  private arrive(p: Person): void {
    p.progress--;
    const recent = (p.recent ??= []);
    recent.push(keyOf(p.to));
    if (recent.length > 14) recent.shift();
    if (!p.route?.length) p.route = planWalk(p.to, p.from, recent, p.home, this.camera && !p.home ? this.shown : undefined);
    const next = p.route.pop() ?? p.from;
    p.offsetX = arriveX(p);
    p.offsetZ = arriveZ(p);
    const dead = next === p.from;
    if (dead && !p.to.bypass) {
      // tangent at the start of the circle must point along the walking direction
      const lx = p.offsetX, lz = p.offsetZ;
      const along = (p.to.x - p.from.x) * -lz + (p.to.z - p.from.z) * lx;
      p.turn = { lx, lz, s: along >= 0 ? 1 : -1, a: 0 };
    }
    p.from = p.to;
    p.to = next;
    if (dead) p.progress = 0;
    if (this.knockIn(p)) p.progress = 0;
    else if (!dead && p.cooldown === 0 && Math.random() < 0.2) {
      p.progress = 0;
      this.stop(p);
    }
  }

  turnLetters(cameraYaw: number): void {
    for (const { mesh, turn } of this.glyphs) if (mesh.visible) mesh.rotation.y = cameraYaw + turn;
  }

  dispose() {
    this.figures.dispose();
  }
}
