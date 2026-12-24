import * as THREE from "three";
import { Walkers, type HomeResident } from "./walkers";
import { LetterDrops, type DropHome } from "./letterDrops";
import { WorldLife } from "./worldLife";
import type { WorldCrowd } from "../api";
import { Butterflies } from "./butterflies";
import { perchOf, Pigeon, type Perch } from "./pigeon";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { blockType, cellKey, chunkKey, chunkOf, FLOOR_HEIGHT, isNameBoard, isRoadway, restsOnFloor, slotOf, slotsClash, wallBehind, WORLD, type BlockType } from "@typeguru/core";
import { cornerGeometry, disposeShapes, farGeometry, flatFormGeometry, plainCubeGeometry, shapeGeometry } from "./shapes";
import { FLAT_REACH, flatFormOf, isFlatForm } from "./flatForms";
import { fitOf, fittedType, isFitted } from "./fittedPieces";
import { HomeLife, type FinishedHome, type LitHome } from "./homeLife";
import { Interactions } from "./interactions";
import { buildTower, type TowerHandle, type TowerScreen } from "./tower";
import { buildPlaque, buildTree, disposeTreeShapes, type PlaqueStyleId, type TreeSpecies } from "./trees";
import { cornerOf, turnsCorners, type Corner } from "./corners";
import { portalRects, type Portal } from "./portals";
import { cubeMaterial, mergedMaterial, shapeMaterial, disposeTextures, worldFade, faceMaterial, layeredSurface, setSurfaceDetail, surfaceLayer, setLayerLimit, waterTexture } from "./textures";
import { growDepth, growing, Growth, STRAY } from "./growth";
import { layeredParts } from "./layeredParts";
import { chunksWithin, nearestFirst } from "./viewChunks";
import { MERGE_REGION_VERTICES, MERGE_VERTICES, mergedMesh, mergeTemplate, pieceVertices, showMerged, writeOut, type Piece, type Pose } from "./mergedParts";
import { Airship, Birds, cornerLight, RING, disposeAmbient, groundHaze, hasTufts, landShade, plantPose, tuftAt, tuftGeometry, tuftMaterial, variesBySite, warmCorners, type FlightPath } from "./ambient";
import { CoastMask, isCoastLand } from "./coast";
import { coastalWater } from "./water";
import { SeaLife, type SeaPlaces } from "./sealife";
import { Kraken } from "./kraken";
import { planDrop } from "./planGhost";
import { SignLabels } from "./signLabels";
import { animalOn, GroundLife, wildlifePatch, type GroundLifeSpot } from "./groundLife";
import { chooseViews, disposeOverview, OVERVIEW_ZOOM, OVERVIEW_ZOOM_OUT, overviewMesh, viewSwitch } from "./overview";
import { CLOUD_SHADE, cloudStrength, daylight, disposeSky, motionOf, setSkyTime, worldMotion, type Daylight } from "./sky";
import { Construction, type Cell } from "./construction";
import { SailingShip, SHIP_LOOKOUT, Ufo } from "./rareSights";
import { explorer } from "./explorer";
import type { LetterCell } from "./letterWords";
import type { Ambient } from "./worldSounds";

/**
 * The 3D view of TypeWorld (Three.js, WebGL). One InstancedMesh per block type holds every loaded block of that type, so a frame costs
 * about one draw call per type in view. Picking walks the grid cell by cell along the ray (no per-instance ray tests). It renders only on
 * demand: after a camera move, a resize or a change of the map; nothing runs while the scene is still, except (D161) the birds and the
 * sea's drift in the "beautiful" look while somebody is at the page.
 */

export interface Block {
  id: number;
  x: number;
  y: number;
  z: number;
  type: string;
  rot: number;
}

/** the height of the shapes lower than a cell, for picking (see shapes.ts) */
const PICK_HEIGHT: Partial<Record<string, number>> = { floor: 0.125, slab: 0.5, flowers: 0.3 };

export type Hover = { kind: "block"; block: Block; normal: [number, number, number] } | { kind: "water"; x: number; z: number } | null;

interface Ghost {
  x: number;
  y: number;
  z: number;
  /** the block that would be built (absent: an outline only) */
  type?: string;
  rot: number;
  tone: "ok" | "bad" | "destroy";
}

export interface CameraView {
  x: number;
  z: number;
  zoom: number;
  azimuth: number;
  polar: number;
}

interface Events {
  /** `at`: where the pointer is on the screen (absent when it left) */
  onHover(h: Hover, at?: { x: number; y: number }, tree?: { x: number; z: number }): void;
  onClick(h: Hover, touch: boolean, tree?: { x: number; z: number }): void;
  canGreet?(): boolean;
  onGreet?(voice: number): void;
  /** TG_014: a click on one of the viewer's own letters around their home */
  onLetter?(id: number): void;
  /** a click made a passing car honk */
  onHonk?(): void;
  onView(): void;
}

const WATER_Y = 0.85;
/** the sea quad, in cells: wider than the farthest view (D165: the dark far sea made its edge show at the widest zoom) */
const WATER_SIZE = 2400;
const UP_Y = new THREE.Vector3(0, 1, 0);
const VIEW_HEIGHT = 30;
/** D225: cars drive from this zoom on: a little farther out than the page ever opens (openingZoom), where nothing used to move on the roads */
const TRAFFIC_ZOOM = 0.4;
/** D230: the open sea a kraken needs round it */
const KRAKEN_RADIUS = 7;
/** cells round the screen that are loaded with it: more than the edges of loaded ground draw back (growth.ts) */
const VIEW_MARGIN = STRAY + 1;
/** the most chunks loaded for a view (within the sync's MAX_CHUNKS) */
const MAX_VIEW_CHUNKS = 2_300;
/** the ground read ahead round a view at rest: as wide as the view so many times farther out, up to so many chunks with the view's own */
const AHEAD = 2.5;
const MAX_AHEAD_CHUNKS = 1_200;
/** grass tufts are drawn from this zoom in */
const TUFT_ZOOM = 0.45;
/** 2026-12-23: a cell this many screen pixels wide or narrower: heavy pieces are drawn in their light form (shapeSets/far.ts) */
const LIGHT_PIXELS = 16;
/** the longest the shadows wait while loaded blocks appear one after another */
const SHADOWS_HELD_MS = 2_000;
/** the longest newly painted shallows wait for the rest of theirs */
const COAST_HELD_MS = 700;
/** the clock of appearing blocks, in seconds, always above 0 */
const growClock = (): number => performance.now() / 1000 + 10;
/** the longest the first blocks wait for their shaders */
const SHADERS_WAIT_MS = 2_500;
/** and when they are asked for without a first frame */
const SHADERS_START_MS = 1_000;
const TONES = { ok: 0x47d16c, bad: 0xff1919, destroy: 0xff3b30 } as const;
const SUN_DISTANCE = 120;
/** half the side of the sun's shadow area at zoom 1 (it shrinks as the camera zooms in: sharper shadows near) */
const SHADOW_HALF = 48;
/** cells the sun's shadow area moves by (see placeSun) */
const SHADOW_STEP = 8;
/** cells per side of a mesh region (4Г—4 chunks) */
const REGION = 64;
const SIDES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const;

// Region-local attributes must not leak into the shared catalogue geometry.
function instanceBytes(mesh: THREE.InstancedMesh, name: "fieldMask" | "skyCorners") {
  const size = name === "skyCorners" ? 4 : 1;
  const existing = mesh.geometry.getAttribute(name);
  if (existing) return existing;
  if (!mesh.geometry.getAttribute("fieldMask") && !mesh.geometry.getAttribute("skyCorners")) {
    const geometry = mesh.geometry.clone();
    mesh.geometry = geometry;
    mesh.addEventListener("dispose", () => geometry.dispose());
  }
  const attribute = new THREE.InstancedBufferAttribute(new Uint8Array(mesh.instanceMatrix.count * size), size, size === 4);
  mesh.geometry.setAttribute(name, attribute);
  return attribute;
}

// Internal walls can leak a dark line between level tiles under multisampling.
// One byte per instance, in SIDES order, avoids splitting a region into separate meshes.
function fieldFaces(mesh: THREE.InstancedMesh, blocks: readonly Pick<Block, "x" | "y" | "z" | "type">[], cells: ReadonlyMap<string, { type: string }>): void {
  const mask = instanceBytes(mesh, "fieldMask");
  blocks.forEach((b, i) => {
    let bits = 0;
    for (let j = 0; j < SIDES.length; j++) {
      const [dx, dy, dz] = SIDES[j]!;
      if (cells.get(cellKey(b.x + dx, b.y + dy, b.z + dz))?.type === b.type) bits |= 1 << j;
    }
    mask.setX(i, bits);
  });
  mask.needsUpdate = true;
}
/** D161: the birds and the sea stop after this long without input */
const IDLE_MS = 90_000;
/** D161: the shortest time between two frames of the birds and the sea (about 30 a second) */
const AMBIENT_FRAME_MS = 31;
/** up to this many dirty meshes are rebuilt in one frame whatever it takes (one edit touches fewer): a build never shows half done */
const REBUILD_AT_ONCE = 16;
/** more dirty meshes (a loaded area) are rebuilt over several frames, nearest the view first, about this long per frame */
const REBUILD_BUDGET_MS = 6;
/** what its neighbours make of a block (see WorldEngine.lookOf) */
interface Look {
  /** closed on all sides by solid cubes: never drawn */
  hidden: boolean;
  /** "" plain, "buried" turf under a solid cap, or a roof/stairs corner "outer:1" etc.: the mesh it is drawn by */
  form: string;
  /** D162: drawn this much lower (street furniture resting on a pavement) */
  drop: number;
  /** contact darkening and land shade, the instance colour */
  tint: number;
  /** Low byte: solid neighbours above in RING order. Next four bits: warm corners. */
  sky: number;
  /** rock fields: the sides that meet the same rock (bits in SIDES order) */
  field: number;
  /** nothing on top (a grass tuft may grow there) */
  open: boolean;
}
/** the chunks a rectangle of cells touches */
function* chunkRange(x0: number, x1: number, z0: number, z1: number): Generator<[number, number]> {
  for (let cx = chunkOf(x0); cx <= chunkOf(x1); cx++) for (let cz = chunkOf(z0); cz <= chunkOf(z1); cz++) yield [cx, cz];
}
const HIDDEN: Look = { hidden: true, form: "", drop: 0, tint: 1, sky: 0, field: 0, open: false };
/** a full opaque cube hides what it touches */
const solidCache = new Map<string, boolean>();
const solid = (type: string): boolean => {
  let v = solidCache.get(type);
  if (v === undefined) {
    const t = blockType(type);
    v = !!t && t.shape === "cube" && !t.faces.some((f) => f.p === "glass" || f.p === "light");
    solidCache.set(type, v);
  }
  return v;
};

/** D154: how far wall decor reaches out from its wall (from its shape), for picking: a ray passing farther from the wall goes on */
const reachCache = new Map<string, number>();
const decorReach = (t: BlockType): number => {
  let v = reachCache.get(t.id);
  if (v === undefined) {
    const g = shapeGeometry(t);
    if (!g.boundingBox) g.computeBoundingBox();
    v = Math.min(1, Math.max(0.15, (g.boundingBox?.max.z ?? 0.5) + 0.5));
    reachCache.set(t.id, v);
  }
  return v;
};

/** D157: keeps the newest 300 measurements */
const keepLast = (list: number[], value: number): void => {
  list.push(value);
  if (list.length > 300) list.splice(0, list.length - 300);
};

export class WorldEngine {
  readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.OrthographicCamera;
  private readonly controls: OrbitControls;
  private readonly water: THREE.Mesh;
  private readonly waterMap: THREE.CanvasTexture;
  private readonly coast = new CoastMask();
  private readonly waterLook: ReturnType<typeof coastalWater>;
  /** the blocks that take a whole cell */
  private readonly cells = new Map<string, Block>();
  /** D154: wall decor, up to one per wall of a cell (a cell holds either a whole-cell block or decor) */
  private readonly decor = new Map<string, Block[]>();
  private readonly byId = new Map<number, Block>();
  private readonly byGroup = new Map<string, Set<Block>>();
  private readonly byChunk = new Map<string, Set<Block>>();
  private destroyMesh: THREE.Mesh | null = null;
  private readonly meshes = new Map<string, { mesh: THREE.InstancedMesh; ids: number[]; tall: boolean; merged: boolean; forms?: Record<"near" | "far", THREE.BufferGeometry> }>();
  /** 2026-12-23: what the kinds that are few in a region leave for its one joined mesh (mergedParts.ts), by group (`type|region`, `type|region|form`) */
  private readonly pieces = new Map<string, Map<string, Piece>>();
  private readonly mergedMeshes = new Map<string, THREE.Mesh>();
  private readonly mergedDirty = new Set<string>();
  /** the heavy pieces are drawn in their light forms now */
  private lightForms = false;
  /** Corner pieces and buried terrain, one mesh per region, type and form (`group|form`). */
  private readonly parts = new Map<string, THREE.InstancedMesh>();
  /** D161: tufts of grass on the open tops of grass, one mesh per mesh region of a kind of grass */
  /** 2026-12-23: chunks just loaded build themselves block by block (growth.ts) */
  private readonly growth = new Growth();
  private wasGrowing = false;
  private wasRising = false;
  /** since when painted shallows wait to be shown (0: none), and the window they were last shown for */
  private coastHeld = 0;
  private coastWindow = "";
  /** since when the sun's shadows wait for the growing blocks */
  private shadowsHeld = 0;
  private readonly tufts = new Map<string, THREE.InstancedMesh>();
  private tuftsShown = true;
  /** D196: the name boards that are loaded, the texts known for them and their drawn writing (redrawn on the next frame when either changes) */
  private readonly boards = new Set<Block>();
  private signTexts: ReadonlyMap<number, string> = new Map();
  private readonly signLabels = new SignLabels();
  private labelsDirty = false;
  /** D196: called when a name board appears, goes or takes another id (the page then asks for the texts it does not know) */
  onBoardsChange?: () => void;
  private readonly birds = new Birds();
  private readonly airship = new Airship();
  /** 2026-12-20: a sailing ship on the sea and a flying saucer, rarer than the airship (rareSights.ts) */
  private readonly ship = new SailingShip();
  private readonly ufo = new Ufo();
  private readonly kraken = new Kraken(WATER_Y);
  private readonly walkers = new Walkers();
  /** TG_014: the letters lying around the homes in view */
  private readonly drops = new LetterDrops();
  private ownDrops: ReadonlySet<number> = new Set();
  private dropFrame = 0;
  private online = 0;
  /** D173: the look of each walker, one code per page online (0..99: the last digit picks the kind, the tens the colours) */
  private costumes?: readonly number[];
  /** D173: the cat on the roofs and the fireworks and applause of the shared celebration clocks (worldLife.ts) */
  private readonly life = new WorldLife();

  setOnline(crowd: WorldCrowd): void {
    this.life.notify(crowd.events, crowd.firework);
    if (crowd.you !== undefined && crowd.you !== this.selfCode) {
      this.selfCode = crowd.you;
      this.walkers.setSelf(this.selfCode, this.ownHome);
      this.requestRender();
    }
    for (const event of crowd.builds ?? []) this.playBuildCelebration(event);
    if (this.online === crowd.online && sameCodes(this.costumes, crowd.costumes)) return;
    this.online = crowd.online;
    this.costumes = crowd.costumes;
    this.requestRender();
  }
  /** TG_014: the letters around the homes in view, and which of them are the viewer's own (those answer a click) */
  setLetterDrops(homes: readonly DropHome[], own: ReadonlySet<number>): void {
    this.ownDrops = own;
    this.drops.set(homes, own, this.blockAt);
    this.requestRender();
  }
  /** a letter was picked up: it rises and fades (frames run until it is gone, whatever the look) */
  collectLetter(id: number): void {
    this.drops.collect(id);
    if (this.dropFrame) return;
    let last = performance.now();
    const step = (now: number) => {
      this.dropFrame = 0;
      if (this.disposed) return;
      this.drops.update(Math.min(0.05, (now - last) / 1000));
      last = now;
      this.requestRender();
      if (this.drops.flying) this.dropFrame = requestAnimationFrame(step);
    };
    this.dropFrame = requestAnimationFrame(step);
  }
  /** guests: this page's own walker (its look code from the heartbeat) and its home, if it lives at one */
  private selfCode?: number;
  private ownHome?: string;
  /** called when this page's own walker goes into a finished home that it happened to pass */
  set onHomeVisit(fn: ((key: string) => void) | undefined) {
    this.walkers.onVisit = fn;
  }
  setOwnHome(key: string | null | undefined): void {
    this.ownHome = key ?? undefined;
    this.walkers.setSelf(this.selfCode, this.ownHome);
    this.requestRender();
  }
  /** TG_013 stage 9: people at their homes and the signs of a lesson just finished; both come with the plots in view and change only with them */
  private readonly homeLife = new HomeLife();
  private residents: readonly HomeResident[] = [];
  private lit: readonly LitHome[] = [];
  private homesSig = "";
  setHomeLife(homes: ReadonlyArray<{ key: string; plot: readonly [number, number, number, number]; status?: "building" | "completed"; residents?: number; practisedAgo?: number; plaque?: { x: number; y: number; z: number }; mailbox?: FinishedHome["finish"] }>): void {
    const residents = homes.filter((h) => (h.residents ?? 0) > 0).map((h) => ({ key: h.key, plot: h.plot, pages: h.residents! }));
    const lit = homes.filter((h) => h.practisedAgo !== undefined).map((h) => ({ key: h.key, plot: h.plot, ago: h.practisedAgo!, plaque: h.plaque ? { x: h.plaque.x, y: h.plaque.y, z: h.plaque.z } : undefined }));
    const finishes = homes.filter((h) => h.mailbox).map((h) => ({ plot: h.plot, finish: h.mailbox! }));
    const houses = homes.filter((h) => h.status === "completed").map((h) => ({ key: h.key, plot: h.plot }));
    const sig = JSON.stringify([residents, lit, finishes, houses]);
    if (sig === this.homesSig) return;
    this.walkers.setHouses(houses);
    this.homesSig = sig;
    this.residents = residents;
    this.lit = lit;
    this.finishes = finishes;
    this.homeLife.setFinishes(finishes, this.blockAt);
    this.applyHomeLife();
    this.requestRender();
  }
  /** the finished homes whose mailboxes wear a finish; a mailbox inside one of them that arrives with a chunk, is built or is removed rescans them once */
  private finishes: FinishedHome[] = [];
  private finishRescan = false;
  private mailboxEdited(b: Block): void {
    if (b.type !== "mailbox" || this.finishRescan) return;
    if (!this.finishes.some(({ plot: p }) => b.x >= p[0] && b.x <= p[2] && b.z >= p[1] && b.z <= p[3])) return;
    this.finishRescan = true;
    queueMicrotask(() => {
      this.finishRescan = false;
      if (this.disposed) return;
      this.homeLife.setFinishes(this.finishes, this.blockAt);
      this.requestRender();
    });
  }
  private applyHomeLife(): void {
    this.homeLife.set(this.lit, this.blockAt, !this.reducedMotion, this.quality === "beautiful");
  }
  /** TG_013 stage 10: a looked-at piece's small reaction to a click; frames are drawn only while one plays */
  private readonly interactions = new Interactions();
  private readonly seenBuildCelebrations = new Set<string>();

