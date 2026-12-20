import * as THREE from "three";
import { soundAt } from "./worldSounds";
import { explorer } from "./explorer";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

type GroundCell = readonly [x: number, z: number];
const PATCH_SIZE = 9;
const NEIGHBOURS = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const;

type Shape = "mole" | "hare" | "crab" | "frog" | "bug" | "ladybug" | "ant" | "grasshopper" | "lizard" | "snail" | "worm" | "mouse" | "scorpion" | "alien";
type Motion = "burrow" | "hop" | "scuttle" | "crawl";
type Animal = { shape: Shape; motion: Motion; body: number; detail: number };

const ANIMAL_SCALE: Record<Shape, number> = {
  mole: .81, hare: .82, crab: .58, frog: .74, bug: .62, ladybug: .72,
  ant: .58, grasshopper: .66, lizard: .7, snail: .67, worm: .54, mouse: .7,
  scorpion: .64, alien: .73,
};

/** Variants share silhouettes where they read the same at this scale. */
const ANIMALS = {
  grass:         { shape: "mole",     motion: "burrow",  body: 0x403638, detail: 0xef9e93 },
  meadow:        { shape: "ladybug",  motion: "crawl",   body: 0xa93b2c, detail: 0x302622 },
  dry_grass:     { shape: "grasshopper", motion: "hop",  body: 0x87964f, detail: 0x4d5531 },
  savanna:       { shape: "ant",      motion: "scuttle", body: 0x342623, detail: 0x64412f },
  tundra:        { shape: "hare",     motion: "hop",     body: 0x938c77, detail: 0xe1ceac },
  moss:          { shape: "snail",    motion: "crawl",   body: 0xaf7950, detail: 0xfad5a3 },
  podzol:        { shape: "mouse",    motion: "scuttle", body: 0xa95a44, detail: 0xf3af99 },
  dirt:          { shape: "worm",     motion: "crawl",   body: 0xcf736e, detail: 0xe3a19a },
  coarse_dirt:   { shape: "bug",      motion: "scuttle", body: 0x26504d, detail: 0x68baa0 },
  mud:           { shape: "frog",     motion: "hop",     body: 0x79ad43, detail: 0xc4d478 },
  peat:          { shape: "frog",     motion: "hop",     body: 0x75924d, detail: 0xceb46b },
  sand:          { shape: "crab",     motion: "scuttle", body: 0xec8b59, detail: 0xffc18c },
  red_sand:      { shape: "crab",     motion: "scuttle", body: 0x95506e, detail: 0xe7959e },
  clay:          { shape: "snail",    motion: "crawl",   body: 0x996034, detail: 0xf4aa78 },
  gravel:        { shape: "lizard",   motion: "scuttle", body: 0x789080, detail: 0xccd3a1 },
  rocky_ground:  { shape: "scorpion", motion: "crawl",   body: 0x76554d, detail: 0xc09370 },
  volcanic_ash:  { shape: "lizard",   motion: "scuttle", body: 0x635b68, detail: 0xf39751 },
  snow:          { shape: "hare",     motion: "hop",     body: 0xf9f7ef, detail: 0xe9acb5 },
  ice:           { shape: "bug",      motion: "scuttle", body: 0x354c68, detail: 0x7cdddf },
  hay:           { shape: "mouse",    motion: "scuttle", body: 0xd6aa6d, detail: 0xf3d5a9 },
  moon_dust:     { shape: "alien",    motion: "hop",     body: 0x86bada, detail: 0xd9fcf1 },
  alien_soil:    { shape: "alien",    motion: "crawl",   body: 0xc899e6, detail: 0x78f4b4 },
} satisfies Record<string, Animal>;

export function animalOn(terrain: string): Animal | undefined {
  if (Object.hasOwn(ANIMALS, terrain)) return ANIMALS[terrain as keyof typeof ANIMALS];
}

