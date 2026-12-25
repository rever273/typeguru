import * as THREE from "three";
import { blockType, cellKey, WORLD } from "@typeguru/core";
import type { FlightPath } from "../life/skySights";
import { WATER_Y, type BlockMap } from "./blockMap";
import type { CoastMask } from "../coast";
import type { FarView } from "./farView";
import { animalOn, wildlifePatch, type GroundLifeSpot } from "../groundLife";
import type { LetterCell } from "../letterWords";
import { perchOf, type Perch } from "../pigeon";
import { SHIP_LOOKOUT, type SailingShip } from "../rareSights";
import type { SeaPlaces } from "../sealife";
import type { ViewCamera } from "./viewCamera";

/** Where the life of the world may appear: ways through the air and the open sea, flowers, letters, bare ground and what of it is in view. */

const UP_Y = new THREE.Vector3(0, 1, 0);
/** D230: the open sea a kraken needs round it */
const KRAKEN_RADIUS = 7;

export class SightPlaces {
  private readonly camera: THREE.OrthographicCamera;
  private readonly controls: ViewCamera["controls"];
  private readonly raycaster: THREE.Raycaster;

  /** `planted`: the cells of the planted trees; the ship and the kraken keep clear of each other */
  constructor(
    readonly view: ViewCamera,
    readonly map: BlockMap,
    readonly far: FarView,
    private readonly coast: CoastMask,
    private readonly planted: ReadonlySet<string>,
    private readonly ship: SailingShip,
    private readonly kraken: { near(x: number, z: number): boolean },
  ) {
    this.camera = view.camera;
    this.controls = view.controls;
    this.raycaster = view.raycaster;
  }