  private restoreBuildCelebrations(): void {
    try {
      const ids: unknown = JSON.parse(sessionStorage.getItem("tg_world_seen_build_celebrations") ?? "[]");
      if (Array.isArray(ids)) {
        for (const id of ids.slice(-96)) if (typeof id === "string") this.seenBuildCelebrations.add(id);
      }
    } catch {
      // The in-memory set still works when tab storage is unavailable.
    }
  }
  /** cells whose standing piece is out of the scene while an animated copy of it plays (a treasure chest opening) */
  private readonly suppressed = new Set<string>();
  private fxFrame = 0;
  private fxLast = 0;
  interact(b: { x: number; y: number; z: number; rot: number; type: string }): boolean {
    this.interactions.hooks.suppress ??= (spot, on) => {
      const key = cellKey(spot.x, spot.y, spot.z);
      if (on) this.suppressed.add(key);
      else this.suppressed.delete(key);
      const block = this.cells.get(key);
      if (!block) return;
      this.looks.delete(block);
      this.dirty.add(this.groupOf(block));
      this.requestRender();
    };
    if (!this.interactions.play(b, this.reducedMotion)) return false;
    this.startEffects();
    return true;
  }

  playBuildCelebration(event: import('@typeguru/contracts').WorldBuildCelebration): void {
    if (this.seenBuildCelebrations.size === 0) this.restoreBuildCelebrations();
    if (this.disposed || this.seenBuildCelebrations.has(event.id)) return;
    const view = new THREE.Vector3(event.x, event.y, event.z).project(this.camera);
    if (Math.abs(view.x) > 1.1 || Math.abs(view.y) > 1.1 || Math.abs(view.z) > 1) return;
    if (!this.interactions.playBuild(event.x, event.y, event.z, this.reducedMotion)) return;
    explorer.see("celebration");
    this.seenBuildCelebrations.add(event.id);
    if (this.seenBuildCelebrations.size > 96) {
      const oldest = this.seenBuildCelebrations.values().next().value;
      if (oldest) this.seenBuildCelebrations.delete(oldest);
    }
    try {
      sessionStorage.setItem("tg_world_seen_build_celebrations", JSON.stringify([...this.seenBuildCelebrations]));
    } catch {
      // A blocked storage write must not interrupt the effect.
    }
    this.startEffects();
  }

  playDailyCelebration(block?: { x: number; y: number; z: number }): void {
    if (this.disposed || this.reducedMotion) return;
    const p = block ?? this.controls.target;
    if (this.interactions.playBuild(p.x, p.y + 1, p.z, false, true)) this.startEffects();
  }

  private startEffects(): void {
    if (!this.fxFrame) {
      this.fxLast = performance.now();
      const step = (now: number) => {
        this.fxFrame = 0;
        const dt = Math.min(0.1, (now - this.fxLast) / 1000);
        this.fxLast = now;
        const more = this.interactions.update(dt);
        this.requestRender();
        if (more && !this.disposed) this.fxFrame = requestAnimationFrame(step);
      };
      this.fxFrame = requestAnimationFrame(step);
    }
  }
  private readonly seaLife = new SeaLife(WATER_Y);
  private readonly groundLife = new GroundLife();
  /** 2026-12-14: butterflies about the flowers in view (butterflies.ts) */
  private readonly butterflies = new Butterflies();
  /** 2026-12-14: now and then a pigeon sits on a letter (pigeon.ts) */
  private readonly pigeon = new Pigeon();
  /** 2026-12-14: the light of this opening (sky.ts): the player's hour, a little chance */
  private readonly light: Daylight = daylight(new Date().getHours() + new Date().getMinutes() / 60, Math.random());
  /** 2026-12-14: the machines at work by the newest monument blocks (construction.ts) */
  private readonly machines = new Construction((block) => this.standBeside(block));
  private machineTimer: ReturnType<typeof setTimeout> | null = null;
  private machineAt = 0;
  /** the newest monument block the machines were sent to (block ids grow with time) */
  private machineNewest = 0;
  private ambientFrame = 0;
  private ambientLast = 0;
  private ambientTime = 0;
  /** the frame being drawn is one of the birds and the sea held back by their cost (see ambientStep) */
  private paced = false;
  private lastInput = performance.now();
  private readonly reducedMotion = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  private readonly dirty = new Set<string>();
  /** the kept looks of blocks (see lookOf), keyed by the block object so a confirmed build's new id keeps its look */
  private readonly looks = new Map<Block, Look>();
  /** the solid cubes of a region drawn by its one cube mesh, by group (`type|region`, `type|region|buried`) */
  private readonly cubeLists = new Map<string, Map<string, Block[]>>();
  /** one mesh per region for all its solid cubes (see cubeMaterial) */
  private readonly cubeMeshes = new Map<string, { mesh: THREE.InstancedMesh; tall: boolean }>();
  private readonly cubesDirty = new Set<string>();
  /** the top and side layers of a cube type (`type|buried`) */
  private readonly surfaces = new Map<string, readonly [number, number]>();
  /** the far view (overview.ts): one mesh of coloured columns per region, by `rx:rz` */
  private readonly overview = new Map<string, THREE.Mesh>();
  /** regions whose blocks changed since their overview mesh was built */
  private readonly overviewDirty = new Set<string>();
  /** zoomed far out: the overview is wanted */
  private overviewOn = false;
  /** which view is on screen now (both while one replaces the other) */
  private shown = { real: true, overview: false };
  /** which views the zoom wants (see draw), and whether each has been complete since it became wanted */
  private views = viewSwitch();
  /** a loaded area is being rebuilt in slices (see draw) */
  private slicing = false;
  private readonly ghost = new THREE.Group();
  private readonly ghostLine: THREE.LineSegments;
  private ghostMesh: THREE.Mesh | null = null;
  private readonly ghostMaterials = new Map<string, THREE.Material[]>();
  private readonly raycaster = new THREE.Raycaster();
  private readonly sun: THREE.DirectionalLight;
  private readonly sky: THREE.HemisphereLight;
  /** "beautiful": sun shadows and surface relief; "simple": the plain look for slow devices */
  private quality: "beautiful" | "simple" = "simple";
  /** the look now (D157: in a lag report) */
  get look(): "beautiful" | "simple" {
    return this.quality;
  }
  /** times between frames while the view moves, to notice a device that cannot keep up */
  private frameGaps: number[] = [];
  /** D145: slow measuring windows in a row (one is not enough: loading chunks or a first shader can stall a few frames) */
  private slowWindows = 0;
  /** the previous frame rebuilt meshes: its time is not the device's usual speed */
  private lastHeavy = false;
  private lastFrame = 0;
  onSlow: (() => void) | null = null;
  /** the shadow map is drawn only when something it shows changed (the map, the sun's area, the look), not on every frame */
  private shadowDirty = true;
  private shadowArea = "";
  /** the graphics card the browser reports (the measurements panel; a software renderer means hardware acceleration is off) */
  readonly gpu: string;
  /** the last mesh rebuild, for the measurements panel */
  lastRebuildMs = 0;
  /** frames drawn, for the measurements panel */
  frames = 0;
  /** D157: the latest measurements for a lag report (frame gaps while the view moves, the time to issue a frame, map rebuilds) */
  readonly perf = { gaps: [] as number[], renders: [] as number[], rebuilds: 0, rebuildMax: 0, slowSteps: 0 };
  private readonly observer: ResizeObserver;
  private frame = 0;
  private hoverFrame = 0;
  private lastPointer: { x: number; y: number } | null = null;
  private down: { x: number; y: number; t: number; id: number; touch: boolean } | null = null;
  /** D151: the view is being dragged (turned, moved or zoomed): the preview would jump across the map, so it is hidden until the drag ends */
  private dragging = false;
  private dragMoved = false;
  private readonly iconCache = new Map<string, string>();
  private disposed = false;