/** Nine side-connected bare cells of the same terrain, in any shape. */
export function wildlifePatch(x: number, z: number, terrain: string, bareGround: (x: number, z: number) => string | undefined): GroundCell[] | undefined {
  if (bareGround(x, z) !== terrain) return;
  const cells: GroundCell[] = [[x, z]];
  const seen = new Set([`${x},${z}`]);
  for (let i = 0; i < cells.length; i++) {
    const [cx, cz] = cells[i]!;
    for (const [dx, dz] of NEIGHBOURS) {
      const nx = cx + dx, nz = cz + dz;
      const key = `${nx},${nz}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (bareGround(nx, nz) !== terrain) continue;
      cells.push([nx, nz]);
      if (cells.length === PATCH_SIZE) return cells;
    }
  }
}

/** Small low-poly silhouettes, merged into a single vertex-coloured mesh for each variant. */
function animalGeometry({ shape, body, detail }: Animal): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const eyes = 0x221d26;
  const oval = (x: number, y: number, z: number, w: number, h: number, d: number, color = body, tilt = 0) => {
    const g = new THREE.SphereGeometry(1, 7, 5).scale(w, h, d).rotateZ(tilt).translate(x, y, z);
    const rgb = new THREE.Color(color);
    const colors = new Float32Array(g.attributes.position!.count * 3);
    for (let i = 0; i < colors.length; i += 3) rgb.toArray(colors, i);
    g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    parts.push(g);
  };
  switch (shape) {
    case "mole":
      oval(0, .1, -.07, .15, .13, .21);
      oval(0, .14, .1, .12, .11, .12);
      oval(0, .12, .21, .05, .045, .056, detail);
      for (const s of [-1, 1]) {
        oval(s * .12, .035, .12, .085, .04, .075, detail);
        oval(s * .077, .17, .174, .014, .014, .012, eyes);
      }
      break;
    case "hare":
    case "mouse":
      oval(0, .13, -.056, .134, .124, .19);
      oval(0, .2, .11, .095, .098, .102);
      oval(0, .1, -.24, .062, .055, shape === "hare" ? .067 : .132, detail);
      for (const s of [-1, 1]) {
        const hare = shape === "hare";
        oval(.061 * s, hare ? .327 : .268, .09, hare ? .03 : .05, hare ? .106 : .052, .032, body, -.17 * s);
        oval(.064 * s, hare ? .339 : .269, .117, .02, hare ? .074 : .033, .013, detail, -.17 * s);
        oval(.068 * s, .22, .175, .017, .017, .012, eyes);
        oval(.102 * s, .04, -.088, .065, .04, .104);
      }
      break;
    case "crab":
    case "scorpion":
      oval(0, .086, 0, .156, .078, .1);
      for (const s of [-1, 1]) {
        for (const z of [-.076, -.016, .045]) oval(.142 * s, .039, z, .088, .022, .022);
        oval(.167 * s, .087, .102, .067, .048, .065, detail);
        oval(.195 * s, .084, .153, .03, .027, .051, detail);
        oval(.068 * s, .145, .052, .024, .035, .023, eyes);
      }
      if (shape === "scorpion") {
        oval(0, .126, -.133, .042, .099, .044, detail);
        oval(0, .209, -.096, .026, .028, .067);
      }
      break;
    case "frog":
      oval(0, .079, -.025, .14, .082, .135);
      oval(0, .096, .074, .115, .065, .09, detail);
      for (const s of [-1, 1]) {
        oval(.126 * s, .046, -.053, .065, .041, .089);
        oval(.067 * s, .148, .082, .04, .048, .038);
        oval(.07 * s, .159, .109, .02, .027, .012, eyes);
      }
      break;
    case "snail":
      oval(0, .038, 0, .075, .039, .179, detail);
      oval(0, .122, -.04, .102, .114, .104);
      for (const s of [-1, 1]) {
        oval(.04 * s, .082, .114, .017, .054, .019, detail);
        oval(.041 * s, .132, .114, .016, .016, .017, eyes);
      }
      break;
    case "worm":
      for (let i = 0; i < 6; i++) oval(Math.sin(i * .78) * .039, .034, i * .06 - .15, .043, .037, .053, i % 2 === 0 ? body : detail);
      break;
    case "lizard":
      oval(0, .06, -.006, .081, .052, .147);
      oval(0, .073, .13, .064, .049, .08, detail);
      oval(.018, .032, -.178, .034, .026, .147);
      for (const s of [-1, 1]) {
        for (const z of [-.075, .066]) oval(.081 * s, .03, z, .059, .023, .026);
        oval(.05 * s, .094, .149, .017, .018, .019, eyes);
      }
      break;
    case "ladybug":
      oval(0, .052, -.026, .106, .077, .135);
      oval(0, .041, .104, .053, .038, .047, detail);
      oval(0, .066, -.034, .004, .065, .13, detail);
      for (const s of [-1, 1]) {
        for (const z of [-.086, -.027, .032]) oval(.084 * s, .015, z, .044, .013, .012, detail);
        oval(.05 * s, .115, .017, .021, .012, .019, detail);
        oval(.073 * s, .101, -.045, .018, .012, .022, detail);
        oval(.041 * s, .106, -.099, .02, .012, .017, detail);
      }
      break;
    case "bug":
      oval(0, .073, -.037, .11, .075, .126);
      oval(0, .074, .099, .065, .047, .062, detail);
      for (const s of [-1, 1]) {
        for (const z of [-.08, 0, .056]) oval(.092 * s, .024, z, .061, .016, .016, detail);
        for (const z of [-.08, .012]) oval(.053 * s, .128, z, .022, .019, .022, detail);
      }
      break;
    case "ant":
      oval(0, .06, -.101, .079, .061, .083);
      oval(0, .053, .007, .038, .041, .07, detail);
      oval(0, .067, .099, .052, .048, .052);
      for (const s of [-1, 1]) {
        for (const z of [-.038, .005, .05]) oval(.063 * s, .023, z, .06, .013, .012, detail);
        oval(.033 * s, .089, .158, .011, .02, .045, detail);
      }
      break;
    case "grasshopper":
      oval(0, .074, -.035, .053, .063, .151);
      oval(0, .1, .103, .057, .054, .053);
      for (const s of [-1, 1]) {
        oval(.062 * s, .086, -.077, .03, .032, .098, detail);
        oval(.09 * s, .038, -.101, .024, .019, .11);
        oval(.026 * s, .132, .157, .01, .034, .06, detail);
      }
      break;
    case "alien":
      oval(0, .1, 0, .111, .105, .119);
      for (const s of [-1, 1]) {
        oval(.089 * s, .034, .012, .059, .034, .085);
        oval(.058 * s, .174, .031, .025, .081, .024, detail, -.24 * s);
        oval(.043 * s, .121, .099, .026, .03, .024, eyes);
      }
      break;
  }
  const geometry = mergeGeometries(parts)!;
  for (const part of parts) part.dispose();
  geometry.computeBoundingBox();
  return geometry;
}

export interface GroundLifeSpot { x: number; z: number; terrain: string; patch: GroundCell[] }

function contactShadow(): THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial> {
  const geometry = new THREE.CircleGeometry(1, 16).rotateX(-Math.PI / 2);
  const colors = new Float32Array(geometry.attributes.position!.count * 4);
  colors[3] = .28;
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 4));
  return new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false }));
}

/** One optional sighting for the local camera. It never becomes part of the map. */
export class GroundLife {
  readonly group = new THREE.Group();
  private readonly material = new THREE.MeshLambertMaterial({ vertexColors: true });
  private readonly models = new Map<string, THREE.BufferGeometry>();
  private readonly actor = new THREE.Group();
  private readonly shadow = contactShadow();
  private readonly lastSeen = new Map<string, number>();
  private sightings = 0;
  private wait = 4 + Math.random() * 5;
  private sighting?: {
    spot: GroundLifeSpot; age: number; duration: number; mesh: THREE.Mesh;
    angle: number; animal: Animal; shadowWidth: number; shadowDepth: number;
  };

  update(dt: number, candidates: () => readonly GroundLifeSpot[], visible: (spot: GroundLifeSpot) => boolean): void {
    if (!this.sighting) {
      this.wait -= dt;
      if (this.wait > 0) return;
      this.wait = 4 + Math.random() * 4;
      // The least recently seen eligible terrain gets a turn, regardless of how much of the screen it covers.
      let spot: GroundLifeSpot | undefined;
      let oldest = Infinity;
      for (const candidate of candidates()) {
        const seen = this.lastSeen.get(candidate.terrain) ?? 0;
        if (seen >= oldest) continue;
        spot = candidate;
        oldest = seen;
      }
      if (!spot) return;
      const animal = animalOn(spot.terrain);
      if (!animal) return;
      this.lastSeen.set(spot.terrain, ++this.sightings);
      explorer.see(animal.shape);
      const voice = animal.shape === "frog" ? "croak" : animal.shape === "mouse" ? "squeak" : animal.shape === "grasshopper" ? "cricket" : null;
      if (voice) soundAt(voice, spot.x, spot.z);
      this.wait = 20 + Math.random() * 15;
      let geometry = this.models.get(spot.terrain);
      if (!geometry) {
        geometry = animalGeometry(animal);
        this.models.set(spot.terrain, geometry);
      }
      const mesh = new THREE.Mesh(geometry, this.material);
      this.actor.add(this.shadow, mesh);
      this.group.add(this.actor);
      const [nx, nz] = spot.patch[1] ?? [spot.x, spot.z];
      const angle = animal.motion === "burrow" ? Math.random() * Math.PI * 2 : Math.atan2(nx - spot.x, nz - spot.z);
      const bounds = geometry.boundingBox!;
      const shadowWidth = animal.shape === "ladybug" ? .21 : (bounds.max.x - bounds.min.x) * .52;
      const shadowDepth = animal.shape === "ladybug" ? .24 : (bounds.max.z - bounds.min.z) * .52;
      this.sighting = { spot, age: 0, duration: 6 + Math.random() * 3, mesh, angle, animal, shadowWidth, shadowDepth };
    }
    const { spot, duration, mesh, angle, animal, shadowWidth, shadowDepth } = this.sighting;
    const age = this.sighting.age += dt;
    if (age >= duration || !visible(spot)) {
      this.clear();
      return;
    }
    const progress = THREE.MathUtils.smoothstep(age / duration, .15, .9);
    const travel = animal.shape === "ladybug" ? THREE.MathUtils.lerp(progress, THREE.MathUtils.smoothstep(progress, .35, .65), .6) : progress;
    const appear = THREE.MathUtils.smoothstep(Math.min(age, duration - age), 0, .55);
    const distance = animal.motion === "burrow" ? 0 : travel * (animal.motion === "crawl" ? .65 : 1);
    const jump = animal.motion === "hop" ? Math.max(0, Math.sin(travel * 4 * Math.PI)) * .19 : 0;
    const burrow = animal.motion === "burrow" ? (appear - 1) * .23 : 0;
    const size = ANIMAL_SCALE[animal.shape] * appear;
    this.actor.position.set(spot.x + Math.sin(angle) * distance, 1, spot.z + Math.cos(angle) * distance);
    this.actor.rotation.y = angle + (animal.shape === "crab" ? Math.PI / 2 : 0);
    mesh.position.y = jump + burrow;
    mesh.scale.setScalar(size);
    this.shadow.position.y = .007;
    this.shadow.scale.set(shadowWidth * size, 1, shadowDepth * size);
    this.shadow.material.opacity = 1 - jump * 2;
  }

  invalidate(x: number, z: number): void {
    if (this.sighting?.spot.patch.some(([cx, cz]) => cx === x && cz === z)) this.clear();
  }

  clear(): void {
    if (!this.sighting) return;
    this.actor.remove(this.sighting.mesh);
    this.group.remove(this.actor);
    this.sighting = undefined;
  }

  dispose(): void {
    this.clear();
    this.material.dispose();
    this.shadow.geometry.dispose();
    this.shadow.material.dispose();
    for (const geometry of this.models.values()) geometry.dispose();
    this.models.clear();
  }
}