  /** a flock's way across the view: high above the builds (`lift` higher still), through a point near the middle of the screen, in any direction */
  readonly flightPath = (lift = 0): FlightPath | null => {
    const h = 16 + Math.random() * 8 + lift;
    this.raycaster.setFromCamera(new THREE.Vector2((Math.random() - 0.5) * 1.0, (Math.random() - 0.5) * 0.8), this.camera);
    const centre = new THREE.Vector3();
    if (!this.raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -h), centre)) return null;
    const a = Math.random() * Math.PI * 2;
    const dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
    const w = (this.camera.right - this.camera.left) / this.camera.zoom;
    const hh = (this.camera.top - this.camera.bottom) / this.camera.zoom;
    // a step along the ground looks shorter on screen by the cosine of the tilt: the way is long enough to leave the view at any angle
    const half = Math.hypot(w, hh) / 2 / Math.max(0.3, Math.cos(this.controls.getPolarAngle())) + 4;
    return { from: centre.addScaledVector(dir, -half), dir, length: half * 2 };
  };

  /** the flower blocks on the screen (at most 200), in random order, for the butterflies; none when the view is too far out to see them */
  readonly flowerSpots = (): THREE.Vector3[] => {
    if (this.camera.zoom < 0.7 || this.far.shown) return [];
    const found: THREE.Vector3[] = [];
    const p = new THREE.Vector3();
    for (const b of this.map.ofChunks(this.view.visibleChunks())) {
      if (blockType(b.type)?.shape !== "flowers") continue;
      p.set(b.x, b.y + 0.5, b.z).project(this.camera);
      if (Math.abs(p.x) < 0.85 && Math.abs(p.y) < 0.85 && p.z < 1) found.push(new THREE.Vector3(b.x, b.y + this.map.drop(b), b.z));
      if (found.length >= 200) break;
    }
    for (let i = found.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [found[i], found[j]] = [found[j]!, found[i]!];
    }
    return found;
  };

  /** a sight at this point can be seen (with a margin for its size) */
  readonly inSight = (point: THREE.Vector3): boolean => {
    const p = this.sightPoint.copy(point).project(this.camera);
    return Math.abs(p.x) < 1.1 && Math.abs(p.y) < 1.15;
  };
  private readonly sightPoint = new THREE.Vector3();
  readonly highFlightPath = (): FlightPath | null => this.flightPath(6);
  readonly ufoPath = (): FlightPath | null => (this.camera.zoom >= 0.5 && !this.far.shown ? this.flightPath(4) : null);
  /** the height just above the highest block of a column (0 over the sea) */
  readonly groundTop = (x: number, z: number): number => {
    for (let y = WORLD.maxY; y >= 0; y--) if (this.map.has(x, y, z)) return y + 1;
    return WATER_Y;
  };
  /** open sea where a ship may sail: beyond the loaded map is the open ocean; inside it, the way keeps clear of land and of piers and boats */
  private seaClear = (x: number, z: number): boolean => {
    const around = this.coast.isKnown(x - 2, z - 2) && this.coast.isKnown(x + 2, z + 2) && this.coast.isKnown(x - 2, z + 2) && this.coast.isKnown(x + 2, z - 2);
    if (this.coast.isKnown(x, z) && !this.coast.isOpenSea(x, z, around ? 2 : 0)) return false;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (this.map.has(x + dx, 0, z + dz)) return false;
    return !this.kraken.near(x, z);
  };
  /** D229: the way on for a ship that somebody follows: the heading nearest to its own with open sea ahead, in a narrow bay the one with the most of it */
  readonly seaCourse = (at: THREE.Vector3, heading: number): number => {
    let best = heading, most = 0;
    for (let k = 0; k <= 24; k++) {
      // straight on, then a little to the one side and to the other, up to turning back
      const a = heading + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 12);
      let run = 0;
      while (run < SHIP_LOOKOUT && this.seaClear(Math.round(at.x + Math.sin(a) * (run + 2)), Math.round(at.z + Math.cos(a) * (run + 2)))) run += 2;
      if (run > most) [best, most] = [a, run];
      if (run >= SHIP_LOOKOUT) break;
    }
    return best;
  };
  /** a sailing ship's way: through open sea near the middle of the view, crossing it, with no land or anything built on the water near it */
  readonly seaLane = (): FlightPath | null => {
    if (this.camera.zoom < 0.45 || this.far.shown) return null;
    const w = (this.camera.right - this.camera.left) / this.camera.zoom;
    const hh = (this.camera.top - this.camera.bottom) / this.camera.zoom;
    const half = Math.min(70, Math.hypot(w, hh) / 2 / Math.max(0.3, Math.cos(this.controls.getPolarAngle())) + 4);
    for (let tries = 0; tries < 6; tries++) {
      // a point of sea on the screen
      this.raycaster.setFromCamera(new THREE.Vector2((Math.random() - 0.5) * 1.2, (Math.random() - 0.5) * 1.1), this.camera);
      const centre = new THREE.Vector3();
      if (!this.raycaster.ray.intersectPlane(new THREE.Plane(UP_Y, -WATER_Y), centre)) return null;
      centre.set(Math.round(centre.x), WATER_Y, Math.round(centre.z));
      // the middle of the way lies in sea the map has loaded (not in an island still loading)
      if (!this.coast.isOpenSea(centre.x, centre.z, 3) || !this.seaClear(centre.x, centre.z)) continue;
      const turn = Math.random() * Math.PI * 2;
      for (let k = 0; k < 6; k++) {
        const a = turn + (k * Math.PI) / 6;
        const dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
        let ok = true;
        for (let d = -half; d <= half && ok; d += 2) ok = this.seaClear(Math.round(centre.x + dir.x * d), Math.round(centre.z + dir.z * d));
        // either way along the line; a ship may sail it in both directions
        if (ok) return Math.random() < 0.5
          ? { from: centre.clone().addScaledVector(dir, -half), dir, length: half * 2 }
          : { from: centre.clone().addScaledVector(dir, half), dir: dir.clone().negate(), length: half * 2 };
      }
    }
    return null;
  };

  /** the letter blocks on the screen (at most 400), for the words typed at them */
  letterCellsInView(): (LetterCell & { rot: number; type: string })[] {
    if (this.far.shown) return [];
    const out: (LetterCell & { rot: number; type: string })[] = [];
    const p = new THREE.Vector3();
    for (const [group, blocks] of this.map.byGroup) {
      if (!group.startsWith("letter_")) continue;
      for (const b of blocks) {
        p.set(b.x, b.y + 0.5, b.z).project(this.camera);
        if (Math.abs(p.x) > 1 || Math.abs(p.y) > 1 || p.z > 1) continue;
        out.push({ x: b.x, y: b.y, z: b.z, ch: b.type.slice(7), rot: b.rot, type: b.type });
        if (out.length >= 400) return out;
      }
    }
    return out;
  }

  /** the tops of the letter blocks on the screen with nothing on them, for the pigeon; none when the view is too far out */
  readonly letterPerches = (): Perch[] => {
    if (this.camera.zoom < 0.7 || this.far.shown) return [];
    const found: Perch[] = [];
    const p = new THREE.Vector3();
    for (const b of this.map.ofChunks(this.view.visibleChunks())) {
      const t = blockType(b.type);
      if (t?.shape !== "letter" || this.map.cells.has(cellKey(b.x, b.y + 1, b.z))) continue;
      const key = cellKey(b.x, b.y, b.z);
      p.set(b.x, b.y + 1, b.z).project(this.camera);
      if (Math.abs(p.x) > 0.8 || Math.abs(p.y) > 0.8 || p.z > 1) continue;
      const perch = perchOf(key, b, t, this.map.drop(b), Math.random() < 0.5);
      if (perch) found.push(perch);
      if (found.length >= 100) break;
    }
    return found;
  };
  readonly letterStands = (key: string): boolean => {
    const b = this.map.cells.get(key);
    return !!b && blockType(b.type)?.shape === "letter";
  };

  /** D165: open sea in the view for the dolphins and the whale: on the screen, no land near, nothing built on the water around */
  readonly seaPlaces: SeaPlaces = {
    spot: (radius) => {
      for (let i = 0; i < 12; i++) {
        this.raycaster.setFromCamera(new THREE.Vector2((Math.random() - 0.5) * 1.3, (Math.random() - 0.5) * 1.2), this.camera);
        const p = new THREE.Vector3();
        if (!this.raycaster.ray.intersectPlane(new THREE.Plane(UP_Y, -WATER_Y), p)) continue;
        const x = Math.round(p.x), z = Math.round(p.z);
        if (this.seaPlaces.open(x, z, radius)) return p.set(x, WATER_Y, z);
      }
      return null;
    },
    open: (x, z, radius) => {
      const p = new THREE.Vector3(x, WATER_Y, z).project(this.camera);
      if (Math.abs(p.x) > 0.9 || Math.abs(p.y) > 0.85 || !this.coast.isOpenSea(x, z, radius)) return false;
      for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) if (this.map.has(x + dx, 0, z + dz)) return false;
      return true;
    },
  };

  /** D230: where the kraken comes up: beside the way of a ship in view, else anywhere in the open sea in view */
  readonly krakenPlace = (): THREE.Vector3 | null => {
    if (this.camera.zoom < 0.45 || this.far.shown) return null;
    const ship = this.ship.where;
    if (ship) for (const side of Math.random() < 0.5 ? [1, -1] : [-1, 1]) {
      const x = Math.round(ship.x + Math.sin(ship.heading) * 8 + Math.cos(ship.heading) * 7 * side);
      const z = Math.round(ship.z + Math.cos(ship.heading) * 8 - Math.sin(ship.heading) * 7 * side);
      if (this.seaPlaces.open(x, z, KRAKEN_RADIUS)) return new THREE.Vector3(x, WATER_Y, z);
    }
    const spot = this.seaPlaces.spot(KRAKEN_RADIUS);
    // never on the line the ship is sailing
    return ship && spot && Math.abs((spot.x - ship.x) * Math.cos(ship.heading) - (spot.z - ship.z) * Math.sin(ship.heading)) < 6 ? null : spot;
  };

  private readonly wildlifePoint = new THREE.Vector3();
  private readonly wildlifeScreen = new THREE.Vector2();
  private readonly wildlifePlane = new THREE.Plane(UP_Y, -1);
  private bareGround = (x: number, z: number): string | undefined => {
    if (!this.coast.isKnown(x, z)) return;
    const key = cellKey(x, 0, z);
    const ground = this.map.cells.get(key);
    if (!ground || !animalOn(ground.type) || this.planted.has(key)) return;
    for (let y = 1; y <= WORLD.maxY; y++) if (this.map.has(x, y, z)) return;
    return ground.type;
  };

  readonly groundLifeSpots = (): GroundLifeSpot[] => {
    const byTerrain = new Map<string, GroundLifeSpot>();
    // Sample all parts of the screen and keep one eligible spot per terrain.
    const start = Math.floor(Math.random() * 64);
    for (let i = 0; i < 64; i++) {
      const sample = (start + i) % 64;
      const col = sample % 8, row = Math.floor(sample / 8);
      this.wildlifeScreen.set((col + Math.random() - 4) * .23, (row + Math.random() - 4) * .22);
      this.raycaster.setFromCamera(this.wildlifeScreen, this.camera);
      if (!this.raycaster.ray.intersectPlane(this.wildlifePlane, this.wildlifePoint)) continue;
      const x = Math.round(this.wildlifePoint.x), z = Math.round(this.wildlifePoint.z);
      const terrain = this.map.cells.get(cellKey(x, 0, z))?.type;
      if (!terrain || !animalOn(terrain) || byTerrain.has(terrain)) continue;
      const patch = wildlifePatch(x, z, terrain, this.bareGround);
      if (patch) byTerrain.set(terrain, { x, z, terrain, patch });
    }
    return [...byTerrain.values()];
  };

  readonly groundLifeVisible = ({ x, z }: GroundLifeSpot): boolean => {
    const p = this.wildlifePoint.set(x, 1, z).project(this.camera);
    return Math.abs(p.x) < .92 && Math.abs(p.y) < .9 && Math.abs(p.z) < 1;
  };
}