  constructor(
    private readonly host: HTMLElement,
    private readonly events: Events,
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "low-power" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    this.gpu = gpuName(this.renderer.getContext());
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    setLayerLimit(gl.getParameter(gl.MAX_ARRAY_TEXTURE_LAYERS) as number);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    // asking the driver whether a shader compiled stalls the frame until it has (a freeze when a new surface first comes into view):
    // only while developing
    this.renderer.debug.checkShaderErrors = import.meta.env.DEV;
    this.renderer.domElement.className = "world-canvas";
    host.appendChild(this.renderer.domElement);

    this.scene.background = new THREE.Color(this.light.background);
    // a haze towards the horizon: the far sea melts into the sky (costs nothing per pixel worth noting)
    this.scene.fog = new THREE.Fog(this.light.background, 470, 900);
    this.sky = new THREE.HemisphereLight(0xffffff, 0x7f9a86, 2.1);
    this.scene.add(this.sky);
    this.sun = new THREE.DirectionalLight(0xfff3dc, 2.2);
    this.sun.position.set(0.55, 1, 0.35).multiplyScalar(SUN_DISTANCE);
    this.scene.add(this.sun, this.sun.target);
    // PCFSoftShadowMap was removed from three.js (it fell back to PCF with a warning)
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    const shadow = this.sun.shadow;
    shadow.mapSize.set(2048, 2048);
    shadow.bias = -0.0004;
    shadow.normalBias = 0.03;
    shadow.camera.near = 1;
    shadow.camera.far = SUN_DISTANCE * 2.5;

    this.waterMap = waterTexture();
    this.waterLook = coastalWater(this.waterMap, this.coast);
    this.water = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.waterLook.material);
    this.water.rotation.x = -Math.PI / 2;
    this.water.scale.set(WATER_SIZE, WATER_SIZE, 1);
    this.waterMap.repeat.set(WATER_SIZE / 10, WATER_SIZE / 10);
    this.water.position.y = WATER_Y;
    this.water.renderOrder = -1;
    this.scene.add(this.water);
    this.birds.group.visible = false;
    this.scene.add(this.birds.group);
    this.airship.group.visible = false;
    this.scene.add(this.airship.group);
    for (const g of [this.ship.group, this.ufo.group]) {
      g.visible = false;
      this.scene.add(g);
    }
    this.walkers.group.visible = false;
    this.scene.add(this.walkers.group);
    this.scene.add(this.drops.group);
    this.scene.add(this.homeLife.group);
    this.scene.add(this.interactions.group);
    this.seaLife.group.visible = false;
    this.scene.add(this.seaLife.group, this.kraken.group);
    this.scene.add(this.signLabels.group);
    this.scene.add(this.groundLife.group);
    this.butterflies.group.visible = false;
    this.scene.add(this.butterflies.group);
    this.pigeon.group.visible = false;
    this.scene.add(this.pigeon.group);
    this.life.group.visible = false;
    this.scene.add(this.life.group);
    this.scene.add(this.machines.group);

    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 2000);
    this.walkers.setView(this.camera);
    this.camera.position.set(60, 80, 60);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 1, 0);
    this.controls.enableDamping = false;
    this.controls.screenSpacePanning = false;
    // below about 0.18 the far view draws regions as coloured columns (overview.ts), so zooming out further stays cheap
    this.controls.minZoom = 0.08;
    this.controls.maxZoom = 5;
    this.controls.minPolarAngle = 0.25;
    this.controls.maxPolarAngle = 1.22;
    this.controls.zoomToCursor = true;
    // D158: moving the view along the ground: OrbitControls moves the target by the dragged screen distance, but a step on the tilted ground
    // looks shorter on screen (by the cosine of the tilt), so a drag up or down lagged behind the pointer (a third of its speed at the
    // flattest tilt). Stretched back, the ground under the pointer stays under it.
    const controls = this.controls as unknown as { _panUp(distance: number, matrix: THREE.Matrix4): void };
    const panUp = controls._panUp.bind(this.controls);
    controls._panUp = (distance, matrix) => panUp(distance / Math.max(0.25, Math.cos(this.controls.getPolarAngle())), matrix);
    this.setDragMode("pan");
    this.controls.addEventListener("change", this.onControls);
    this.controls.addEventListener("start", this.onDragStart);
    this.controls.addEventListener("end", this.onDragEnd);
    this.controls.update();

    this.ghostLine = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1.04, 1.04, 1.04)), new THREE.LineBasicMaterial({ color: TONES.ok }));
    this.ghostLine.position.y = 0.5;
    this.ghost.add(this.ghostLine);
    this.ghost.visible = false;
    this.scene.add(this.ghost);

    const el = this.renderer.domElement;
    el.addEventListener("pointermove", this.onPointerMove);
    el.addEventListener("pointerdown", this.onPointerDown);
    el.addEventListener("pointerup", this.onPointerUp);
    el.addEventListener("pointerleave", this.onPointerLeave);
    el.addEventListener("contextmenu", this.onContextMenu);
    for (const kind of ["pointermove", "pointerdown", "keydown", "wheel"] as const) window.addEventListener(kind, this.wake, { passive: true });
    document.addEventListener("visibilitychange", this.wake);
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(host);
    this.resize();
  }

  // ---------- the map ----------

  has = (x: number, y: number, z: number): boolean => this.cells.has(cellKey(x, y, z)) || this.decor.has(cellKey(x, y, z));
  /** the block in a cell: the whole-cell one, else a piece of its decor */
  blockAt = (x: number, y: number, z: number): Block | undefined => this.cells.get(cellKey(x, y, z)) ?? this.decor.get(cellKey(x, y, z))?.[0];
  blockInSlot = (x: number, y: number, z: number, decorRot?: number): Block | undefined => {
    if (decorRot === undefined) return this.blockAt(x, y, z);
    const key = cellKey(x, y, z);
    return this.cells.get(key) ?? this.decor.get(key)?.find(b => b.rot === decorRot);
  };
  /** D154: the turns of the decor in a cell */
  decorRots = (x: number, y: number, z: number): number[] => this.decor.get(cellKey(x, y, z))?.map((b) => b.rot) ?? [];
  private occupants(key: string): Block[] {
    const whole = this.cells.get(key);
    return whole ? [whole] : (this.decor.get(key) ?? []);
  }
  blockById = (id: number): Block | undefined => this.byId.get(id);
  get blockCount(): number {
    return this.byId.size;
  }
  /** groups (and far-view regions) waiting for their meshes: the loading line's measure */
  get pendingRebuild(): number {
    return (this.camera.zoom > OVERVIEW_ZOOM ? this.dirty.size : 0) + (this.overviewOn ? this.overviewDirty.size : 0);
  }
  /** the map is still being rebuilt (a loaded area is drawn in slices): other main-thread work such as the palette's pictures waits */
  get rebuilding(): boolean {
    // nor is anything drawn before the first shaders are there: a picture of the palette would stop the page for its own
    if (this.shaders !== "ready") return true;
    // a queue that waits for its view (the real blocks while far out) does not count
    return (this.camera.zoom > OVERVIEW_ZOOM && this.dirty.size > 0) || (this.overviewOn && this.overviewDirty.size > 0);
  }
  /** meshes in the scene (one per block type and region) */
  get meshCount(): number {
    return this.shown.overview && !this.shown.real ? this.overview.size : this.meshes.size + this.parts.size + this.cubeMeshes.size + this.mergedMeshes.size;
  }
  /** instances drawn after hiding the blocks enclosed on all sides (the joined pieces of a region count as one) */
  get drawnCount(): number {
    let n = this.mergedMeshes.size;
    for (const { mesh } of this.meshes.values()) n += mesh.count;
    for (const mesh of this.parts.values()) n += mesh.count;
    for (const { mesh } of this.cubeMeshes.values()) n += mesh.count;
    return n;
  }

  /** a block type and a region of REGIONГ—REGION cells: the unit of a mesh, so the camera skips regions out of view */
  private groupOf(b: { x: number; z: number; type: string }): string {
    // A portal may straddle a region boundary. Regroup only this rare type on edits.
    if (b.type === "magic_portal") return "magic_portal|0:0";
    return `${b.type}|${Math.floor(b.x / REGION)}:${Math.floor(b.z / REGION)}`;
  }
  /** neighbours may become hidden or visible: their meshes are rebuilt too */
  private touch(b: Block): void {
    this.groundLife.invalidate(b.x, b.z);
    // the same neighbours lose their kept look (see Look): these are all the cells a look reads
    this.dirty.add(this.groupOf(b));
    this.overviewDirty.add(`${Math.floor(b.x / REGION)}:${Math.floor(b.z / REGION)}`);
    this.looks.delete(b);
    for (const [dx, dy, dz] of SIDES)
      for (const n of this.occupants(cellKey(b.x + dx, b.y + dy, b.z + dz))) {
        this.dirty.add(this.groupOf(n));
        this.looks.delete(n);
      }
    for (const [dx, dz] of RING)
      for (const n of this.occupants(cellKey(b.x + dx, b.y - 1, b.z + dz))) {
        this.dirty.add(this.groupOf(n));
        this.looks.delete(n);
      }
    // 2026-12-21: a flat piece reads its neighbours' neighbours too (a pavement reads the road beside it, which reads the tiles it meets at a
    // corner; a tile of a path at 45 degrees reads the bends beside it, flatForms.ts): the flat pieces up to
    // FLAT_REACH cells away lose their look as well; anything else closes a cut corner of the floors around it, diagonal ones too
    // (those wait for the next rebuild: a loaded street would otherwise look round each of its tiles, over the same cells again and again)
    if (blockType(b.type)?.shape === "floor") this.flatEdits.push([b.x, b.y, b.z]);
    // beside a road the change can join or part two tiles that meet at a corner, and the pavement on their other side reads that
    else if (this.dropFloors(b.x - 1, b.x + 1, b.y, b.z - 1, b.z + 1)) this.dropFloors(b.x - 2, b.x + 2, b.y, b.z - 2, b.z + 2);
  }

  /** flat pieces that came or went since the last rebuild (see touch) */
  private flatEdits: Array<readonly [number, number, number]> = [];
  /** true when one of them is a road */
  private dropFloors(x0: number, x1: number, y: number, z0: number, z1: number): boolean {
    let road = false;
    for (let x = x0; x <= x1; x++)
      for (let z = z0; z <= z1; z++)
        for (const n of this.occupants(cellKey(x, y, z)))
          if (blockType(n.type)?.shape === "floor") {
            this.dirty.add(this.groupOf(n));
            this.looks.delete(n);
            road ||= isRoadway(n.type);
          }
    return road;
  }
  /** a few edits look round each piece; a loaded area goes by squares of 8 cells, each with its surroundings once */
  private dropFlatEdits(): void {
    if (!this.flatEdits.length) return;
    const squares = new Map<string, readonly [number, number, number]>();
    const size = this.flatEdits.length > 16 ? 8 : 1;
    for (const [x, y, z] of this.flatEdits) {
      const square = [Math.floor(x / size) * size, y, Math.floor(z / size) * size] as const;
      squares.set(square.join(), square);
    }
    this.flatEdits = [];
    for (const [x, y, z] of squares.values()) this.dropFloors(x - FLAT_REACH, x + size - 1 + FLAT_REACH, y, z - FLAT_REACH, z + size - 1 + FLAT_REACH);
  }

  /**
   * What its neighbours make of a block, kept until one of them changes (touch drops it), so rebuilding a region mesh after an edit
   * recomputes only the blocks next to the edit. A look may read only the block's 6 side cells, the cell above and the ring of 8 cells
   * around that one (the cells touch() drops it for); anything else per block that is fixed by its place (plant pose, land shade of the
   * column) may be read here too.
   */
  private lookOf(b: Block, t: BlockType): Look {
    let look = this.looks.get(b);
    if (look) return look;
    if (this.hidden(b)) {
      look = HIDDEN;
    } else {
      const upKey = cellKey(b.x, b.y + 1, b.z);
      // a cutaway: the top layer shown looks as if nothing stood on it
      const capped = this.overCut(b.y + 1);
      const above = capped ? undefined : this.cells.get(upKey);
      const covered = !capped && (!!above || this.decor.has(upKey));
      // D162: roof pieces and stairs at a corner, and turf under a solid cap, are drawn by their own meshes (`form`)
      let form = "";
      if (t.faces[1]?.p === "grassSide") {
        if (above && solid(above.type)) form = "buried";
      } else if (turnsCorners(t.id)) {
        const c = cornerOf(b, this.blockAt);
        if (c) form = `${c.kind}:${c.side}`;
      } else if (t.shape === "floor") {
        // a road that bends and a paving tile that joins across its neighbours are drawn by their own meshes (flatForms.ts)
        form = flatFormOf(b, this.blockAt);
      } else {
        // a chimney on a slope, a balcony on a window
        form = fitOf(b, this.blockAt);
      }
      // soft contact darkening: a block with others close above it gets less sky; solid ones also darken the corners under solid cubes
      let near = covered ? 2 : 0;
      let sky = 0;
      let warm = above ? warmCorners(above.type, 8) : 0;
      for (let j = 0; j < (capped ? 0 : RING.length); j++) {
        const [dx, dz] = RING[j]!;
        const key = cellKey(b.x + dx, b.y + 1, b.z + dz);
        const neighbour = this.cells.get(key);
        if (neighbour || this.decor.has(key)) near++;
        if (neighbour && solid(neighbour.type)) sky |= 1 << j;
        if (neighbour) warm |= warmCorners(neighbour.type, j);
      }
      sky |= warm << 8;
      // D161: land in soft patches of lighter and darker colour
      const land = t.cat === "terrain" && t.faces[0]?.p !== "rockfield";
      const tint = (1 - Math.min(0.32, near * 0.045)) * (land ? landShade(b.x, b.z) : 1);
      // rock fields: which sides meet the same rock (one byte, in SIDES order; see fieldFaces)
      let field = 0;
      if (t.faces[0]?.p === "rockfield")
        for (let j = 0; j < SIDES.length; j++) {
          const [dx, dy, dz] = SIDES[j]!;
          if (this.cells.get(cellKey(b.x + dx, b.y + dy, b.z + dz))?.type === b.type) field |= 1 << j;
        }
      look = { hidden: false, form, drop: this.drop(b), tint, sky, field, open: !covered };
    }
    this.looks.set(b, look);
    return look;
  }


  /** puts a block in; a newer block (higher id) replaces whatever stood in its place (D154: decor on another wall of the cell stays) */
  add(b: Block): void {
    if (this.byId.has(b.id)) return;
    const key = cellKey(b.x, b.y, b.z);
    const clash = this.occupants(key).filter((o) => slotsClash(o, b));
    if (clash.some((o) => o.id > b.id)) return;
    for (const o of clash) this.remove(o.id);
    if (slotOf(b.type, b.rot) === 0) this.cells.set(key, b);
    else this.decor.set(key, [...(this.decor.get(key) ?? []), b]);
    this.byId.set(b.id, b);
    const g = this.groupOf(b);
    let set = this.byGroup.get(g);
    if (!set) this.byGroup.set(g, (set = new Set()));
    set.add(b);
    const ck = chunkKey(chunkOf(b.x), chunkOf(b.z));
    let inChunk = this.byChunk.get(ck);
    if (!inChunk) this.byChunk.set(ck, (inChunk = new Set()));
    inChunk.add(b);
    if (isCoastLand(b.y, b.type)) this.coast.setLand(b.x, b.z, true);
    this.walkers.edit(b, true, this.blockAt);
    if (b.y === 0) this.tower?.groundEdited(b.x, b.z, this.towerGround);
    this.mailboxEdited(b);
    if (isNameBoard(b.type)) this.boardsEdited(b, true);
    this.life.edit(b, true);
    this.onPlotChange?.(chunkOf(b.x), chunkOf(b.z));
    this.touch(b);
    this.requestRender();
  }

  remove(id: number): void {
    const b = this.byId.get(id);
    if (!b) return;
    this.byId.delete(id);
    const key = cellKey(b.x, b.y, b.z);
    if (this.cells.get(key) === b) this.cells.delete(key);
    const rest = this.decor.get(key)?.filter((o) => o !== b);
    if (rest?.length) this.decor.set(key, rest);
    else this.decor.delete(key);
    this.byGroup.get(this.groupOf(b))?.delete(b);
    this.byChunk.get(chunkKey(chunkOf(b.x), chunkOf(b.z)))?.delete(b);
    if (isCoastLand(b.y, b.type)) this.coast.setLand(b.x, b.z, false);
    this.walkers.edit(b, false, this.blockAt);
    if (b.y === 0) this.tower?.groundEdited(b.x, b.z, this.towerGround);
    this.interactions.removed(b.x, b.y, b.z);
    this.mailboxEdited(b);
    if (isNameBoard(b.type)) this.boardsEdited(b, false);
    this.life.edit(b, false);
    this.onPlotChange?.(chunkOf(b.x), chunkOf(b.z));
    this.touch(b);
    this.requestRender();
  }

  /** a shown block takes another id (an own build the server confirmed): same place, type and turn, so no mesh changes */
  rekey(from: number, to: number): boolean {
    const b = this.byId.get(from);
    if (!b || this.byId.has(to)) return false;
    this.byId.delete(from);
    b.id = to;
    this.onPlotChange?.(chunkOf(b.x), chunkOf(b.z));
    this.byId.set(to, b);
    const entry = this.meshes.get(this.groupOf(b));
    const i = entry ? entry.ids.indexOf(from) : -1;
    if (i >= 0) entry!.ids[i] = to;
    if (this.boards.has(b)) this.boardsEdited(b, true);
    return true;
  }

  private boardsEdited(b: Block, present: boolean): void {
    if (present) this.boards.add(b);
    else this.boards.delete(b);
    this.labelsDirty = true;
    this.onBoardsChange?.();
  }
  /** D196: the ids of the loaded name boards the server knows (an own build not yet confirmed has a temporary id below 0) */
  nameBoardIds(): number[] {
    return [...this.boards].map((b) => b.id).filter((id) => id > 0);
  }
  /** D196: the texts of name boards (block id -> text); boards without one are blank */
  setSignTexts(texts: ReadonlyMap<number, string>): void {
    this.signTexts = texts;
    this.labelsDirty = true;
    this.requestRender();
  }

  /** every block of a chunk (to replace it with a newer snapshot or to forget it) */
  blocksInChunk(cx: number, cz: number): Block[] {
    return [...(this.byChunk.get(chunkKey(cx, cz)) ?? [])];
  }

  // Installed only while the owner is inspecting the completed plot.
  onPlotChange?: (cx: number, cz: number) => void;
  private readonly knownChunks = new Set<string>();
  /** counts the changes of the known chunks */
  private knownVersion = 0;
  private edgesSeen = "";
  setChunkKnown(cx: number, cz: number, known: boolean, kept = false): void {
    this.onPlotChange?.(cx, cz);
    const key = chunkKey(cx, cz);
    this.knownVersion++;
    if (!known) {
      this.knownChunks.delete(key);
      this.growth.forget(cx, cz);
    } else if (!this.knownChunks.has(key)) {
      this.knownChunks.add(key);
      if (!kept && this.quality === "beautiful" && !this.reducedMotion && this.byChunk.get(key)?.size) this.growth.arrive(cx, cz, growClock());
      else this.growth.settle(cx, cz);
    }
    this.coast.setKnown(cx, cz, known);
    this.requestRender();
  }

  private materialsOf(t: BlockType, buried = false, corners = false): THREE.Material[] {
    if (buried) {
      const earth = faceMaterial({ p: "dirt", c: t.faces[1]!.c }, corners);
      return [earth, earth, earth];
    }
    // plants sway, boats rock and a few moving parts (a torch's flame, sails, wheels, glows) move in their own material variant (sky.ts)
    return t.faces.map((f, i) => faceMaterial(f, corners, motionOf(t.shape, i, f.p)));
  }

  /** a block closed on all six sides by solid cubes is never seen (the bottom of the ground level faces the sea floor) */
  private hidden(b: Block): boolean {
    if (this.suppressed.size && this.suppressed.has(cellKey(b.x, b.y, b.z))) return true;
    for (const [dx, dy, dz] of SIDES) {
      if (dy === -1 && b.y === 0) continue;
      // a cutaway: what stands above the cut covers nothing (the top of the layer is open to view)
      if (dy === 1 && this.overCut(b.y + 1)) return false;
      const n = this.cells.get(cellKey(b.x + dx, b.y + dy, b.z + dz));
      if (!n || !solid(n.type)) return false;
    }
    return true;
  }

  private rebuild(group: string): void {
    const type = group.slice(0, group.indexOf("|"));
    const t = blockType(type);
    const set = this.byGroup.get(group);
    let entry = this.meshes.get(group);
    const shown = t && set ? [...set].filter((b) => !this.lookOf(b, t).hidden) : [];
    if (t && hasTufts(t)) this.rebuildTufts(group, t, shown);
    // D162: roof pieces and stairs at a corner are drawn by their own corner meshes; a solid cap hides the turf (the block keeps its
    // type and geometry for editing). Which one a block is comes from its look.
    const forms = new Map<string, Block[]>();
    const plain: Block[] = [];
    for (const b of shown) {
      const form = this.lookOf(b, t!).form;
      if (!form) plain.push(b);
      else {
        const list = forms.get(form);
        if (list) list.push(b);
        else forms.set(form, [b]);
      }
    }
    const region = group.slice(group.indexOf("|") + 1);
    this.dropPieces(region, group);
    // the plain and buried solid cubes go to the region's one cube mesh when all their surfaces can be layers (see cubeMaterial)
    if (t && this.layered(t)) {
      let lists = this.cubeLists.get(region);
      if (!lists) this.cubeLists.set(region, (lists = new Map()));
      const buried = forms.get("buried");
      forms.delete("buried");
      if (plain.length) lists.set(group, plain.splice(0));
      else lists.delete(group);
      if (buried) lists.set(`${group}|buried`, buried);
      else lists.delete(`${group}|buried`);
      this.cubesDirty.add(region);
    }
    for (const [key, mesh] of this.parts) {
      if (!key.startsWith(`${group}|`) || forms.has(key.slice(group.length + 1))) continue;
      this.scene.remove(mesh);
      mesh.dispose();
      this.parts.delete(key);
    }
    for (const [form, blocks] of forms) {
      const key = `${group}|${form}`;
      let mesh = this.parts.get(key);
      const own = isFitted(form) ? fittedType(t!, form) : t!;
      const [kind, side] = form.split(":") as [Corner["kind"], string];
      const geometry = form === "buried" || own !== t ? shapeGeometry(own) : isFlatForm(form) ? flatFormGeometry(t!, form) : cornerGeometry(t!, kind, Number(side) as 1 | -1);
      const joined = form === "buried" ? null : this.mergePieces(region, key, own, t!, blocks, geometry, null);
      if (mesh && (!!joined !== !!mesh.userData.merged || (joined && !joined.rest) || mesh.instanceMatrix.count < blocks.length)) {
        this.scene.remove(mesh);
        mesh.dispose();
        this.parts.delete(key);
        mesh = undefined;
      }
      if (joined && !joined.rest) continue;
      if (!mesh && joined?.rest) this.parts.set(key, (mesh = this.restMesh(own, joined.rest, blocks.length)));
      if (!mesh) {
        // buried turf is one surface of earth all round: it keeps its own materials
        const [shape, materials] = form === "buried" ? [geometry, this.materialsOf(t!, true, true)] : layeredParts(own, geometry, this.materialsOf(own, false, own.shape === "floor"), own.shape === "floor");
        mesh = new THREE.InstancedMesh(shape, materials, Math.max(8, 2 ** Math.ceil(Math.log2(blocks.length * 1.25))));
        this.parts.set(key, mesh);
        this.scene.add(mesh);
      }
      this.fill(mesh, blocks, t!);
    }
    if (!t || plain.length === 0) {
      if (entry) {
        this.scene.remove(entry.mesh);
        entry.mesh.dispose();
        this.meshes.delete(group);
      }
      if (set && set.size === 0) this.byGroup.delete(group);
      return;
    }
    const portals = type === "magic_portal" ? portalRects(plain) : undefined;
    const instances = portals ? [...portals.keys()] : plain;
    const light = farGeometry(t);
    const joined = portals ? null : this.mergePieces(region, group, t, t, plain, shapeGeometry(t), light);
    if (joined && !joined.rest) {
      if (entry) {
        this.scene.remove(entry.mesh);
        entry.mesh.dispose();
        this.meshes.delete(group);
      }
      return;
    }
    if (!entry || entry.merged !== !!joined || entry.mesh.instanceMatrix.count < instances.length) {
      if (entry) {
        this.scene.remove(entry.mesh);
        entry.mesh.dispose();
      }
      if (joined?.rest) entry = { mesh: this.restMesh(t, joined.rest, instances.length), ids: [], tall: false, merged: true };
      else {
        const capacity = Math.max(8, 2 ** Math.ceil(Math.log2(instances.length * 1.25)));
        const corners = solid(t.id) || t.shape === "floor";
        // a solid cube left here has a surface with a shader of its own: its materials are used as they are
        const own = this.materialsOf(t, false, corners);
        const [shape, materials] = solid(t.id) ? [shapeGeometry(t), own] : layeredParts(t, shapeGeometry(t), own, corners);
        const mesh = new THREE.InstancedMesh(shape, materials, capacity);
        entry = { mesh, ids: [], tall: false, merged: false };
        // the light form has the same surfaces, so the mesh keeps its materials
        if (light) entry.forms = { near: shape, far: layeredParts(t, light, own, corners)[0] };
        this.scene.add(mesh);
      }
      this.meshes.set(group, entry);
    }
    // measured (fill) with the full form
    if (entry.forms) entry.mesh.geometry = entry.forms.near;
    entry.ids = instances.map((b) => b.id);
    entry.tall = this.fill(entry.mesh, instances, t, portals);
    if (entry.forms && this.lightForms) entry.mesh.geometry = entry.forms.far;
  }

  /** forgets what a group left for its region's joined mesh */
  private dropPieces(region: string, group: string): void {
    const pieces = this.pieces.get(region);
    if (!pieces) return;
    for (const key of [...pieces.keys()])
      if (key === group || key.startsWith(`${group}|`)) {
        pieces.delete(key);
        this.mergedDirty.add(region);
      }
  }

  /**
   * 2026-12-23: hands the blocks of a kind that is few in its region to the region's joined mesh (mergedParts.ts) and returns the template they
   * were written from, whose `rest` still needs a mesh of its own; null: the kind is drawn instanced as a whole. `drawn`: the type as drawn.
   */
  private mergePieces(region: string, key: string, drawn: BlockType, t: BlockType, blocks: readonly Block[], shape: THREE.BufferGeometry, light: THREE.BufferGeometry | null): ReturnType<typeof mergeTemplate> {
    // floors and solid cubes darken their corners by instance
    if (t.shape === "floor" || solid(t.id)) return null;
    // pieces on the ground level only (bridges on the sea) cast no shadow, the joined mesh does
    if (!blocks.some((b) => b.y >= 1)) return null;
    if ((shape.getAttribute("position").count + (light?.getAttribute("position").count ?? 0)) * blocks.length > MERGE_VERTICES) return null;
    const full = mergeTemplate(drawn, shape);
    if (!full) return null;
    const far = light && mergeTemplate(drawn, light);
    const count = (full.count + (far?.count ?? 0)) * blocks.length;
    let pieces = this.pieces.get(region);
    if (!pieces) this.pieces.set(region, (pieces = new Map()));
    let taken = 0;
    for (const p of pieces.values()) taken += pieceVertices(p);
    if (taken + count > MERGE_REGION_VERTICES) return null;
    const scale = new THREE.Vector3(1, 1, 1);
    const plants = variesBySite(t.shape);
    const poses = blocks.map((b): Pose => {
      const look = this.lookOf(b, t);
      const turn = (b.rot * Math.PI) / 2 + (plants ? plantPose(b.x, b.z, scale, t.shape) : 0);
      return { x: b.x, y: b.y + look.drop, z: b.z, turn, sx: scale.x, sy: scale.y, sz: scale.z, tint: look.tint };
    });
    const written = writeOut(full, poses);
    pieces.set(key, { always: far ? null : written, near: far ? written : null, far: far ? writeOut(far, poses) : null });
    this.mergedDirty.add(region);
    return full;
  }

  /** the mesh of the surfaces the joined mesh cannot draw */
  private restMesh(t: BlockType, rest: NonNullable<NonNullable<ReturnType<typeof mergeTemplate>>["rest"]>, count: number): THREE.InstancedMesh {
    const own = this.materialsOf(t);
    const mesh = new THREE.InstancedMesh(rest.geometry, rest.faces.map((i) => own[i]!), Math.max(8, 2 ** Math.ceil(Math.log2(count * 1.25))));
    mesh.userData.merged = true;
    this.scene.add(mesh);
    return mesh;
  }

  private rebuildMerged(region: string): void {
    const old = this.mergedMeshes.get(region);
    const pieces = this.pieces.get(region);
    let mesh: THREE.Mesh | undefined;
    if (pieces?.size) {
      mesh = mergedMesh(pieces.values());
      mesh.customDepthMaterial = growDepth("place");
      showMerged(mesh, this.lightForms);
      mesh.receiveShadow = this.quality === "beautiful";
      mesh.castShadow = this.quality === "beautiful";
      mesh.visible = this.shown.real;
      this.scene.add(mesh);
    } else this.pieces.delete(region);
    if (old) {
      this.scene.remove(old);
      old.geometry.dispose();
    }
    if (mesh) this.mergedMeshes.set(region, mesh);
    else this.mergedMeshes.delete(region);
  }

  /** the heavy pieces change to their light forms and back: only which vertices are drawn, nothing is built */
  private showLight(on: boolean): void {
    this.lightForms = on;
    for (const { mesh, forms } of this.meshes.values()) if (forms) mesh.geometry = on ? forms.far : forms.near;
    for (const mesh of this.mergedMeshes.values()) showMerged(mesh, on);
  }

  private readonly layeredTypes = new Map<string, boolean>();
  /** a solid cube whose surfaces (and buried turf's earth) can all be layers of the region cube mesh */
  private layered(t: BlockType): boolean {
    let v = this.layeredTypes.get(t.id);
    if (v === undefined) {
      const turf = t.faces[1]?.p === "grassSide";
      v = t.shape === "cube" && solid(t.id) && t.faces.length > 0 && t.faces.every(layeredSurface) && (!turf || layeredSurface({ p: "dirt", c: t.faces[1]!.c }));
      this.layeredTypes.set(t.id, v);
    }
    return v;
  }

  /** the top and side layers of a cube type, or of its buried turf (earth all round); +0.5 on a turf side (see cubeMaterial) */
  private surfacesOf(t: BlockType, buried: boolean): readonly [number, number] {
    const key = `${t.id}|${buried}`;
    let s = this.surfaces.get(key);
    if (!s) {
      if (buried) {
        const earth = surfaceLayer({ p: "dirt", c: t.faces[1]!.c });
        s = [earth, earth];
      } else {
        // the cube's slots: the top is the first surface, the sides (and the never seen bottom) the second (shapes.ts cubeSlots)
        const side = t.faces[1] ?? t.faces[0]!;
        s = [surfaceLayer(t.faces[0]!), surfaceLayer(side) + (side.p === "grassSide" ? 0.5 : 0)];
      }
      this.surfaces.set(key, s);
    }
    return s;
  }

  /** rebuilds the far view's dirty regions, nearest the view first, about REBUILD_BUDGET_MS per frame */
  private rebuildOverview(): void {
    const t0 = performance.now();
    const cx = this.controls.target.x / REGION - 0.5;
    const cz = this.controls.target.z / REGION - 0.5;
    const queue = [...this.overviewDirty].map((key) => {
      const [rx = 0, rz = 0] = key.split(":").map(Number);
      return { key, rx, rz, d: (rx - cx) ** 2 + (rz - cz) ** 2 };
    });
    queue.sort((a, b) => a.d - b.d);
    const per = REGION / WORLD.chunk;
    for (const { key, rx, rz } of queue) {
      const blocks: Block[] = [];
      for (let i = 0; i < per; i++)
        for (let j = 0; j < per; j++) for (const b of this.byChunk.get(chunkKey(rx * per + i, rz * per + j)) ?? []) blocks.push(b);
      const old = this.overview.get(key);
      if (old) {
        this.scene.remove(old);
        disposeOverview(old);
        this.overview.delete(key);
      }
      const mesh = overviewMesh(rx, rz, blocks);
      if (mesh) {
        mesh.visible = this.shown.overview;
        mesh.customDepthMaterial = growDepth("columns");
        mesh.receiveShadow = mesh.castShadow = this.quality === "beautiful";
        this.overview.set(key, mesh);
        this.scene.add(mesh);
      }
      this.overviewDirty.delete(key);
      if (performance.now() - t0 > REBUILD_BUDGET_MS) break;
    }
    if (this.overviewDirty.size > 0) this.requestRender();
    this.lastRebuildMs = performance.now() - t0;
  }

  /** shows the real blocks, the far view's columns, or both while one replaces the other */
  private showViews(real: boolean, columns: boolean): void {
    this.shown = { real, overview: columns };
    for (const { mesh } of this.meshes.values()) mesh.visible = real;
    for (const mesh of this.parts.values()) mesh.visible = real;
    for (const { mesh } of this.cubeMeshes.values()) mesh.visible = real;
    for (const mesh of this.mergedMeshes.values()) mesh.visible = real;
    for (const mesh of this.overview.values()) mesh.visible = columns;
  }

  /** the region's one mesh for its solid cubes of every type, from the lists its type groups left (see rebuild) */
  private rebuildCubes(region: string): void {
    const lists = this.cubeLists.get(region);
    let entry = this.cubeMeshes.get(region);
    const blocks: Block[] = [];
    const layers: number[] = [];
    let first: BlockType | undefined;
    for (const [key, list] of lists ?? []) {
      const t = blockType(key.slice(0, key.indexOf("|")));
      if (!t) continue;
      first ??= t;
      const [top, side] = this.surfacesOf(t, key.endsWith("|buried"));
      for (const b of list) {
        blocks.push(b);
        layers.push(top, side);
      }
    }
    if (!first || blocks.length === 0) {
      if (entry) {
        this.scene.remove(entry.mesh);
        entry.mesh.dispose();
        this.cubeMeshes.delete(region);
      }
      this.cubeLists.delete(region);
      return;
    }
    if (!entry || entry.mesh.instanceMatrix.count < blocks.length) {
      if (entry) {
        this.scene.remove(entry.mesh);
        entry.mesh.dispose();
      }
      const capacity = Math.max(8, 2 ** Math.ceil(Math.log2(blocks.length * 1.25)));
      const mesh = new THREE.InstancedMesh(plainCubeGeometry(), cubeMaterial(), capacity);
      // the mesh's own geometry (instanceBytes clones it once) carries the layers of each instance
      instanceBytes(mesh, "skyCorners");
      mesh.geometry.setAttribute("surface", new THREE.InstancedBufferAttribute(new Float32Array(capacity * 2), 2));
      entry = { mesh, tall: false };
      this.cubeMeshes.set(region, entry);
      this.scene.add(mesh);
    }
    entry.tall = this.fill(entry.mesh, blocks, first);
    const surface = entry.mesh.geometry.getAttribute("surface") as THREE.InstancedBufferAttribute;
    (surface.array as Float32Array).set(layers);
    surface.clearUpdateRanges();
    surface.addUpdateRange(0, layers.length);
    surface.needsUpdate = true;
  }

  /** D162: street furniture on a road, a pavement or a floor is drawn resting on its top, in the cell below its own */
  private drop(b: { x: number; y: number; z: number; type: string }): number {
    return restsOnFloor(b.type, this.cells.get(cellKey(b.x, b.y - 1, b.z))?.type) ? FLOOR_HEIGHT - 1 : 0;
  }

  /** places the instances of a mesh and shades them; true when one stands above the ground level (it casts a shadow) */
  private fill(mesh: THREE.InstancedMesh, blocks: Block[], t: BlockType, portals?: Map<Block, Portal>): boolean {
    // everything that depends on the neighbours comes from the kept looks (lookOf); only the place and turn are worked out here
    const field = t.faces[0]?.p === "rockfield" ? instanceBytes(mesh, "fieldMask") : null;
    const corners = solid(t.id) || t.shape === "floor" ? instanceBytes(mesh, "skyCorners") : null;
    if (!mesh.instanceColor) mesh.setColorAt(0, new THREE.Color(1, 1, 1));
    const colours = mesh.instanceColor!.array as Float32Array;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const scale = new THREE.Vector3(1, 1, 1);
    const p = new THREE.Vector3();
    const plants = variesBySite(t.shape);
    let [x0, y0, z0, x1, y1, z1, grow] = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity, 1];
    // the ground level casts no useful shadow (only onto the sea): its meshes skip the shadow pass, the most numerous blocks
    let tall = false;
    blocks.forEach((b, i) => {
      // a region cube mesh holds blocks of several types: each look is its own type's
      const look = this.lookOf(b, b.type === t.id ? t : blockType(b.type)!);
      q.setFromAxisAngle(up, (b.rot * Math.PI) / 2 + (plants ? plantPose(b.x, b.z, scale, t.shape) : 0));
      const y = b.y + look.drop;
      p.set(b.x, y, b.z);
      if (portals) {
        const rect = portals.get(b)!;
        p.set(rect.x, y, rect.z);
        scale.set(rect.width, rect.height, 1);
        if (rect.height > 1) tall = true;
      }
      m.compose(p, q, scale);
      mesh.setMatrixAt(i, m);
      if (p.x < x0) x0 = p.x;
      if (p.x > x1) x1 = p.x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (p.z < z0) z0 = p.z;
      if (p.z > z1) z1 = p.z;
      grow = Math.max(grow, scale.x, scale.y, scale.z);
      if (b.y >= 1) tall = true;
      colours[i * 3] = colours[i * 3 + 1] = colours[i * 3 + 2] = look.tint;
      field?.setX(i, look.field);
      if (corners) {
        const light = cornerLight[look.sky & 255]!;
        const warm = look.sky >> 8;
        // Sky visibility never falls below 0.54. Zero marks a corner lit from above.
        corners.setXYZW(i, warm & 1 ? 0 : light[0], warm & 2 ? 0 : light[1],
          warm & 4 ? 0 : light[2], warm & 8 ? 0 : light[3]);
      }
    });
    const n = blocks.length;
    // only the instances in use go to the graphics card, not the whole capacity
    const used: Array<[THREE.BufferAttribute | null, number]> = [[mesh.instanceMatrix, 16], [mesh.instanceColor!, 3], [field as THREE.BufferAttribute | null, 1], [corners as THREE.BufferAttribute | null, 4]];
    for (const [attribute, size] of used) {
      if (!attribute) continue;
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, n * size);
      attribute.needsUpdate = true;
    }
    mesh.customDepthMaterial ??= growDepth("instance");
    mesh.receiveShadow = this.quality === "beautiful";
    mesh.castShadow = tall && this.quality === "beautiful";
    mesh.count = n;
    // bounds of this region's instances (the renderer leaves out regions the camera does not see): the box of their places, widened by
    // the reach of the shape from its own origin (any turn, the largest plant scale), instead of measuring every instance again
    const g = mesh.geometry;
    if (!g.boundingSphere) g.computeBoundingSphere();
    const reach = (g.boundingSphere!.center.length() + g.boundingSphere!.radius) * grow;
    const sphere = (mesh.boundingSphere ??= new THREE.Sphere());
    sphere.center.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    sphere.radius = Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2 + reach;
    return tall;
  }

  /** D161: a tuft on about half the open tops of a kind of grass in a region (none under a block or a plant) */
  private rebuildTufts(group: string, t: BlockType, shown: Block[]): void {
    const spots: Array<{ b: Block; at: ReturnType<typeof tuftAt> }> = [];
    for (const b of shown) {
      if (!this.lookOf(b, t).open) continue;
      const at = tuftAt(b.x, b.z);
      if (at.show) spots.push({ b, at });
    }
    let mesh = this.tufts.get(group);
    if (mesh && (spots.length === 0 || mesh.instanceMatrix.count < spots.length)) {
      this.scene.remove(mesh);
      mesh.dispose();
      this.tufts.delete(group);
      mesh = undefined;
    }
    if (spots.length === 0) return;
    if (!mesh) {
      mesh = new THREE.InstancedMesh(tuftGeometry(), tuftMaterial(t), Math.max(8, 2 ** Math.ceil(Math.log2(spots.length * 1.25))));
      this.tufts.set(group, mesh);
      mesh.visible = this.tuftsShown;
      this.scene.add(mesh);
    }
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const p = new THREE.Vector3();
    const sc = new THREE.Vector3();
    spots.forEach(({ b, at }, i) => {
      m.compose(p.set(b.x + at.dx, b.y + 1, b.z + at.dz), q.setFromAxisAngle(up, at.turn), sc.setScalar(at.size));
      mesh!.setMatrixAt(i, m);
    });
    mesh.count = spots.length;
    mesh.receiveShadow = this.quality === "beautiful";
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }

  // ---------- the preview ----------

  // ---------- D168: the land kept for the shared monuments ----------

  private readonly reservedCells = new Set<string>();
  private reservedLine: THREE.LineSegments | null = null;

  /** outlines the monuments' land with a dashed line at the level of the land's top, so nobody plans a build there */
  setReserved(runs: ReadonlyArray<readonly [number, number, number]>): void {
    this.reservedCells.clear();
    for (const [z, x0, x1] of runs) for (let x = x0; x <= x1; x++) this.reservedCells.add(`${x},${z}`);
    if (this.reservedLine) {
      this.scene.remove(this.reservedLine);
      this.reservedLine.geometry.dispose();
      (this.reservedLine.material as THREE.Material).dispose();
      this.reservedLine = null;
    }
    const h = 1.06;
    const pts: number[] = [];
    for (const key of this.reservedCells) {
      const [x, z] = key.split(",").map(Number) as [number, number];
      if (!this.reservedCells.has(`${x},${z - 1}`)) pts.push(x - 0.5, h, z - 0.5, x + 0.5, h, z - 0.5);
      if (!this.reservedCells.has(`${x},${z + 1}`)) pts.push(x - 0.5, h, z + 0.5, x + 0.5, h, z + 0.5);
      if (!this.reservedCells.has(`${x - 1},${z}`)) pts.push(x - 0.5, h, z - 0.5, x - 0.5, h, z + 0.5);
      if (!this.reservedCells.has(`${x + 1},${z}`)) pts.push(x + 0.5, h, z - 0.5, x + 0.5, h, z + 0.5);
    }
    if (pts.length === 0) return;
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    this.reservedLine = new THREE.LineSegments(geometry, new THREE.LineDashedMaterial({ color: 0xb15cff, dashSize: 0.45, gapSize: 0.3 }));
    this.reservedLine.computeLineDistances();
    this.scene.add(this.reservedLine);
    this.requestRender();
  }

  private markBox: THREE.LineSegments | null = null;

  /** D168: a gold frame round one cell, seen through other blocks ("Look" opens the world at the person's newest monument block) */
  mark(cell: { x: number; y: number; z: number } | null): void {
    if (this.markBox) {
      this.scene.remove(this.markBox);
      this.markBox.geometry.dispose();
      (this.markBox.material as THREE.Material).dispose();
      this.markBox = null;
    }
    if (cell) {
      const box = new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(1.08, 1.08, 1.08)),
        new THREE.LineBasicMaterial({ color: 0xffc83d, depthTest: false, transparent: true }),
      );
      box.position.set(cell.x, cell.y + 0.5, cell.z);
      box.renderOrder = 10;
      this.markBox = box;
      this.scene.add(box);
    }
    this.requestRender();
  }

  private flashes: Array<{ box: THREE.LineSegments; born: number }> = [];
  private flashTimer: ReturnType<typeof setTimeout> | null = null;
  private static readonly FLASH_MS = 7000;
  private static flashGeometry: THREE.EdgesGeometry | null = null;

  // ---------- 2026-12-14: machines at work on the monuments (construction.ts) ----------

  /** the bounds of the monument being built now (null: none); the machines work there only */
  private machineZone: { x0: number; z0: number; x1: number; z1: number } | null = null;
  /**
   * 2026-12-22: the loaded blocks of some chunks. What is looked for again and again (in view, on the monument's land) goes through these,
   * not through every loaded block: its cost follows the view, not the size of the world.
   */
  private *blocksOfChunks(keys: Iterable<readonly [number, number]>): Generator<Block> {
    for (const [cx, cz] of keys) yield* this.byChunk.get(chunkKey(cx, cz)) ?? [];
  }

  private inMachineZone(x: number, z: number): boolean {
    const m = this.machineZone;
    return !!m && x >= m.x0 && x <= m.x1 && z >= m.z0 && z <= m.z1 && this.reservedCells.has(`${x},${z}`);
  }

  /**
   * 2026-12-20 (owner: the cranes stayed by the finished Babel): the monument being built now, or null. When it changes the machines leave
   * the old one, and go to the newest blocks of the new one.
   */
  setMachineZone(zone: { x0: number; z0: number; x1: number; z1: number } | null): void {
    const same = (a: typeof zone, b: typeof zone) => (a && b ? a.x0 === b.x0 && a.z0 === b.z0 && a.x1 === b.x1 && a.z1 === b.z1 : a === b);
    if (same(zone, this.machineZone)) return;
    this.machineZone = zone;
    this.machineNewest = 0;
    this.machines.leave();
    this.runMachines();
    this.constructionFromNewest();
  }

  /** new blocks from the log: those on the land of the monument being built send the machines there */
  construction(cells: readonly Cell[]): void {
    if (this.disposed) return;
    const monument = cells.filter((c) => this.inMachineZone(c.x, c.z) && this.has(c.x, c.y, c.z));
    if (monument.length === 0) return;
    for (const c of monument) this.machineNewest = Math.max(this.machineNewest, this.cells.get(cellKey(c.x, c.y, c.z))?.id ?? 0);
    this.machines.arrive(monument, performance.now());
    this.runMachines();
  }

  /**
   * the machines go to the monument's newest loaded blocks: when the page opens, and when newer blocks than theirs come into the loaded
   * area (the page opened where the monument was built earlier, the active part loads later)
   */
  constructionFromNewest(): void {
    if (this.disposed || this.reservedCells.size === 0 || !this.machineZone) return;
    const newest: Block[] = [];
    const m = this.machineZone;
    for (const b of this.blocksOfChunks(chunkRange(m.x0, m.x1, m.z0, m.z1))) {
      if (!this.inMachineZone(b.x, b.z)) continue;
      newest.push(b);
      if (newest.length > 64) {
        newest.sort((a, b) => b.id - a.id);
        newest.length = 32;
      }
    }
    newest.sort((a, b) => a.id - b.id);
    const latest = newest[newest.length - 1]?.id ?? 0;
    if (latest <= this.machineNewest) return;
    this.machineNewest = latest;
    this.machines.arrive(newest.slice(-32), performance.now());
    this.runMachines();
  }

  /** the fades on a short timer of their own (so in either look), then a wake-up when a machine is due to leave */
  private runMachines = (): void => {
    if (this.machineTimer) clearTimeout(this.machineTimer);
    this.machineTimer = null;
    if (this.disposed) return;
    const now = performance.now();
    const dt = this.machineAt ? Math.min(0.1, (now - this.machineAt) / 1000) : 0;
    this.machineAt = now;
    const wait = this.machines.step(now, dt);
    this.requestRender();
    if (wait === null) this.machineAt = 0;
    else this.machineTimer = setTimeout(this.runMachines, wait);
    if (wait !== null && wait > 33) this.machineAt = 0;
  };

  /**
   * where a machine stands by a block, or null when there is no room: a column near the block, close to its height, with the machine's whole
   * volume free of blocks (2026-12-15, owner: a crane inside the rooms of a monument was cut through by the walls). A crane needs the
   * strip from its back one cell behind it to the hook above the block, up to the block's height; a cart a cell of room on each side.
   */
  private standBeside(block: Cell): Cell | null {
    const crane = block.y > 1;
    let best: Cell | null = null;
    let bestScore = Infinity;
    const R = 5;
    for (let dz = -R; dz <= R; dz++)
      for (let dx = -R; dx <= R; dx++) {
        if (!dx && !dz) continue;
        const x = block.x + dx, z = block.z + dz;
        for (let y = block.y + 1; y >= Math.max(0, block.y - 2); y--) {
          if (!this.has(x, y, z)) continue;
          const at = { x, y: y + 1, z };
          const score = Math.hypot(dx, dz) + Math.abs(at.y - block.y) * 0.7;
          if (score < bestScore && this.roomFor(at, block, crane)) {
            bestScore = score;
            best = at;
          }
          break;
        }
      }
    return best;
  }

  /** the volume of a machine standing at `at` and working on `block` holds no block */
  private roomFor(at: Cell, block: Cell, crane: boolean): boolean {
    const dx = block.x - at.x, dz = block.z - at.z;
    const len = Math.max(Math.abs(dx), Math.abs(dz));
    const top = crane ? Math.max(at.y + 1, block.y + 1) : at.y + 1;
    // the cells under the crane's frame and rope, from its back (one behind) to the cell over the block, and a cell either side of a cart
    const sx = Math.sign(dx) || 0, sz = Math.sign(dz) || 0;
    for (let i = -1; i <= len; i++) {
      const x = at.x + Math.round((dx * i) / Math.max(1, len)), z = at.z + Math.round((dz * i) / Math.max(1, len));
      const over = i === len;
      for (let y = over ? block.y + 1 : at.y; y <= top; y++) if (this.has(x, y, z)) return false;
      if (!crane && i >= 0 && i <= 1) for (let y = at.y; y <= at.y + 1; y++) if (this.has(x + sz, y, z - sx) || this.has(x - sz, y, z + sx)) return false;
    }
    return true;
  }

  /** another person's new block: a light-blue frame, seen through other blocks, fading out in a few seconds */
  flash(cell: { x: number; y: number; z: number }): void {
    if (this.disposed) return;
    WorldEngine.flashGeometry ??= new THREE.EdgesGeometry(new THREE.BoxGeometry(1.06, 1.06, 1.06));
    const box = new THREE.LineSegments(WorldEngine.flashGeometry, new THREE.LineBasicMaterial({ color: 0x6fd8ff, depthTest: false, transparent: true }));
    box.position.set(cell.x, cell.y + 0.5, cell.z);
    box.renderOrder = 9;
    this.scene.add(box);
    this.flashes.push({ box, born: performance.now() });
    this.requestRender();
    if (!this.flashTimer) this.flashTimer = setTimeout(this.fadeFlashes, 100);
  }

  private fadeFlashes = (): void => {
    this.flashTimer = null;
    if (this.disposed) return;
    const now = performance.now();
    this.flashes = this.flashes.filter(({ box, born }) => {
      const left = 1 - (now - born) / WorldEngine.FLASH_MS;
      const material = box.material as THREE.LineBasicMaterial;
      if (left <= 0) {
        this.scene.remove(box);
        material.dispose();
        return false;
      }
      // full light for the first half, then fading
      material.opacity = Math.min(1, left * 2);
      return true;
    });
    this.requestRender();
    if (this.flashes.length > 0) this.flashTimer = setTimeout(this.fadeFlashes, 100);
  };

  setGhost(g: Ghost | null): void {
    if (!g) {
      if (this.ghost.visible) {
        this.ghost.visible = false;
        this.requestRender();
      }
      return;
    }
    this.ghost.visible = true;
    // D162: on a pavement the piece shows where it will rest; a removal shows the block where it is drawn
    const shownType = g.type ?? this.cells.get(cellKey(g.x, g.y, g.z))?.type ?? "";
    this.ghost.position.set(g.x, g.y + this.drop({ ...g, type: shownType }), g.z);
    this.ghost.rotation.y = (g.rot * Math.PI) / 2;
    (this.ghostLine.material as THREE.LineBasicMaterial).color.setHex(TONES[g.tone]);
    const t = g.type ? blockType(g.type) : undefined;
    if (this.ghostMesh) {
      this.ghost.remove(this.ghostMesh);
      this.ghostMesh = null;
    }
    if (this.destroyMesh) this.ghost.remove(this.destroyMesh);
    if (t && g.tone !== "destroy") {
      const fit = fitOf({ x: g.x, y: g.y, z: g.z, type: t.id, rot: g.rot }, this.blockAt);
      const own = fit ? fittedType(t, fit) : t;
      let mats = this.ghostMaterials.get(`${t.id}|${fit}`);
      if (!mats) {
        mats = this.materialsOf(own).map((m) => {
          const c = m.clone();
          c.transparent = true;
          c.opacity = 0.62;
          c.depthWrite = false;
          return c;
        });
        this.ghostMaterials.set(`${t.id}|${fit}`, mats);
      }
      // D162: a roof piece or stairs shows the corner it would make
      const corner = turnsCorners(t.id) ? cornerOf({ x: g.x, y: g.y, z: g.z, type: t.id, rot: g.rot }, this.blockAt) : null;
      const flat = t.shape === "floor" ? flatFormOf({ x: g.x, y: g.y, z: g.z, type: t.id, rot: g.rot }, this.blockAt) : "";
      this.ghostMesh = new THREE.Mesh(corner ? cornerGeometry(t, corner.kind, corner.side) : flat ? flatFormGeometry(t, flat) : shapeGeometry(own), mats);
      if (variesBySite(t.shape)) this.ghostMesh.rotation.y = plantPose(g.x, g.z, this.ghostMesh.scale, t.shape);
      this.ghost.add(this.ghostMesh);
    } else if (g.tone === "destroy") {
      this.destroyMesh ??= new THREE.Mesh(new THREE.BoxGeometry(1.03, 1.03, 1.03).translate(0, 0.5, 0), new THREE.MeshBasicMaterial({ color: TONES.destroy, transparent: true, opacity: 0.28, depthWrite: false }));
      this.ghost.add(this.destroyMesh);
    }
    this.requestRender();
  }

  // ---------- a design tried on the map (TG_013 stage 3) ----------

  // A depth pass keeps only the nearest surface of a translucent plan at every pixel.
  private readonly planDepth = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: true, transparent: true });
  // D211: two slots, a design tried or guided and the community idea's, so both can be drawn at once
  private planGhosts = new Map<string, { group: THREE.Group; meshes: THREE.InstancedMesh[] }>();
  private readonly planGhostMaterials = new Map<string, THREE.Material[]>();
  private static readonly PLAN_TONES = { ok: 0x47d16c, warn: 0xf2c230, bad: 0xff1919, unknown: 0x9aa5b1, yard: 0x7fb8ff } as const;

  /**
   * A temporary picture of a design: one instanced mesh per block type, and one for the ground markers. It is not in `cells`, so it is
   * never picked, never counts as occupied and is never synced; `null` (or a new design) frees it. Block shapes and ghost materials
   * are the shared cached ones: only the instance buffers belong to the ghost.
   */
  setPlanGhost(spec: { blocks: ReadonlyArray<{ x: number; y: number; z: number; type: string; rot: number }>; marks: ReadonlyArray<{ x: number; z: number; tone: keyof typeof WorldEngine.PLAN_TONES }>; tone: keyof typeof WorldEngine.PLAN_TONES; /** the type the whole plan has in a cell, when `blocks` is only a part of it */ wants?: (x: number, y: number, z: number) => string | null | undefined } | null, slot: "plan" | "community" = "plan"): void {
    const old = this.planGhosts.get(slot);
    if (old) {
      this.scene.remove(old.group);
      for (const m of old.meshes) m.dispose();
      this.planGhosts.delete(slot);
    }
    if (!spec) {
      this.requestRender();
      return;
    }
    const group = new THREE.Group();
    const meshes: THREE.InstancedMesh[] = [];
    const matrix = new THREE.Matrix4();
    const quat = new THREE.Quaternion();
    const tint = new THREE.Color(spec.tone === "ok" ? 0xdbe9ff : WorldEngine.PLAN_TONES[spec.tone]).lerp(new THREE.Color(0xffffff), spec.tone === "bad" ? 0 : 0.35);
    const byType = new Map<string, Array<{ x: number; y: number; z: number; rot: number }>>();
    for (const b of spec.blocks) {
      const list = byType.get(b.type);
      if (list) list.push(b);
      else byType.set(b.type, [b]);
    }
    const drop = planDrop(spec.blocks, (x, y, z) => this.cells.get(cellKey(x, y, z))?.type, spec.wants);
    for (const [typeId, list] of byType) {
      const t = blockType(typeId);
      if (!t) continue;
      // a template reads as a template: paler and more see-through than a block that stands (D211); its own materials, the cursor's stay as they are
      let mats = this.planGhostMaterials.get(t.id);
      if (!mats) {
        mats = this.materialsOf(t).map((m) => {
          const c = m.clone();
          c.transparent = true;
          c.opacity = 0.5;
          c.depthWrite = false;
          const lit = c as THREE.Material & { emissive?: THREE.Color; emissiveIntensity?: number };
          if (lit.emissive) {
            lit.emissive.setHex(0x8fb4e8);
            lit.emissiveIntensity = 0.5;
          }
          return c;
        });
        this.planGhostMaterials.set(t.id, mats);
      }
      const mesh = new THREE.InstancedMesh(shapeGeometry(t), mats, list.length);
      list.forEach((b, i) => {
        quat.setFromAxisAngle(new THREE.Vector3(0, 1, 0), (b.rot * Math.PI) / 2);
        matrix.compose(new THREE.Vector3(b.x, b.y + drop({ ...b, type: typeId }), b.z), quat, new THREE.Vector3(1, 1, 1));
        mesh.setMatrixAt(i, matrix);
        mesh.setColorAt(i, tint);
      });
      mesh.instanceMatrix.needsUpdate = true;
      // a plan out of the view is left out (its seventy-odd draws went to the graphics card wherever one looked)
      mesh.computeBoundingSphere();
      const depth = new THREE.InstancedMesh(mesh.geometry, this.planDepth, list.length);
      depth.instanceMatrix = mesh.instanceMatrix;
      depth.boundingSphere = mesh.boundingSphere;
      depth.renderOrder = 10;
      mesh.renderOrder = 11;
      group.add(depth);
      meshes.push(depth);
      group.add(mesh);
      meshes.push(mesh);
    }
    if (spec.marks.length) {
      this.planMarkGeometry ??= new THREE.BoxGeometry(0.94, 0.04, 0.94);
      this.planMarkMaterial ??= new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.5, depthWrite: false });
      const marks = new THREE.InstancedMesh(this.planMarkGeometry, this.planMarkMaterial, spec.marks.length);
      const colour = new THREE.Color();
      spec.marks.forEach((m, i) => {
        matrix.makeTranslation(m.x, 1.03, m.z);
        marks.setMatrixAt(i, matrix);
        marks.setColorAt(i, colour.setHex(WorldEngine.PLAN_TONES[m.tone]));
      });
      marks.instanceMatrix.needsUpdate = true;
      marks.computeBoundingSphere();
      group.add(marks);
      meshes.push(marks);
    }
    this.scene.add(group);
    this.planGhosts.set(slot, { group, meshes });
    this.requestRender();
  }
  /** TG_013 stage 4: the outlines of protected home plots in view (own: gold, others: pale); one line mesh, replaced as a whole */
  private plotLines: THREE.LineSegments | null = null;
  setPlotOutlines(plots: ReadonlyArray<{ x0: number; z0: number; x1: number; z1: number; own: boolean }>): void {
    if (this.plotLines) {
      this.scene.remove(this.plotLines);
      this.plotLines.geometry.dispose();
      (this.plotLines.material as THREE.Material).dispose();
      this.plotLines = null;
    }
    if (plots.length) {
      const pos: number[] = [];
      const col: number[] = [];
      const gold = new THREE.Color(0xffd54a);
      const pale = new THREE.Color(0xcfe3ff);
      for (const p of plots) {
        const [a, b, c, d] = [p.x0 - 0.5, p.z0 - 0.5, p.x1 + 0.5, p.z1 + 0.5];
        const y = 1.06;
        pos.push(a, y, b, c, y, b, c, y, b, c, y, d, c, y, d, a, y, d, a, y, d, a, y, b);
        const colour = p.own ? gold : pale;
        for (let i = 0; i < 8; i++) col.push(colour.r, colour.g, colour.b);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
      this.plotLines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.85 }));
      this.plotLines.frustumCulled = false;
      this.scene.add(this.plotLines);
    }
    this.requestRender();
  }
  /** TG_013 stage 6: planted trees in view, the tree being chosen, and the cells it may be planted in; each set is replaced as a whole */
  private treeGroup: THREE.Group | null = null;
  private treeBounds: { object: THREE.Object3D; box: THREE.Box3 }[] = [];
  private readonly plantedTreeCells = new Set<string>();
  private spotGroup: THREE.Group | null = null;
  setTrees(trees: ReadonlyArray<{ species: TreeSpecies; stage: number; x: number; z: number; ghost?: boolean }>): void {
    if (this.treeGroup) this.scene.remove(this.treeGroup);
    this.treeGroup = null;
    this.treeBounds = [];
    this.plantedTreeCells.clear();
    if (trees.length) {
      const group = new THREE.Group();
      for (const t of trees) {
        const tree = buildTree(t.species, t.stage, t.x, t.z, !!t.ghost, type => this.materialsOf(type));
        if (!t.ghost) {
          this.treeBounds.push({ object: tree, box: new THREE.Box3().setFromObject(tree) });
          this.plantedTreeCells.add(cellKey(t.x, 0, t.z));
          this.groundLife.invalidate(t.x, t.z);
          tree.traverse(node => { node.userData.homeTree = { x: t.x, z: t.z }; });
        }
        group.add(tree);
      }
      this.treeGroup = group;
      this.scene.add(group);
    }
    this.requestRender();
  }
  setTreeSpots(spots: ReadonlyArray<{ x: number; z: number; chosen: boolean }>): void {
    if (this.spotGroup) {
      this.scene.remove(this.spotGroup);
      for (const m of this.spotGroup.children as THREE.Mesh[]) (m.material as THREE.Material).dispose();
    }
    this.spotGroup = null;
    if (spots.length) {
      const group = new THREE.Group();
      const ring = (this.spotRing ??= new THREE.RingGeometry(0.28, 0.42, 20).rotateX(-Math.PI / 2));
      for (const p of spots) {
        const m = new THREE.Mesh(ring, new THREE.MeshBasicMaterial({ color: p.chosen ? 0xffd54a : 0x7fe08a, transparent: true, opacity: 0.9, depthTest: false }));
        m.position.set(p.x, 1.08, p.z);
        m.renderOrder = 5;
        group.add(m);
      }
      this.spotGroup = group;
      this.scene.add(group);
    }
    this.requestRender();
  }
  private spotRing: THREE.BufferGeometry | null = null;
  /** TG_013 stage 7: the name plaques of completed homes in view, replaced as a whole */
  private plaqueGroup: THREE.Group | null = null;
  setPlaques(plaques: ReadonlyArray<{ x: number; y: number; z: number; rot: number; style: PlaqueStyleId }>): void {
    if (this.plaqueGroup) this.scene.remove(this.plaqueGroup);
    this.plaqueGroup = null;
    if (plaques.length) {
      const group = new THREE.Group();
      for (const p of plaques) group.add(buildPlaque(p.style, p.x, p.y, p.z, p.rot));
      this.plaqueGroup = group;
      this.scene.add(group);
    }
    this.requestRender();
  }
  /**
   * TG_013 stage 8: the gold marks of a recap stop over the blocks that still stand. Animated: two or three gentle pulses, then they go and
   * the promise resolves; with reduced motion a still outline stays until the next stop or clearRecapMarks.
   */
  private recapMarks: THREE.InstancedMesh | null = null;
  private recapFrame = 0;
  private recapDone: (() => void) | null = null;
  get prefersReducedMotion(): boolean {
    return this.reducedMotion;
  }
  showRecapMarks(cells: ReadonlyArray<readonly [number, number, number]>): Promise<void> {
    this.clearRecapMarks();
    const standing = cells.filter(([x, y, z]) => this.blockAt(x, y, z));
    if (!standing.length) return Promise.resolve();
    const material = new THREE.MeshBasicMaterial({ color: 0xffd34d, transparent: true, opacity: this.reducedMotion ? 0.35 : 0, depthWrite: false });
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1.08, 1.08, 1.08), material, standing.length);
    const m = new THREE.Matrix4();
    standing.forEach(([x, y, z], i) => mesh.setMatrixAt(i, m.makeTranslation(x, y + 0.5, z)));
    mesh.frustumCulled = false;
    mesh.renderOrder = 6;
    this.recapMarks = mesh;
    this.scene.add(mesh);
    this.requestRender();
    if (this.reducedMotion) return Promise.resolve();
    return new Promise((resolve) => {
      this.recapDone = resolve;
      const started = performance.now();
      const PULSE = 1100;
      const PULSES = 3;
      const step = (now: number) => {
        this.recapFrame = 0;
        const k = (now - started) / PULSE;
        if (k >= PULSES || this.disposed) {
          this.clearRecapMarks();
          return;
        }
        material.opacity = 0.5 * Math.sin(Math.PI * (k % 1)) ** 2;
        this.requestRender();
        this.recapFrame = requestAnimationFrame(step);
      };
      this.recapFrame = requestAnimationFrame(step);
    });
  }
  clearRecapMarks(): void {
    if (this.recapFrame) cancelAnimationFrame(this.recapFrame);
    this.recapFrame = 0;
    if (this.recapMarks) {
      this.scene.remove(this.recapMarks);
      this.recapMarks.geometry.dispose();
      (this.recapMarks.material as THREE.Material).dispose();
      this.recapMarks.dispose();
      this.recapMarks = null;
      this.requestRender();
    }
    const done = this.recapDone;
    this.recapDone = null;
    done?.();
  }
  /** TG_013 stage 11: the statistics tower; set once when the site is known, its screens are redrawn only when the shown figure changes */
  private tower: (TowerHandle & { key: string }) | null = null;
  /** land built under the tower stands in for its own island there */
  private readonly towerGround = (x: number, z: number): boolean => this.cells.has(cellKey(x, 0, z));
  setTower(site: { x0: number; z0: number } | null): void {
    const key = site ? `${site.x0},${site.z0}` : "";
    if ((this.tower?.key ?? "") === key) return;
    if (this.tower) {
      this.scene.remove(this.tower.group);
      this.tower.dispose();
      this.tower = null;
    }
    if (site) {
      this.tower = Object.assign(buildTower(site), { key });
      this.tower.ground(this.towerGround);
      this.scene.add(this.tower.group);
    }
    this.requestRender();
  }
  setTowerScreen(s: TowerScreen): void {
    if (!this.tower) return;
    this.tower.show(s);
    this.requestRender();
  }
  /** red frames round the placed blocks a plan does not accept (the building guide): visible through walls, so a wrong block inside a roof or a wall is not hidden */
  // ---------- cutaway by layers ----------

  /** the highest layer shown (null: the whole world); everything above it is clipped away, for this page only */
  private cutY: number | null = null;
  private readonly cutPlanes = [new THREE.Plane(new THREE.Vector3(0, -1, 0), 0)];
  get cut(): number | null {
    return this.cutY;
  }
  private overCut(y: number): boolean {
    return this.cutY !== null && y > this.cutY;
  }
  /**
   * Blocks stand on whole heights, so a plane at the top of layer `y` hides every block above it whole. The plane is set on the
   * materials (local clipping), not on the renderer: three.js leaves the renderer's planes out of the shadow pass, and the sun would still
   * cast the shadows of the hidden blocks.
   */
  setCut(y: number | null): void {
    if (y === this.cutY) return;
    // the blocks of the old and the new top layer under something: a block closed in on all sides is not drawn, and the top layer
    // shown is open now (or no longer), so their looks are worked out again
    const layers = new Set([this.cutY, y].filter((v): v is number => v !== null));
    for (const b of this.cells.values()) {
      if (!layers.has(b.y) || !this.cells.has(cellKey(b.x, b.y + 1, b.z))) continue;
      this.looks.delete(b);
      this.dirty.add(this.groupOf(b));
    }
    this.cutY = y;
    // a hair above the layer's top: the faces lying on it stay drawn
    this.cutPlanes[0]!.constant = y === null ? 0 : y + 1 + 0.002;
    this.renderer.localClippingEnabled = y !== null;
    this.clipMaterials();
    this.shadowDirty = true;
    this.requestRender();
  }
  /** puts the cut plane on every material in the scene (meshes built since the last call included; cheap, only while cutting) */
  private clipMaterials(): void {
    if (this.cutY === null) return;
    const clip = (one: THREE.Material) => {
      if (one.clippingPlanes === this.cutPlanes) return;
      one.clippingPlanes = this.cutPlanes;
      // the shadow pass clips only materials that ask for it
      one.clipShadows = true;
    };
    this.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      const m = mesh.material as THREE.Material | THREE.Material[] | undefined;
      if (m) for (const one of Array.isArray(m) ? m : [m]) clip(one);
      if (mesh.customDepthMaterial) clip(mesh.customDepthMaterial);
    });
  }
  /** the highest layer with a block in the loaded area (where a cutaway starts) */
  topLayer(): number {
    let top = 0;
    for (const b of this.cells.values()) if (b.y > top) top = b.y;
    return top;
  }

  private wrongMarks: THREE.Group | null = null;
  private wrongKey = "";
  setWrongBlocks(cells: ReadonlyArray<{ x: number; y: number; z: number }>): void {
    const shown = cells.slice(0, 80);
    const key = shown.map((c) => `${c.x},${c.y},${c.z}`).join(";");
    if (key === this.wrongKey) return;
    this.wrongKey = key;
    if (this.wrongMarks) {
      this.scene.remove(this.wrongMarks);
      this.wrongMarks.traverse((o) => {
        if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments) {
          o.geometry.dispose();
          (o.material as THREE.Material).dispose();
        }
      });
      this.wrongMarks = null;
    }
    if (shown.length) {
      const group = new THREE.Group();
      const box = new THREE.BoxGeometry(1.04, 1.04, 1.04);
      const fill = new THREE.MeshBasicMaterial({ color: 0xff3b30, transparent: true, opacity: 0.3, depthTest: false, depthWrite: false });
      const line = new THREE.LineBasicMaterial({ color: 0xff3b30, depthTest: false, transparent: true });
      const edges = new THREE.EdgesGeometry(box);
      for (const c of shown) {
        const m = new THREE.Mesh(box, fill);
        m.position.set(c.x, c.y + 0.5, c.z);
        m.renderOrder = 30;
        const e = new THREE.LineSegments(edges, line);
        e.position.copy(m.position);
        e.renderOrder = 31;
        group.add(m, e);
      }
      this.scene.add(group);
      this.wrongMarks = group;
    }
    this.requestRender();
  }
  private planMarkGeometry: THREE.BufferGeometry | null = null;
  private planMarkMaterial: THREE.Material | null = null;

  // ---------- graphics quality (D130) ----------

  setQuality(q: "beautiful" | "simple"): void {
    // the shaders are asked for after the first frame; under a panel that covers the world there is none, but the palette's pictures wait for them
    if (this.shaders === "none") setTimeout(() => this.buildShaders(), SHADERS_START_MS);
    if (this.quality === q) return;
    this.quality = q;
    if (this.lit.length) this.applyHomeLife();
    const on = q === "beautiful";
    this.renderer.shadowMap.enabled = on;
    // with shadows the light is split differently: less sky, a stronger warm sun, and a tone curve that keeps colours rich
    // without burning the bright surfaces (otherwise the shade would be as white as the sunlit ground)
    this.renderer.toneMapping = on ? THREE.NeutralToneMapping : THREE.NoToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.sky.color.setHex(on ? 0xe0f0ff : 0xffffff);
    this.sky.intensity = on ? 1.78 : 2.1;
    this.sky.groundColor.setHex(on ? 0xcabba6 : 0x7f9a86);
    this.sun.intensity = (on ? 2.55 : 2.2) * this.light.sunScale;
    // the hour's light (sky.ts): the sun's colour, the sky light half way to the hour's tint
    this.sun.color.setHex(this.light.sun);
    this.sky.color.lerp(new THREE.Color(this.light.skyTint), 0.5);
    // the plants and boats move, the clouds cast shadows, only in this look
    worldMotion.value = on && !this.reducedMotion ? 1 : 0;
    cloudStrength.value = on ? CLOUD_SHADE : 0;
    this.sun.shadow.radius = on ? 1.65 : 1;
    this.sun.shadow.bias = on ? -0.00016 : -0.0004;
    this.shadowArea = "";
    this.sun.castShadow = on;
    this.water.receiveShadow = on;
    (this.water.material as THREE.Material).needsUpdate = true;
    setSurfaceDetail(on);
    for (const { mesh, tall } of this.meshes.values()) {
      mesh.receiveShadow = on;
      mesh.castShadow = on && tall;
    }
    for (const mesh of this.tufts.values()) mesh.receiveShadow = on;
    for (const mesh of this.parts.values()) {
      mesh.receiveShadow = on;
      mesh.castShadow = on;
    }
    for (const mesh of [...this.overview.values(), ...this.mergedMeshes.values()]) mesh.receiveShadow = mesh.castShadow = on;
    for (const { mesh, tall } of this.cubeMeshes.values()) {
      mesh.receiveShadow = on;
      mesh.castShadow = on && tall;
    }
    // D161: the birds and the sea move in this look only
    this.birds.group.visible = on;
    this.airship.group.visible = on;
    this.ship.group.visible = this.ufo.group.visible = on;
    this.walkers.group.visible = on;
    this.seaLife.group.visible = on;
    this.butterflies.group.visible = on;
    this.pigeon.group.visible = on;
    this.life.group.visible = on;
    if (!on) {
      this.growth.settleAll();
      this.ship.clear();
      this.ufo.clear();
      this.kraken.clear();
      this.butterflies.clear();
      this.groundLife.clear();
      this.pigeon.clear();
      this.life.clear();
    }
    if (on) this.startAmbient();
    else if (this.ambientFrame) {
      cancelAnimationFrame(this.ambientFrame);
      this.ambientFrame = 0;
    }
    this.frameGaps = [];
    this.slowWindows = 0;
    this.shadowDirty = true;
    this.placeSun();
    this.requestRender();
  }

  /** true when the browser draws on the CPU (no graphics card): everything is slow there, whatever the look */
  get softwareRendering(): boolean {
    return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(this.gpu);
  }

  /** the sun's shadow area follows the view: as large as the view, never larger than needed */
  private placeSun(): void {
    // the area moves in steps of SHADOW_STEP cells and grows in steps too (with a step of margin), so while the view pans the shadow map
    // stays valid and is not drawn again on every frame
    const t = this.controls.target;
    // the far view covers more ground: its shadows reach further, a little softer
    const want = Math.min(this.overviewOn ? 360 : 220, SHADOW_HALF / Math.max(0.3, this.camera.zoom) * Math.max(1, this.camera.right / (VIEW_HEIGHT / 2)));
    // the step doubles for a wide area (zoomed out): panning there redraws the shadow map half as often; its margin (one step) makes
    // that area 3–8% wider, so far shadows are only that much softer
    const step = want >= 12 * SHADOW_STEP ? 2 * SHADOW_STEP : SHADOW_STEP;
    const sx = Math.round(t.x / step) * step;
    const sz = Math.round(t.z / step) * step;
    const half = Math.ceil(want / (2 * SHADOW_STEP)) * 2 * SHADOW_STEP + step;
    const area = `${sx},${sz},${half}`;
    if (area === this.shadowArea) return;
    // while the view is dragged the shadow map stays where it is as long as it still reaches well past the view: drawing it again costs
    // as much as a second frame, every few cells of the way. It catches up where the drag ends.
    const [ax = 0, az = 0, was] = this.shadowArea.split(",").map(Number);
    if (this.dragMoved && was === half && Math.abs(t.x - ax) < half / 4 && Math.abs(t.z - az) < half / 4) return;
    this.shadowArea = area;
    this.shadowDirty = true;
    this.sun.target.position.set(sx, 0, sz);
    const detailed = this.quality === "beautiful";
    // the hour turns the sun a little round the vertical (sky.ts daylight)
    const ox = detailed ? 0.88 : 0.55, oz = detailed ? -0.36 : 0.35;
    const c = Math.cos(this.light.turn), s = Math.sin(this.light.turn);
    this.sun.position.set(sx + (c * ox - s * oz) * SUN_DISTANCE, SUN_DISTANCE, sz + (s * ox + c * oz) * SUN_DISTANCE);
    const cam = this.sun.shadow.camera;
    cam.left = cam.bottom = -half;
    cam.right = cam.top = half;
    cam.updateProjectionMatrix();
    // the offset that keeps a lit face from shadowing itself grows with the size of a shadow-map texel (a wider view, coarser texels);
    // just enough of it, or shadows lift off the walls that cast them
    this.sun.shadow.normalBias = Math.max(0.02, ((2 * half) / this.sun.shadow.mapSize.x) * 1.5);
  }

  // ---------- camera ----------

  /** what dragging with the main button (or one finger) does; the right button does the other */
  setDragMode(mode: "rotate" | "pan"): void {
    const rotate = mode === "rotate";
    this.controls.mouseButtons = { LEFT: rotate ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: rotate ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE };
    this.controls.touches = { ONE: rotate ? THREE.TOUCH.ROTATE : THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_ROTATE };
  }

  /** D168: where a point of the world is on the canvas, in CSS pixels from its top left; null when it is off the canvas */
  screenOf(x: number, y: number, z: number): { left: number; top: number } | null {
    this.camera.updateMatrixWorld();
    const p = new THREE.Vector3(x, y, z).project(this.camera);
    if (Math.abs(p.x) > 1 || Math.abs(p.y) > 1 || p.z < -1 || p.z > 1) return null;
    const el = this.renderer.domElement;
    return { left: ((p.x + 1) / 2) * el.clientWidth, top: ((1 - p.y) / 2) * el.clientHeight };
  }

  get view(): CameraView {
    const off = new THREE.Vector3().subVectors(this.camera.position, this.controls.target);
    const s = new THREE.Spherical().setFromVector3(off);
    return { x: this.controls.target.x, z: this.controls.target.z, zoom: this.camera.zoom, azimuth: s.theta, polar: s.phi };
  }

  setView(v: Partial<CameraView>): void {
    const cur = this.view;
    const next = { ...cur, ...v };
    this.controls.target.set(next.x, 1, next.z);
    const off = new THREE.Vector3().setFromSpherical(new THREE.Spherical(400, Math.min(this.controls.maxPolarAngle, Math.max(this.controls.minPolarAngle, next.polar)), next.azimuth));
    this.camera.position.copy(this.controls.target).add(off);
    this.camera.zoom = Math.min(this.controls.maxZoom, Math.max(this.controls.minZoom, next.zoom));
    this.camera.updateProjectionMatrix();
    this.controls.update();
    this.onControls();
  }

  /** where the corners of the screen meet the level `y` when the view is at `zoom` (a level above the camera too: the way of the ray both ways) */
  private corners(y: number, zoom = this.camera.zoom): Array<[number, number]> {
    const now = this.camera.zoom;
    this.camera.zoom = zoom;
    this.camera.updateProjectionMatrix();
    const out = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as const).map(([nx, ny]): [number, number] => {
      this.raycaster.setFromCamera(new THREE.Vector2(nx, ny), this.camera);
      const { origin: o, direction: d } = this.raycaster.ray;
      const t = (y - o.y) / d.y;
      return [o.x + d.x * t, o.z + d.z * t];
    });
    this.camera.zoom = now;
    this.camera.updateProjectionMatrix();
    return out;
  }

  /** the chunks the camera can see (the ground on the screen and a little round it), nearest the middle first */
  visibleChunks(): Array<[number, number]> {
    const t = this.controls.target;
    return nearestFirst(chunksWithin(this.corners(1), VIEW_MARGIN), t.x, t.z, MAX_VIEW_CHUNKS);
  }

  /** the chunks to load for the view: those, then the ground below the lower edge whose tall buildings reach into the screen */
  wantedChunks(): Array<[number, number]> {
    return this.withMore(this.visibleChunks(), [...this.corners(1), ...this.corners(WORLD.maxY)]);
  }

  /** and to read ahead: well round the view, for the next steps out and to the sides; null when it is out far enough */
  chunksAhead(): Array<[number, number]> | null {
    const zoom = Math.max(this.controls.minZoom, this.camera.zoom / AHEAD);
    return zoom < this.camera.zoom ? this.withMore(this.wantedChunks(), this.corners(1, zoom), MAX_AHEAD_CHUNKS) : null;
  }

  private withMore(chunks: Array<[number, number]>, outline: Array<[number, number]>, max = MAX_VIEW_CHUNKS): Array<[number, number]> {
    const have = new Set(chunks.map(([cx, cz]) => chunkKey(cx, cz)));
    const t = this.controls.target;
    const more = chunksWithin(outline, VIEW_MARGIN).filter(([cx, cz]) => !have.has(chunkKey(cx, cz)));
    return [...chunks, ...nearestFirst(more, t.x, t.z, Math.max(0, max - chunks.length))];
  }

  // ---------- picking ----------

  /** the first block along the ray through a screen point, else the water cell under it */
  /** Use the same ray as the map hit. Skip detailed geometry outside the tree bounds. */
  private pickHomeTree(hit: Hover): { x: number; z: number } | undefined {
    if (!this.treeGroup || !this.events.canGreet?.()) return;
    const ray = this.raycaster.ray;
    let closest = Infinity;
    let tree: { x: number; z: number } | undefined;
    for (const {object, box} of this.treeBounds) {
      if (!ray.intersectsBox(box)) continue;
      const first = this.raycaster.intersectObject(object, true)[0];
      if (first && first.distance < closest) {
        closest = first.distance;
        tree = first.object.userData.homeTree;
      }
    }
    if (!tree || hit?.kind !== "block") return tree;
    const b = hit.block;
    const front = ray.intersectBox(new THREE.Box3(
      new THREE.Vector3(b.x - .5, b.y, b.z - .5), new THREE.Vector3(b.x + .5, b.y + 1, b.z + .5)
    ), new THREE.Vector3());
    return !front || closest <= front.distanceTo(ray.origin) + .01 ? tree : undefined;
  }

  private hoverAt(at: { x: number; y: number }) {
    const hit = this.pick(at.x, at.y);
    this.events.onHover(hit, { ...at }, this.pickHomeTree(hit));
  }

  /** what is under the mouse now, after a change of the map under a pointer that did not move (null: no mouse over the map) */
  pointed(): Hover {
    return this.lastPointer ? this.pick(this.lastPointer.x, this.lastPointer.y) : null;
  }

  pick(clientX: number, clientY: number): Hover {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.raycaster.setFromCamera(new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1), this.camera);
    const o = this.raycaster.ray.origin;
    const d = this.raycaster.ray.direction;
    // a cutaway: the ray starts at the cut, so a block above it is never hit
    const top = this.cutY === null ? 64 : this.cutY + 1;
    let t = 0;
    if (o.y > top) {
      if (d.y >= 0) return null;
      t = (top - o.y) / d.y;
    }
    const tWater = d.y < 0 ? (WATER_Y - o.y) / d.y : Infinity;
    const water = (): Hover => (Number.isFinite(tWater) ? { kind: "water", x: Math.round(o.x + d.x * tWater), z: Math.round(o.z + d.z * tWater) } : null);
    const px = o.x + d.x * t + 0.5;
    const py = o.y + d.y * t;
    const pz = o.z + d.z * t + 0.5;
    let i = Math.floor(px);
    let j = Math.min(top - 1, Math.floor(py));
    let k = Math.floor(pz);
    const sx = Math.sign(d.x);
    const sy = Math.sign(d.y);
    const sz = Math.sign(d.z);
    const dx = Math.abs(1 / d.x);
    const dy = Math.abs(1 / d.y);
    const dz = Math.abs(1 / d.z);
    let tx = t + (sx > 0 ? i + 1 - px : px - i) * dx;
    let ty = t + (sy > 0 ? j + 1 - py : py - j) * dy;
    let tz = t + (sz > 0 ? k + 1 - pz : pz - k) * dz;
    let normal: [number, number, number] = [0, 1, 0];
    let tIn = t;
    for (let n = 0; n < 1500; n++) {
      if (j < 0) return water();
      const above = this.cutY !== null && j > this.cutY;
      const b = above ? undefined : this.cells.get(cellKey(i, j, k));
      const next = Math.min(tx, ty, tz);
      if (b) {
        // a low block is hit only by its own height: a ray passing over a road or flowers goes on to the cell behind it
        // D162: street furniture resting on a pavement is drawn in the cell below: in its own cell only its top is left
        const h = this.drop(b) ? 1 + this.drop(b) : (PICK_HEIGHT[blockType(b.type)?.shape ?? "cube"] ?? 1);
        if (h >= 1) return { kind: "block", block: b, normal };
        const yIn = o.y + d.y * tIn - j;
        if (Math.min(yIn, o.y + d.y * next - j) <= h) return { kind: "block", block: b, normal: yIn > h ? [0, 1, 0] : normal };
        const resting = this.cutY !== null && j + 1 > this.cutY ? undefined : this.cells.get(cellKey(i, j + 1, k));
        if (resting && this.drop(resting)) return { kind: "block", block: resting, normal };
      } else {
        // D154: wall decor is hit only near its wall, so a ray past it reaches the other wall of an inner corner
        for (const p of above ? [] : this.decor.get(cellKey(i, j, k)) ?? []) {
          const bt = blockType(p.type);
          const [wx, wz] = wallBehind(p.rot);
          const out = (s: number) => 0.5 - (wx * (o.x + d.x * s - i) + wz * (o.z + d.z * s - k));
          if (!bt || Math.min(out(tIn), out(next)) <= decorReach(bt)) return { kind: "block", block: p, normal };
        }
      }
      tIn = next;
      if (next > tWater) return water();
      if (tx === next) {
        i += sx;
        tx += dx;
        normal = [-sx, 0, 0];
      } else if (ty === next) {
        j += sy;
        ty += dy;
        normal = [0, -sy, 0];
      } else {
        k += sz;
        tz += dz;
        normal = [0, 0, -sz];
      }
    }
    return water();
  }

  // ---------- icons ----------

  /** a picture of a block type from the same shapes and materials (one off-screen render, kept as a data URL) */
  icon(typeId: string): string {
    const cached = this.iconCache.get(typeId);
    if (cached) return cached;
    const t = blockType(typeId);
    if (!t) return "";
    const size = 72;
    const target = new THREE.WebGLRenderTarget(size, size, { samples: 4 });
    target.texture.colorSpace = THREE.SRGBColorSpace;
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xffffff, 0x7f9a86, 2.1));
    const sun = new THREE.DirectionalLight(0xfff3dc, 2.2);
    sun.position.set(0.55, 1, 0.35);
    scene.add(sun);
    const mesh = new THREE.Mesh(shapeGeometry(t), this.materialsOf(t));
    scene.add(mesh);
    const cam = new THREE.OrthographicCamera(-0.95, 0.95, 0.95, -0.95, 0.1, 50);
    cam.position.set(4, 4.1, 5);
    if (t.shape === "letter") {
      cam.position.set(0.8, 1.55, 6);
      cam.zoom = 1.54;
      cam.updateProjectionMatrix();
    }
    cam.lookAt(0, t.shape === "letter" ? 0.53 : 0.45, 0);
    const url = this.snapshot(scene, cam, target, size, size);
    this.iconCache.set(typeId, url);
    return url;
  }

  /** renders a scene off screen into a PNG data URL (transparent background) */
  private snapshot(scene: THREE.Scene, cam: THREE.Camera, target: THREE.WebGLRenderTarget, width: number, height: number): string {
    this.renderer.setRenderTarget(target);
    // an icon or a plan picture is never dissolved, whatever the zoom of the world view
    const fade = worldFade.value;
    worldFade.value = 0;
    const grows = growing.value;
    growing.value = 0;
    // and never swaying or under a cloud
    const motion = worldMotion.value, clouds = cloudStrength.value;
    worldMotion.value = cloudStrength.value = 0;
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.clear();
    // a cutaway is a view of the world, never of an icon (the icons share the world's materials)
    const clipping = this.renderer.localClippingEnabled;
    this.renderer.localClippingEnabled = false;
    this.renderer.render(scene, cam);
    this.renderer.localClippingEnabled = clipping;
    const pixels = new Uint8Array(width * height * 4);
    this.renderer.readRenderTargetPixels(target, 0, 0, width, height, pixels);
    worldFade.value = fade;
    growing.value = grows;
    worldMotion.value = motion;
    cloudStrength.value = clouds;
    this.renderer.setRenderTarget(null);
    this.renderer.setClearColor(0x000000, 1);
    target.dispose();
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const g = canvas.getContext("2d")!;
    const image = g.createImageData(width, height);
    for (let row = 0; row < height; row++) image.data.set(pixels.subarray((height - 1 - row) * width * 4, (height - row) * width * 4), row * width * 4);
    g.putImageData(image, 0, 0);
    this.requestRender();
    return canvas.toDataURL("image/png");
  }

  /**
   * D155: a picture of a plan of blocks standing on its land (a grass block under every cell of its base), drawn off screen with the world's own
   * shapes and materials, seen from the front right and above
   */
  preview(blocks: ReadonlyArray<Omit<Block, "id">>, width: number, height: number): string {
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xffffff, 0x7f9a86, 2));
    const sun = new THREE.DirectionalLight(0xfff3dc, 2.3);
    sun.position.set(0.6, 1, 0.45);
    scene.add(sun);
    // the land: the whole rectangle of the plan's base
    const land = new Map<string, Omit<Block, "id">>();
    const xs = blocks.map((b) => b.x);
    const zs = blocks.map((b) => b.z);
    for (let x = Math.min(...xs); x <= Math.max(...xs); x++) for (let z = Math.min(...zs); z <= Math.max(...zs); z++) land.set(`${x},${z}`, { x, y: 0, z, type: "grass", rot: 0 });
    // by type and (D162) corner form of roof pieces and stairs
    const cells = new Map(blocks.map((b) => [cellKey(b.x, b.y, b.z), b]));
    const near = (x: number, y: number, z: number) => cells.get(cellKey(x, y, z));
    const byType = new Map<string, Array<Omit<Block, "id">>>();
    for (const b of [...blocks, ...land.values()]) {
      const c = turnsCorners(b.type) ? cornerOf(b, near) : null;
      const cap = blockType(b.type)?.faces[1]?.p === "grassSide" && near(b.x, b.y + 1, b.z);
      const flat = blockType(b.type)?.shape === "floor" ? flatFormOf(b, near) : fitOf(b, near);
      const key = cap && solid(cap.type) ? b.type + "|buried" : c ? `${b.type}|${c.kind}:${c.side}` : flat ? `${b.type}|${flat}` : b.type;
      const list = byType.get(key);
      if (list) list.push(b);
      else byType.set(key, [b]);
    }
    const box = new THREE.Box3();
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const scale = new THREE.Vector3();
    const p = new THREE.Vector3();
    const meshes: THREE.InstancedMesh[] = [];
    for (const [key, list] of byType) {
      const [type, form] = key.split("|") as [string, string | undefined];
      const t = blockType(type);
      if (!t) continue;
      const [kind, side] = (form ?? "").split(":") as [Corner["kind"], string];
      const own = form && isFitted(form) ? fittedType(t, form) : t;
      const geometry = !form || form === "buried" || own !== t ? shapeGeometry(own) : isFlatForm(form) ? flatFormGeometry(t, form) : cornerGeometry(t, kind, Number(side) as 1 | -1);
      const mesh = new THREE.InstancedMesh(geometry, this.materialsOf(own, form === "buried"), list.length);
      if (t.faces[0]?.p === "rockfield") fieldFaces(mesh, list, cells);
      const portals = type === "magic_portal" ? portalRects(list) : undefined;
      if (portals) mesh.count = portals.size;
      let instance = 0;
      const plants = variesBySite(t.shape);
      scale.setScalar(1);
      list.forEach((b) => {
        const rect = portals?.get(b);
        if (!portals || rect) {
          const turn = plants ? plantPose(b.x, b.z, scale, t.shape) : 0;
          if (rect) scale.set(rect.width, rect.height, 1);
          // D162: a piece resting on a floor tile sits on its top, as on the map
          const drop = restsOnFloor(b.type, cells.get(cellKey(b.x, b.y - 1, b.z))?.type) ? FLOOR_HEIGHT - 1 : 0;
          mesh.setMatrixAt(instance++, m.compose(p.set(rect?.x ?? b.x, b.y + drop, rect?.z ?? b.z), q.setFromAxisAngle(up, (b.rot * Math.PI) / 2 + turn), scale));
        }
        box.expandByPoint(p.set(b.x - 0.5, b.y, b.z - 0.5));
        box.expandByPoint(p.set(b.x + 0.5, b.y + 1, b.z + 0.5));
      });
      scene.add(mesh);
      meshes.push(mesh);
    }
    const centre = box.getCenter(new THREE.Vector3());
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000);
    cam.position.copy(centre).addScaledVector(new THREE.Vector3(0.75, 0.78, 1.05).normalize(), 300);
    cam.lookAt(centre);
    cam.updateMatrixWorld();
    // the frame fits the plan's box as seen from there, with a small margin, in the picture's proportions
    let [w, h] = [0, 0];
    for (let i = 0; i < 8; i++) {
      p.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).applyMatrix4(cam.matrixWorldInverse);
      w = Math.max(w, Math.abs(p.x));
      h = Math.max(h, Math.abs(p.y));
    }
    const aspect = width / height;
    if (w / h > aspect) h = w / aspect;
    else w = h * aspect;
    [cam.left, cam.right, cam.top, cam.bottom] = [-w * 1.06, w * 1.06, h * 1.06, -h * 1.06];
    cam.updateProjectionMatrix();
    const target = new THREE.WebGLRenderTarget(width, height, { samples: 4 });
    target.texture.colorSpace = THREE.SRGBColorSpace;
    const url = this.snapshot(scene, cam, target, width, height);
    for (const mesh of meshes) mesh.dispose();
    return url;
  }

  // ---------- frames and input ----------

  /** TG_014: a full-screen book covers the map: no frames and no ambient motion until it is put away (one frame then catches up) */
  private covered = false;
  setCovered(on: boolean): void {
    if (this.covered === on) return;
    this.covered = on;
    if (on && this.frame) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
    }
    if (!on) {
      this.requestRender();
      this.startAmbient();
    }
  }

  requestRender = (): void => {
    if (this.frame || this.disposed || this.covered) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.draw();
    });
  };

  // ---------- D161: the birds and the sea ----------

  /** the birds and the sea move only in the beautiful look, in a visible tab, while somebody used the page lately, without reduced motion */
  private get ambientOn(): boolean {
    return this.quality === "beautiful" && !this.reducedMotion && !this.disposed && !this.covered && document.visibilityState === "visible" && performance.now() - this.lastInput < IDLE_MS;
  }
  private wake = (): void => {
    this.lastInput = performance.now();
    this.startAmbient();
  };
  private startAmbient(): void {
    if (this.ambientFrame || !this.ambientOn) return;
    this.ambientLast = performance.now();
    this.ambientFrame = requestAnimationFrame(this.ambientStep);
  }
  private ambientStep = (now: number): void => {
    this.ambientFrame = 0;
    if (!this.ambientOn) return;
    // a frame of the birds and the sea redraws the whole scene: where that is costly (a weak device, a wide busy view) they step less
    // often, at most a third of the time going to them (the lowest of the last three renders: one slow frame does not count)
    const cost = Math.min(...this.perf.renders.slice(-3), Infinity);
    const wait = Number.isFinite(cost) ? Math.max(AMBIENT_FRAME_MS, 3 * cost) : AMBIENT_FRAME_MS;
    if (now - this.ambientLast >= wait) {
      const elapsed = (now - this.ambientLast) / 1000;
      const dt = Math.min(0.1, elapsed);
      this.ambientLast = now;
      const t = (this.ambientTime += dt);
      setSkyTime(t);
      this.machines.animate(t);
      this.waterMap.offset.set(t * 0.012, Math.sin(t * 0.35) * 0.008);
      this.waterLook.setTime(t);
      this.birds.update(dt, t, this.flightPath, this.inSight);
      this.airship.update(dt, t, this.highFlightPath, this.inSight);
      this.ship.update(dt, t, this.seaLane, WATER_Y, this.inSight, this.seaCourse);
      this.ufo.update(dt, t, this.ufoPath, this.groundTop, this.inSight);
      this.walkers.step(dt);
      if (!this.dropFrame) this.drops.update(dt);
      if (this.homeLife.moving) this.homeLife.update(dt, t);
      this.seaLife.update(dt, this.seaPlaces);
      this.kraken.update(dt, t, this.krakenPlace, Math.atan2(this.camera.position.x - this.controls.target.x, this.camera.position.z - this.controls.target.z));
      if (this.canSeeGroundLife) this.groundLife.update(Math.min(0.5, elapsed), this.groundLifeSpots, this.groundLifeVisible);
      else this.groundLife.clear();
      this.butterflies.update(dt, t, this.flowerSpots);
      this.pigeon.update(dt, t, this.letterPerches, this.letterStands);
      this.life.update(dt, this.camera, this.blockAt, this.walkers, this.camera.zoom >= 0.7 && !this.shown.overview, this.camera.zoom >= TRAFFIC_ZOOM && !this.shown.overview);
      if (this.frame) {
        cancelAnimationFrame(this.frame);
        this.frame = 0;
      }
      // a frame held back on purpose says nothing about the device: left out of the slow-device measure
      this.paced = wait > AMBIENT_FRAME_MS;
      this.draw();
      this.paced = false;
    }
    this.ambientFrame = requestAnimationFrame(this.ambientStep);
  };
  /** a flock's way across the view: high above the builds (`lift` higher still), through a point near the middle of the screen, in any direction */
  private flightPath = (lift = 0): FlightPath | null => {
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
  private flowerSpots = (): THREE.Vector3[] => {
    if (this.camera.zoom < 0.7 || this.shown.overview) return [];
    const found: THREE.Vector3[] = [];
    const p = new THREE.Vector3();
    for (const b of this.blocksOfChunks(this.visibleChunks())) {
      if (blockType(b.type)?.shape !== "flowers") continue;
      p.set(b.x, b.y + 0.5, b.z).project(this.camera);
      if (Math.abs(p.x) < 0.85 && Math.abs(p.y) < 0.85 && p.z < 1) found.push(new THREE.Vector3(b.x, b.y + this.drop(b), b.z));
      if (found.length >= 200) break;
    }
    for (let i = found.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [found[i], found[j]] = [found[j]!, found[i]!];
    }
    return found;
  };

  /** a sight at this point can be seen (with a margin for its size) */
  private inSight = (point: THREE.Vector3): boolean => {
    const p = this.sightPoint.copy(point).project(this.camera);
    return Math.abs(p.x) < 1.1 && Math.abs(p.y) < 1.15;
  };
  private readonly sightPoint = new THREE.Vector3();
  private highFlightPath = (): FlightPath | null => this.flightPath(6);
  private ufoPath = (): FlightPath | null => (this.camera.zoom >= 0.5 && !this.shown.overview ? this.flightPath(4) : null);
  /** the height just above the highest block of a column (0 over the sea) */
  private groundTop = (x: number, z: number): number => {
    for (let y = WORLD.maxY; y >= 0; y--) if (this.has(x, y, z)) return y + 1;
    return WATER_Y;
  };
  /** open sea where a ship may sail: beyond the loaded map is the open ocean; inside it, the way keeps clear of land and of piers and boats */
  private seaClear = (x: number, z: number): boolean => {
    const around = this.coast.isKnown(x - 2, z - 2) && this.coast.isKnown(x + 2, z + 2) && this.coast.isKnown(x - 2, z + 2) && this.coast.isKnown(x + 2, z - 2);
    if (this.coast.isKnown(x, z) && !this.coast.isOpenSea(x, z, around ? 2 : 0)) return false;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (this.has(x + dx, 0, z + dz)) return false;
    return !this.kraken.near(x, z);
  };
  /** D229: the way on for a ship that somebody follows: the heading nearest to its own with open sea ahead, in a narrow bay the one with the most of it */
  private seaCourse = (at: THREE.Vector3, heading: number): number => {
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
  private seaLane = (): FlightPath | null => {
    if (this.camera.zoom < 0.45 || this.shown.overview) return null;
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

  // ---------- sounds of places and the letter Easter egg ----------

  /** 0..1 for each place that sounds: how near the middle of the view the nearest one is, and how close the camera has come */
  soundLevels(): Record<Ambient, number> {
    const none = { fountain: 0, construction: 0, traffic: 0 };
    if (this.disposed || this.covered || this.shown.overview) return none;
    // 2026-12-21: quieter overall: a place is heard only with the camera close (zoom) and the view's middle near it (distance), both falling off steeply
    const close = THREE.MathUtils.smoothstep(this.camera.zoom, 0.7, 1.8) ** 1.5;
    if (close <= 0) return none;
    const t = this.controls.target;
    const near = (d: number, reach: number) => Math.max(0, 1 - d / reach) ** 2 * close;
    const FOUNTAIN_REACH = 10;
    let fountain = Infinity;
    for (let rz = Math.floor((t.z - FOUNTAIN_REACH) / REGION); rz <= Math.floor((t.z + FOUNTAIN_REACH) / REGION); rz++)
      for (let rx = Math.floor((t.x - FOUNTAIN_REACH) / REGION); rx <= Math.floor((t.x + FOUNTAIN_REACH) / REGION); rx++)
        for (const b of this.byGroup.get(`fountain|${rx}:${rz}`) ?? []) fountain = Math.min(fountain, Math.hypot(b.x - t.x, b.z - t.z));
    let site = Infinity;
    for (const c of this.machines.sites()) site = Math.min(site, Math.hypot(c.x - t.x, c.z - t.z));
    return { fountain: near(fountain, FOUNTAIN_REACH), construction: near(site, 20), traffic: near(this.life.nearestCar(t.x, t.z), 12) };
  }
  /** 0..1: how well a sound at (x, z) is heard: near the middle of the view and with the camera close (as soundLevels) */
  soundLevelAt(x: number, z: number): number {
    if (this.disposed || this.covered || this.shown.overview || !this.ambientOn) return 0;
    // 2026-12-21: the sound grows as the camera comes close (zoom) to the source (its distance from the middle of the view), and is faint otherwise
    const close = THREE.MathUtils.smoothstep(this.camera.zoom, 0.6, 1.7) ** 1.5;
    const t = this.controls.target;
    return Math.max(0, 1 - Math.hypot(x - t.x, z - t.z) / 20) ** 2 * close;
  }

  /** the letter blocks on the screen (at most 400), for the words typed at them */
  letterCellsInView(): (LetterCell & { rot: number; type: string })[] {
    if (this.shown.overview) return [];
    const out: (LetterCell & { rot: number; type: string })[] = [];
    const p = new THREE.Vector3();
    for (const [group, blocks] of this.byGroup) {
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
  playWord(cells: readonly { x: number; y: number; z: number; rot: number; type: string }[]): void {
    if (this.disposed || !this.interactions.playWord(cells, this.reducedMotion)) return;
    this.startEffects();
  }

  /** the tops of the letter blocks on the screen with nothing on them, for the pigeon; none when the view is too far out */
  private letterPerches = (): Perch[] => {
    if (this.camera.zoom < 0.7 || this.shown.overview) return [];
    const found: Perch[] = [];
    const p = new THREE.Vector3();
    for (const b of this.blocksOfChunks(this.visibleChunks())) {
      const t = blockType(b.type);
      if (t?.shape !== "letter" || this.cells.has(cellKey(b.x, b.y + 1, b.z))) continue;
      const key = cellKey(b.x, b.y, b.z);
      p.set(b.x, b.y + 1, b.z).project(this.camera);
      if (Math.abs(p.x) > 0.8 || Math.abs(p.y) > 0.8 || p.z > 1) continue;
      const perch = perchOf(key, b, t, this.drop(b), Math.random() < 0.5);
      if (perch) found.push(perch);
      if (found.length >= 100) break;
    }
    return found;
  };
  private letterStands = (key: string): boolean => {
    const b = this.cells.get(key);
    return !!b && blockType(b.type)?.shape === "letter";
  };

  /** D165: open sea in the view for the dolphins and the whale: on the screen, no land near, nothing built on the water around */
  private seaPlaces: SeaPlaces = {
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
      for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) if (this.has(x + dx, 0, z + dz)) return false;
      return true;
    },
  };

  /** D230: where the kraken comes up: beside the way of a ship in view, else anywhere in the open sea in view */
  private krakenPlace = (): THREE.Vector3 | null => {
    if (this.camera.zoom < 0.45 || this.shown.overview) return null;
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

  private get canSeeGroundLife(): boolean {
    return this.camera.zoom >= 0.7 && !this.shown.overview && this.ambientOn;
  }

  private readonly wildlifePoint = new THREE.Vector3();
  private readonly wildlifeScreen = new THREE.Vector2();
  private readonly wildlifePlane = new THREE.Plane(UP_Y, -1);
  private bareGround = (x: number, z: number): string | undefined => {
    if (!this.coast.isKnown(x, z)) return;
    const key = cellKey(x, 0, z);
    const ground = this.cells.get(key);
    if (!ground || !animalOn(ground.type) || this.plantedTreeCells.has(key)) return;
    for (let y = 1; y <= WORLD.maxY; y++) if (this.has(x, y, z)) return;
    return ground.type;
  };

  private groundLifeSpots = (): GroundLifeSpot[] => {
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
      const terrain = this.cells.get(cellKey(x, 0, z))?.type;
      if (!terrain || !animalOn(terrain) || byTerrain.has(terrain)) continue;
      const patch = wildlifePatch(x, z, terrain, this.bareGround);
      if (patch) byTerrain.set(terrain, { x, z, terrain, patch });
    }
    return [...byTerrain.values()];
  };

  private groundLifeVisible = ({ x, z }: GroundLifeSpot): boolean => {
    const p = this.wildlifePoint.set(x, 1, z).project(this.camera);
    return Math.abs(p.x) < .92 && Math.abs(p.y) < .9 && Math.abs(p.z) < 1;
  };

  /**
   * 2026-12-23: a first visit builds some twenty shader programs, and drawing with one the graphics driver has not finished stops the page until
   * it has: one after another these stops made a second and a half. So once the sea is on the screen the programs of the blocks are asked for,
   * and the driver builds them side by side while the map is being fetched; the blocks are drawn when they are ready (rebuildable).
   */
  private shaders: "none" | "building" | "ready" = "none";
  private buildShaders(): void {
    if (this.shaders !== "none" || this.disposed) return;
    this.shaders = "building";
    const begin = () => {
      if (this.shaders === "ready") return;
      this.shaders = "ready";
      this.requestRender();
    };
    // a driver that never answers must not keep the blocks hidden
    setTimeout(begin, SHADERS_WAIT_MS);
    const geometry = new THREE.BufferGeometry();
    // the program depends on the material, on which of these three the shape has, and on its mesh being instanced and tinted
    for (const [name, size] of [["position", 3], ["normal", 3], ["uv", 2]] as const) geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(3 * size), size));
    const instanced = (materials: THREE.Material | THREE.Material[], shape = geometry) => {
      const mesh = new THREE.InstancedMesh(shape, materials, 1);
      if (shape === geometry) mesh.setColorAt(0, new THREE.Color(1, 1, 1));
      return mesh;
    };
    const surfaces = (id: string, corners = false) => () => instanced(this.materialsOf(blockType(id)!, false, corners));
    const samples: Array<() => THREE.Object3D> = [
      () => instanced(cubeMaterial()),
      () => instanced(shapeMaterial(false)),
      () => instanced(shapeMaterial(true)),
      () => new THREE.Mesh(geometry, mergedMaterial()),
      () => instanced(tuftMaterial(blockType("grass")!), tuftGeometry()),
      // surfaces with a shader of their own that most views hold
      surfaces("glass_block"),
      surfaces("oak_tree"),
      surfaces("magic_portal"),
      surfaces("lava", true),
      surfaces("magma_rock", true),
      surfaces("rocky_ground", true),
    ];
    const asked: Array<Promise<unknown>> = [];
    // one at a time, so that asking (the surface's picture, the program's text) never stops the page for long either
    const next = () => {
      if (this.disposed) return;
      const sample = samples.shift();
      if (!sample) {
        geometry.dispose();
        void Promise.all(asked).then(begin, begin);
        return;
      }
      try {
        asked.push(this.renderer.compileAsync(sample(), this.camera, this.scene));
      } catch {
        // drawn without: the block's first frame builds it
      }
      setTimeout(next, 0);
    };
    setTimeout(next, 0);
  }

  /** the chunks whose meshes are built since the last frame begin to appear; true while something is still appearing */
  private grow(real: boolean, columns: boolean): boolean {
    let waiting: Set<string> | null = null;
    // the edges matter only where they are on the screen; looked at again when the view or the loaded ground changed
    const c = this.camera;
    const seen = `${c.position.x},${c.position.y},${c.position.z},${c.zoom},${c.right},${this.knownVersion}`;
    if (seen !== this.edgesSeen && this.quality === "beautiful" && !this.reducedMotion) {
      this.edgesSeen = seen;
      const near = chunksWithin([...this.corners(1), ...this.corners(WORLD.maxY)], STRAY);
      this.growth.look(growClock(), near.some(([cx, cz]) => !this.knownChunks.has(chunkKey(cx, cz))));
    }
    return this.growth.step(growClock(), (cx, cz) => {
      const region = `${Math.floor((cx * WORLD.chunk) / REGION)}:${Math.floor((cz * WORLD.chunk) / REGION)}`;
      if (columns && this.overviewDirty.has(region)) return false;
      if (!real) return true;
      waiting ??= new Set([...this.dirty].map((group) => group.slice(group.indexOf("|") + 1)));
      return !waiting.has(region);
    });
  }

  private draw(): void {
    this.groundLife.group.visible = this.canSeeGroundLife;
    // grass tufts are below a pixel when zoomed far out: not drawn there (one draw call per region and kind of grass saved)
    const tufts = this.camera.zoom >= TUFT_ZOOM;
    if (tufts !== this.tuftsShown) {
      this.tuftsShown = tufts;
      for (const mesh of this.tufts.values()) mesh.visible = tufts;
    }
    const light = (this.renderer.domElement.height / VIEW_HEIGHT) * this.camera.zoom <= LIGHT_PIXELS;
    if (light !== this.lightForms) this.showLight(light);
    if (this.labelsDirty) {
      this.labelsDirty = false;
      const places = [...this.boards].map((b) => ({ id: b.id, x: b.x, y: b.y, z: b.z, rot: b.rot, drop: this.drop(b) }));
      this.signLabels.set(places, this.signTexts, this.controls.target);
    }
    this.coast.center(this.controls.target.x, this.controls.target.z);
    const coast = this.coast.update();
    // the shallows of new ground are painted chunk by chunk over a few frames: shown together, so no squares run over the sea (and the picture
    // goes to the graphics card once, not every frame); a moved window must be shown at once
    if (coast.changed && !this.coastHeld) this.coastHeld = performance.now();
    const window = `${this.coast.x},${this.coast.z},${this.coast.farDataX},${this.coast.farDataZ}`;
    if (this.coastHeld && (!coast.pending || window !== this.coastWindow || performance.now() - this.coastHeld > COAST_HELD_MS)) {
      this.coastHeld = 0;
      this.coastWindow = window;
      this.waterLook.updateOrigin();
      this.waterLook.texture.needsUpdate = true;
    }
    if (coast.pending) this.requestRender();
    // the far view (overview.ts): below OVERVIEW_ZOOM_OUT the regions' columns are kept, above OVERVIEW_ZOOM the real meshes; in
    // between both, the real blocks dissolving into the columns as the view goes out. A view not wanted is not rebuilt (its queue waits).
    const zoom = this.camera.zoom;
    const wantOverview = zoom < OVERVIEW_ZOOM_OUT;
    const wantReal = zoom > OVERVIEW_ZOOM;
    this.overviewOn = wantOverview;
    const rebuildable = this.shaders === "ready";
    const overviewWork = rebuildable && wantOverview && this.overviewDirty.size > 0;
    if (overviewWork) this.rebuildOverview();
    if (wantReal) this.dropFlatEdits();
    const realWork = rebuildable && wantReal && this.dirty.size > 0;
    const heavy = realWork || overviewWork;
    if (realWork) {
      const t0 = performance.now();
      const queue = [...this.dirty];
      // a loaded area dirties many meshes at once: rebuilt in slices, nearest the view first, so a weak device keeps drawing frames
      // instead of freezing for the whole area (its last few meshes too); an edit (a few meshes) is rebuilt whole in its frame
      const sliced = this.slicing || queue.length > REBUILD_AT_ONCE;
      if (sliced) {
        const cx = this.controls.target.x / REGION - 0.5;
        const cz = this.controls.target.z / REGION - 0.5;
        const away = new Map(
          queue.map((group) => {
            const [rx = 0, rz = 0] = group.slice(group.indexOf("|") + 1).split(":").map(Number);
            return [group, (rx - cx) ** 2 + (rz - cz) ** 2];
          }),
        );
        queue.sort((a, b) => away.get(a)! - away.get(b)!);
      }
      for (const group of queue) {
        this.rebuild(group);
        this.dirty.delete(group);
        if (sliced && performance.now() - t0 > REBUILD_BUDGET_MS) break;
      }
      // the region cube meshes whose type groups changed, once each (a region's types may all have changed in this slice)
      for (const region of this.cubesDirty) this.rebuildCubes(region);
      this.cubesDirty.clear();
      for (const region of this.mergedDirty) this.rebuildMerged(region);
      this.mergedDirty.clear();
      this.slicing = sliced && this.dirty.size > 0;
      if (this.slicing) this.requestRender();
      this.lastRebuildMs = performance.now() - t0;
      this.perf.rebuilds++;
      this.perf.rebuildMax = Math.max(this.perf.rebuildMax, this.lastRebuildMs);
    }
    // a view that moves slower than about 20 frames a second on this device, in two measuring windows in a row (48 frames while the view,
    // the birds or the sea move, frames that rebuilt the map left out): first fewer pixels in either look (a sharp screen at full
    // resolution is often what is slow), then the beautiful look falls back to the simple one (D145, D161)
    const now = performance.now();
    const gap = now - this.lastFrame;
    const measured = this.lastFrame > 0 && !this.lastHeavy && !this.paced && gap < 250;
    if (measured) keepLast(this.perf.gaps, gap);
    if (measured && (this.quality === "beautiful" || this.renderer.getPixelRatio() > 1)) {
      this.frameGaps.push(gap);
      if (this.frameGaps.length >= 24) {
        const sorted = [...this.frameGaps].sort((a, b) => a - b);
        this.frameGaps = [];
        this.slowWindows = sorted[12]! > 50 ? this.slowWindows + 1 : 0;
        if (this.slowWindows >= 2) {
          this.slowWindows = 0;
          this.perf.slowSteps++;
          if (this.renderer.getPixelRatio() > 1) {
            this.renderer.setPixelRatio(1);
            this.resize();
          } else this.onSlow?.();
        }
      }
    }
    this.lastFrame = now;
    this.lastHeavy = heavy;
    // a view leaves only once the other is complete; the real blocks dissolve into the columns across the band (overview.ts)
    const { real, columns, fade } = chooseViews(zoom, this.views, { real: this.dirty.size > 0, overview: this.overviewDirty.size > 0 });
    const swapped = real !== this.shown.real || columns !== this.shown.overview;
    if (swapped) this.showViews(real, columns);
    worldFade.value = fade;
    const settled = (!wantOverview || this.overviewDirty.size === 0) && (!wantReal || this.dirty.size === 0);
    // while a loaded area is still being rebuilt in slices the sun's shadows wait for the last slice (one shadow pass, not one per slice)
    const growing = this.grow(wantReal, wantOverview);
    const rising = growing && (this.growth.waiting || this.growth.rising(growClock()));
    // blocks that are appearing throw no shadows yet: the shadows are drawn once they stand (or every two seconds of a long loading)
    const shadows = this.shadowDirty || swapped || (heavy && settled) || (this.wasGrowing && !growing) || (this.wasRising && !rising);
    if (!this.wasRising) this.shadowsHeld = now;
    this.wasGrowing = growing;
    this.wasRising = rising;
    const hold = rising && now - this.shadowsHeld < SHADOWS_HELD_MS;
    if (!hold) this.shadowsHeld = now;
    this.renderer.shadowMap.needsUpdate = shadows && !hold;
    this.shadowDirty = shadows && hold;
    if (growing) this.requestRender();
    this.frames++;
    const r0 = performance.now();
    if (this.walkers.group.visible) {
      this.walkers.sync(this.online, this.blockAt, this.costumes, this.residents);
      this.walkers.turnLetters(this.controls.getAzimuthalAngle());
    }
    this.clipMaterials();
    this.drops.scale((this.renderer.domElement.height * this.camera.zoom) / (this.camera.top - this.camera.bottom));
    this.renderer.render(this.scene, this.camera);
    keepLast(this.perf.renders, performance.now() - r0);
    // the first frame (the sea) is out
    if (this.shaders === "none") this.buildShaders();
  }

  private onDragStart = (): void => {
    this.dragging = true;
    this.dragMoved = false;
  };
  private onDragEnd = (): void => {
    this.dragging = false;
    if (!this.dragMoved) return;
    this.dragMoved = false;
    if (this.quality === "beautiful") this.placeSun();
    this.requestRender();
    // the preview comes back under the pointer where the view stopped
    if (this.lastPointer) this.hoverAt(this.lastPointer);
  };

  private onControls = (): void => {
    if (this.dragging && !this.dragMoved) {
      this.dragMoved = true;
      this.events.onHover(null);
    }
    // the water follows the camera in whole tiles, so its ripples stay put
    const t = this.controls.target;
    this.water.position.x = Math.round(t.x / 10) * 10;
    this.water.position.z = Math.round(t.z / 10) * 10;
    this.updateAtmosphere();
    if (this.quality === "beautiful") this.placeSun();
    this.requestRender();
    this.events.onView();
  };

  private updateAtmosphere(): void {
    const polar = this.controls.getPolarAngle();
    this.waterLook.setViewAngle(polar);
    // the ground one CSS pixel covers (a phone's denser screen must not count as a closer view)
    const cssHeight = Math.max(1, this.renderer.domElement.clientHeight);
    this.waterLook.setFootprint((this.camera.top - this.camera.bottom) / this.camera.zoom / cssHeight / Math.max(0.34, Math.cos(polar)));
    if (this.scene.fog instanceof THREE.Fog)
      groundHaze(this.scene.fog, this.camera.position.distanceTo(this.controls.target), polar, this.camera.top / this.camera.zoom);
  }

  private resize(): void {
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h, false);
    const aspect = w / h;
    const half = VIEW_HEIGHT / 2;
    this.camera.left = -half * aspect;
    this.camera.right = half * aspect;
    this.camera.top = half;
    this.camera.bottom = -half;
    this.camera.updateProjectionMatrix();
    this.updateAtmosphere();
    if (this.quality === "beautiful") this.placeSun();
    this.requestRender();
    this.events.onView();
  }

  private onPointerMove = (e: PointerEvent): void => {
    // a finger has no hover: it leaves no pointer behind (a finger's pan would otherwise name the block under it where it lifted);
    // a tap still goes through onClick
    if (e.pointerType === "touch") {
      this.lastPointer = null;
      return;
    }
    this.lastPointer = { x: e.clientX, y: e.clientY };
    if (this.hoverFrame) return;
    this.hoverFrame = requestAnimationFrame(() => {
      this.hoverFrame = 0;
      if (!this.lastPointer || this.dragMoved) return;
      this.hoverAt(this.lastPointer);
    });
  };
  private onPointerDown = (e: PointerEvent): void => {
    if (e.pointerType === "touch") this.lastPointer = null;
    // only the main button clicks; the others turn and move the view
    this.down = e.pointerType === "mouse" && e.button !== 0 ? null : { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId, touch: e.pointerType !== "mouse" };
  };
  private onPointerUp = (e: PointerEvent): void => {
    const d = this.down;
    this.down = null;
    // a click, not a drag: the pointer stayed within a few pixels and was not held long
    if (!d || d.id !== e.pointerId || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6 || performance.now() - d.t > 700) return;
    const hit = this.pick(e.clientX, e.clientY);
    // TG_014: one's own letter in front of whatever else the click hits is picked up
    if (this.events.onLetter && this.ownDrops.size) {
      const letter = this.drops.pick(this.raycaster.ray);
      if (letter !== null) {
        this.events.onLetter(letter);
        return;
      }
    }
    const tree = this.pickHomeTree(hit);
    if (tree) {
      this.events.onClick(hit, d.touch, tree);
      return;
    }
    if (this.events.canGreet?.() && this.ambientOn) {
      const ray = this.raycaster.ray;
      const limit = hit?.kind === "block" ? ray.origin.distanceTo(new THREE.Vector3(hit.block.x, hit.block.y + 0.5, hit.block.z)) + 0.25 : Infinity;
      if (this.walkers.greet(ray, limit, this.events.onGreet)) return;
      if (this.life.honk(ray, limit)) {
        this.events.onHonk?.();
        return;
      }
      // 2026-12-21: the flock, the balloon or airship, the ship, the saucer and the kraken answer a click (the sound comes with them, at their distance)
      const sight = this.birds.poke(ray, limit) ? "birds" : this.airship.poke(ray, limit) ? this.airship.kind : this.ship.poke(ray, limit) ? "ship" : this.ufo.poke(ray, limit) ? "ufo" : this.kraken.poke(ray, limit) ? "kraken" : null;
      if (sight) {
        explorer.click(sight);
        return;
      }
    }
    this.events.onClick(hit, d.touch);
  };
  private onPointerLeave = (e: PointerEvent): void => {
    this.lastPointer = null;
    // a finger "leaves" right after every tap: that must not take away what the tap has just shown
    if (e.pointerType !== "touch") this.events.onHover(null);
  };
  private onContextMenu = (e: Event): void => e.preventDefault();

  /** frees the GPU and the listeners; shared geometries and materials go with the page */
  dispose(): void {
    this.disposed = true;
    if (this.flashTimer) clearTimeout(this.flashTimer);
    if (this.machineTimer) clearTimeout(this.machineTimer);
    this.machines.dispose();
    this.setTower(null);
    this.homeLife.dispose();
    this.clearRecapMarks();
    if (this.fxFrame) cancelAnimationFrame(this.fxFrame);
    this.setWrongBlocks([]);
    this.interactions.dispose();
    for (const { box } of this.flashes) (box.material as THREE.Material).dispose();
    this.flashes = [];
    this.mark(null);
    cancelAnimationFrame(this.frame);
    cancelAnimationFrame(this.hoverFrame);
    this.observer.disconnect();
    const el = this.renderer.domElement;
    el.removeEventListener("pointermove", this.onPointerMove);
    el.removeEventListener("pointerdown", this.onPointerDown);
    el.removeEventListener("pointerup", this.onPointerUp);
    el.removeEventListener("pointerleave", this.onPointerLeave);
    el.removeEventListener("contextmenu", this.onContextMenu);
    this.controls.removeEventListener("change", this.onControls);
    this.controls.removeEventListener("start", this.onDragStart);
    this.controls.removeEventListener("end", this.onDragEnd);
    this.controls.dispose();
    cancelAnimationFrame(this.ambientFrame);
    for (const kind of ["pointermove", "pointerdown", "keydown", "wheel"] as const) window.removeEventListener(kind, this.wake);
    document.removeEventListener("visibilitychange", this.wake);
    this.growth.dispose();
    for (const { mesh } of this.meshes.values()) mesh.dispose();
    this.meshes.clear();
    for (const mesh of this.tufts.values()) mesh.dispose();
    this.tufts.clear();
    for (const mesh of this.parts.values()) mesh.dispose();
    for (const { mesh } of this.cubeMeshes.values()) mesh.dispose();
    this.cubeMeshes.clear();
    for (const mesh of this.mergedMeshes.values()) mesh.geometry.dispose();
    this.mergedMeshes.clear();
    this.pieces.clear();
    for (const mesh of this.overview.values()) disposeOverview(mesh);
    this.overview.clear();
    this.parts.clear();
    this.birds.dispose();
    this.airship.dispose();
    this.ship.dispose();
    this.ufo.dispose();
    this.kraken.dispose();
    this.walkers.dispose();
    this.drops.dispose();
    cancelAnimationFrame(this.dropFrame);
    this.seaLife.dispose();
    this.signLabels.dispose();
    this.butterflies.dispose();
    this.groundLife.dispose();
    this.pigeon.dispose();
    this.life.dispose();
    disposeAmbient();
    disposeSky();
    this.setPlanGhost(null);
    this.setPlanGhost(null, "community");
    this.setPlotOutlines([]);
    this.setTrees([]);
    this.setPlaques([]);
    this.setTreeSpots([]);
    this.spotRing?.dispose();
    disposeTreeShapes();
    this.planDepth.dispose();
    this.planMarkGeometry?.dispose();
    this.planMarkMaterial?.dispose();
    for (const mats of this.ghostMaterials.values()) for (const m of mats) m.dispose();
    for (const mats of this.planGhostMaterials.values()) for (const m of mats) m.dispose();
    if (this.destroyMesh) {
      this.destroyMesh.geometry.dispose();
      (this.destroyMesh.material as THREE.Material).dispose();
    }
    this.ghostLine.geometry.dispose();
    (this.ghostLine.material as THREE.Material).dispose();
    this.water.geometry.dispose();
    (this.water.material as THREE.Material).dispose();
    this.waterMap.dispose();
    this.waterLook.texture.dispose();
    this.waterLook.farTexture.dispose();
    disposeShapes();
    disposeTextures();
    this.renderer.dispose();
    el.remove();
  }
}

/** the name of the graphics card as the browser reports it (masked by some browsers; empty when unknown) */
function gpuName(gl: WebGLRenderingContext | WebGL2RenderingContext): string {
  try {
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    return String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? "");
  } catch {
    return "";
  }
}

const sameCodes = (a?: readonly number[], b?: readonly number[]): boolean =>
  a === b || (!!a && !!b && a.length === b.length && a.every((v, i) => v === b[i]));
