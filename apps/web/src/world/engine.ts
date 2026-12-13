import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { blockType, cellKey, chunkKey, chunkOf, FLOOR_HEIGHT, restsOnFloor, slotOf, slotsClash, wallBehind, WORLD, type BlockType } from "@typeguru/core";
import { cornerGeometry, disposeShapes, shapeGeometry } from "./shapes";
import { cornerOf, turnsCorners, type Corner } from "./corners";
import { disposeTextures, faceMaterial, setSurfaceDetail, waterTexture } from "./textures";
import { Birds, disposeAmbient, hasTufts, landShade, tuftAt, tuftGeometry, tuftMaterial, type FlightPath } from "./ambient";
import { CoastMask, isCoastLand } from "./coast";
import { coastalWater } from "./water";
import { SeaLife, type SeaPlaces } from "./sealife";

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

export interface Ghost {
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
  onHover(h: Hover, at?: { x: number; y: number }): void;
  onClick(h: Hover, touch: boolean): void;
  onView(): void;
}

const WATER_Y = 0.85;
/** the sea quad, in cells: wider than the farthest view (D165: the dark far sea made its edge show at the widest zoom) */
const WATER_SIZE = 2400;
const UP_Y = new THREE.Vector3(0, 1, 0);
const VIEW_HEIGHT = 30;
const MAX_CHUNKS_SIDE = 20;
/** grass tufts are drawn from this zoom in */
const TUFT_ZOOM = 0.45;
const TONES = { ok: 0x47d16c, bad: 0xff5a4f, destroy: 0xff3b30 } as const;
const SKY = 0xa9dcf2;
const SUN_DISTANCE = 120;
/** half the side of the sun's shadow area at zoom 1 (it shrinks as the camera zooms in: sharper shadows near) */
const SHADOW_HALF = 48;
/** cells the sun's shadow area moves by (see placeSun) */
const SHADOW_STEP = 8;
/** cells per side of a mesh region (4×4 chunks) */
const REGION = 64;
const SIDES = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const;
const RING = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const;
/** D161: the birds and the sea stop after this long without input */
const IDLE_MS = 90_000;
/** D161: the shortest time between two frames of the birds and the sea (about 30 a second) */
const AMBIENT_FRAME_MS = 31;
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
  private readonly meshes = new Map<string, { mesh: THREE.InstancedMesh; ids: number[]; tall: boolean }>();
  /** D162: roof pieces and stairs drawn as corners, one mesh per region, type and corner form (`group|form`) */
  private readonly parts = new Map<string, THREE.InstancedMesh>();
  /** D161: tufts of grass on the open tops of grass, one mesh per mesh region of a kind of grass */
  private readonly tufts = new Map<string, THREE.InstancedMesh>();
  private tuftsShown = true;
  private readonly birds = new Birds();
  private readonly seaLife = new SeaLife(WATER_Y);
  private ambientFrame = 0;
  private ambientLast = 0;
  private ambientTime = 0;
  private lastInput = performance.now();
  private readonly reducedMotion = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  private readonly dirty = new Set<string>();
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
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.domElement.className = "world-canvas";
    host.appendChild(this.renderer.domElement);

    this.scene.background = new THREE.Color(SKY);
    // a haze towards the horizon: the far sea melts into the sky (costs nothing per pixel worth noting)
    this.scene.fog = new THREE.Fog(SKY, 470, 900);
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
    this.seaLife.group.visible = false;
    this.scene.add(this.seaLife.group);

    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 2000);
    this.camera.position.set(60, 80, 60);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 1, 0);
    this.controls.enableDamping = false;
    this.controls.screenSpacePanning = false;
    this.controls.minZoom = 0.2;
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
  /** meshes in the scene (one per block type and region) */
  get meshCount(): number {
    return this.meshes.size;
  }
  /** instances drawn after hiding the blocks enclosed on all sides */
  get drawnCount(): number {
    let n = 0;
    for (const { mesh } of this.meshes.values()) n += mesh.count;
    return n;
  }

  /** a block type and a region of REGION×REGION cells: the unit of a mesh, so the camera skips regions out of view */
  private groupOf(b: { x: number; z: number; type: string }): string {
    return `${b.type}|${Math.floor(b.x / REGION)}:${Math.floor(b.z / REGION)}`;
  }
  /** neighbours may become hidden or visible: their meshes are rebuilt too */
  private touch(b: Block): void {
    this.dirty.add(this.groupOf(b));
    for (const [dx, dy, dz] of SIDES) for (const n of this.occupants(cellKey(b.x + dx, b.y + dy, b.z + dz))) this.dirty.add(this.groupOf(n));
    for (const [dx, dz] of RING) for (const n of this.occupants(cellKey(b.x + dx, b.y - 1, b.z + dz))) this.dirty.add(this.groupOf(n));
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
    this.touch(b);
    this.requestRender();
  }

  /** a shown block takes another id (an own build the server confirmed): same place, type and turn, so no mesh changes */
  rekey(from: number, to: number): boolean {
    const b = this.byId.get(from);
    if (!b || this.byId.has(to)) return false;
    this.byId.delete(from);
    b.id = to;
    this.byId.set(to, b);
    const entry = this.meshes.get(this.groupOf(b));
    const i = entry ? entry.ids.indexOf(from) : -1;
    if (i >= 0) entry!.ids[i] = to;
    return true;
  }

  /** every block of a chunk (to replace it with a newer snapshot or to forget it) */
  blocksInChunk(cx: number, cz: number): Block[] {
    return [...(this.byChunk.get(chunkKey(cx, cz)) ?? [])];
  }

  setChunkKnown(cx: number, cz: number, known: boolean): void {
    this.coast.setKnown(cx, cz, known);
    this.requestRender();
  }

  private materialsOf(t: BlockType): THREE.Material[] {
    return t.faces.map((f) => faceMaterial(f));
  }

  /** a block closed on all six sides by solid cubes is never seen (the bottom of the ground level faces the sea floor) */
  private hidden(b: Block): boolean {
    for (const [dx, dy, dz] of SIDES) {
      if (dy === -1 && b.y === 0) continue;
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
    const shown = t && set ? [...set].filter((b) => !this.hidden(b)) : [];
    if (t && hasTufts(t)) this.rebuildTufts(group, t, shown);
    // D162: roof pieces and stairs at a corner are drawn by their own corner meshes
    const forms = new Map<string, Block[]>();
    let plain = shown;
    if (t && turnsCorners(t.id)) {
      plain = [];
      for (const b of shown) {
        const c = cornerOf(b, this.blockAt);
        if (!c) plain.push(b);
        else {
          const key = `${c.kind}:${c.side}`;
          forms.set(key, [...(forms.get(key) ?? []), b]);
        }
      }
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
      if (mesh && mesh.instanceMatrix.count < blocks.length) {
        this.scene.remove(mesh);
        mesh.dispose();
        mesh = undefined;
      }
      if (!mesh) {
        const [kind, side] = form.split(":") as [Corner["kind"], string];
        mesh = new THREE.InstancedMesh(cornerGeometry(t!, kind, Number(side) as 1 | -1), this.materialsOf(t!), Math.max(8, 2 ** Math.ceil(Math.log2(blocks.length * 1.25))));
        this.parts.set(key, mesh);
        this.scene.add(mesh);
      }
      this.fill(mesh, blocks, t!);
    }
    if (!t || shown.length === 0) {
      if (entry) {
        this.scene.remove(entry.mesh);
        entry.mesh.dispose();
        this.meshes.delete(group);
      }
      if (set && set.size === 0) this.byGroup.delete(group);
      return;
    }
    if (!entry || entry.mesh.instanceMatrix.count < plain.length) {
      if (entry) {
        this.scene.remove(entry.mesh);
        entry.mesh.dispose();
      }
      const capacity = Math.max(8, 2 ** Math.ceil(Math.log2(plain.length * 1.25)));
      const mesh = new THREE.InstancedMesh(shapeGeometry(t), this.materialsOf(t), capacity);
      entry = { mesh, ids: [], tall: false };
      this.meshes.set(group, entry);
      this.scene.add(mesh);
    }
    entry.ids = plain.map((b) => b.id);
    entry.tall = this.fill(entry.mesh, plain, t);
  }

  /** D162: street furniture on a road, a pavement or a floor is drawn resting on its top, in the cell below its own */
  private drop(b: { x: number; y: number; z: number; type: string }): number {
    return restsOnFloor(b.type, this.cells.get(cellKey(b.x, b.y - 1, b.z))?.type) ? FLOOR_HEIGHT - 1 : 0;
  }

  /** places the instances of a mesh and shades them; true when one stands above the ground level (it casts a shadow) */
  private fill(mesh: THREE.InstancedMesh, blocks: Block[], t: BlockType): boolean {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const scale = new THREE.Vector3(1, 1, 1);
    const p = new THREE.Vector3();
    blocks.forEach((b, i) => {
      q.setFromAxisAngle(up, (b.rot * Math.PI) / 2);
      m.compose(p.set(b.x, b.y + this.drop(b), b.z), q, scale);
      mesh.setMatrixAt(i, m);
    });
    // soft contact darkening: a block with others close above it gets less sky (cheap, computed only when its region changes)
    const tint = new THREE.Color();
    const land = t.cat === "terrain";
    blocks.forEach((b, i) => {
      let near = this.has(b.x, b.y + 1, b.z) ? 2 : 0;
      for (const [dx, dz] of RING) if (this.has(b.x + dx, b.y + 1, b.z + dz)) near++;
      // D161: land in soft patches of lighter and darker colour
      const k = (1 - Math.min(0.32, near * 0.045)) * (land ? landShade(b.x, b.z) : 1);
      mesh.setColorAt(i, tint.setRGB(k, k, k));
    });
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    // the ground level casts no useful shadow (only onto the sea): its meshes skip the shadow pass, the most numerous blocks
    const tall = blocks.some((b) => b.y >= 1);
    mesh.receiveShadow = this.quality === "beautiful";
    mesh.castShadow = tall && this.quality === "beautiful";
    mesh.count = blocks.length;
    mesh.instanceMatrix.needsUpdate = true;
    // bounds of this region's instances: the renderer leaves out regions the camera does not see
    mesh.computeBoundingSphere();
    return tall;
  }

  /** D161: a tuft on about half the open tops of a kind of grass in a region (none under a block or a plant) */
  private rebuildTufts(group: string, t: BlockType, shown: Block[]): void {
    const spots: Array<{ b: Block; at: ReturnType<typeof tuftAt> }> = [];
    for (const b of shown) {
      if (this.has(b.x, b.y + 1, b.z)) continue;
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
    this.reservedLine = new THREE.LineSegments(geometry, new THREE.LineDashedMaterial({ color: 0xff7a3d, dashSize: 0.45, gapSize: 0.3 }));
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

  /** whether a column is a monument's land */
  isReserved(x: number, z: number): boolean {
    return this.reservedCells.has(`${x},${z}`);
  }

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
      let mats = this.ghostMaterials.get(t.id);
      if (!mats) {
        mats = this.materialsOf(t).map((m) => {
          const c = m.clone();
          c.transparent = true;
          c.opacity = 0.62;
          c.depthWrite = false;
          return c;
        });
        this.ghostMaterials.set(t.id, mats);
      }
      // D162: a roof piece or stairs shows the corner it would make
      const corner = turnsCorners(t.id) ? cornerOf({ x: g.x, y: g.y, z: g.z, type: t.id, rot: g.rot }, this.blockAt) : null;
      this.ghostMesh = new THREE.Mesh(corner ? cornerGeometry(t, corner.kind, corner.side) : shapeGeometry(t), mats);
      this.ghost.add(this.ghostMesh);
    } else if (g.tone === "destroy") {
      this.destroyMesh ??= new THREE.Mesh(new THREE.BoxGeometry(1.03, 1.03, 1.03).translate(0, 0.5, 0), new THREE.MeshBasicMaterial({ color: TONES.destroy, transparent: true, opacity: 0.28, depthWrite: false }));
      this.ghost.add(this.destroyMesh);
    }
    this.requestRender();
  }

  // ---------- graphics quality (D130) ----------

  setQuality(q: "beautiful" | "simple"): void {
    if (this.quality === q) return;
    this.quality = q;
    const on = q === "beautiful";
    this.renderer.shadowMap.enabled = on;
    // with shadows the light is split differently: less sky, a stronger warm sun, and a tone curve that keeps colours rich
    // without burning the bright surfaces (otherwise the shade would be as white as the sunlit ground)
    this.renderer.toneMapping = on ? THREE.NeutralToneMapping : THREE.NoToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.sky.intensity = on ? 1.25 : 2.1;
    this.sky.groundColor.setHex(on ? 0x6f8a78 : 0x7f9a86);
    this.sun.intensity = on ? 2.9 : 2.2;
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
    // D161: the birds and the sea move in this look only
    this.birds.group.visible = on;
    this.seaLife.group.visible = on;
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
    const sx = Math.round(t.x / SHADOW_STEP) * SHADOW_STEP;
    const sz = Math.round(t.z / SHADOW_STEP) * SHADOW_STEP;
    const want = Math.min(220, SHADOW_HALF / Math.max(0.3, this.camera.zoom) * Math.max(1, this.camera.right / (VIEW_HEIGHT / 2)));
    const half = Math.ceil(want / (2 * SHADOW_STEP)) * 2 * SHADOW_STEP + SHADOW_STEP;
    const area = `${sx},${sz},${half}`;
    if (area === this.shadowArea) return;
    this.shadowArea = area;
    this.shadowDirty = true;
    this.sun.target.position.set(sx, 0, sz);
    this.sun.position.set(sx + 0.55 * SUN_DISTANCE, SUN_DISTANCE, sz + 0.35 * SUN_DISTANCE);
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

  /** the chunks the camera can see, with one chunk of margin, at most MAX_CHUNKS_SIDE per side around the centre */
  visibleChunks(): Array<[number, number]> {
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -1);
    const hit = new THREE.Vector3();
    let x0 = Infinity;
    let x1 = -Infinity;
    let z0 = Infinity;
    let z1 = -Infinity;
    for (const [nx, ny] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]] as const) {
      this.raycaster.setFromCamera(new THREE.Vector2(nx, ny), this.camera);
      if (this.raycaster.ray.intersectPlane(plane, hit)) {
        x0 = Math.min(x0, hit.x);
        x1 = Math.max(x1, hit.x);
        z0 = Math.min(z0, hit.z);
        z1 = Math.max(z1, hit.z);
      }
    }
    const t = this.controls.target;
    const half = (MAX_CHUNKS_SIDE / 2) * WORLD.chunk;
    const cx0 = chunkOf(Math.max(x0, t.x - half)) - 1;
    const cx1 = chunkOf(Math.min(x1, t.x + half)) + 1;
    const cz0 = chunkOf(Math.max(z0, t.z - half)) - 1;
    const cz1 = chunkOf(Math.min(z1, t.z + half)) + 1;
    const out: Array<[number, number]> = [];
    for (let cx = cx0; cx <= cx1; cx++) for (let cz = cz0; cz <= cz1; cz++) out.push([cx, cz]);
    const tcx = chunkOf(t.x);
    const tcz = chunkOf(t.z);
    return out.sort((a, b) => Math.hypot(a[0] - tcx, a[1] - tcz) - Math.hypot(b[0] - tcx, b[1] - tcz));
  }

  // ---------- picking ----------

  /** the first block along the ray through a screen point, else the water cell under it */
  pick(clientX: number, clientY: number): Hover {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.raycaster.setFromCamera(new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1), this.camera);
    const o = this.raycaster.ray.origin;
    const d = this.raycaster.ray.direction;
    const top = 64;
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
    let j = Math.min(63, Math.floor(py));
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
      const b = this.cells.get(cellKey(i, j, k));
      const next = Math.min(tx, ty, tz);
      if (b) {
        // a low block is hit only by its own height: a ray passing over a road or flowers goes on to the cell behind it
        // D162: street furniture resting on a pavement is drawn in the cell below: in its own cell only its top is left
        const h = this.drop(b) ? 1 + this.drop(b) : (PICK_HEIGHT[blockType(b.type)?.shape ?? "cube"] ?? 1);
        if (h >= 1) return { kind: "block", block: b, normal };
        const yIn = o.y + d.y * tIn - j;
        if (Math.min(yIn, o.y + d.y * next - j) <= h) return { kind: "block", block: b, normal: yIn > h ? [0, 1, 0] : normal };
        const resting = this.cells.get(cellKey(i, j + 1, k));
        if (resting && this.drop(resting)) return { kind: "block", block: resting, normal };
      } else {
        // D154: wall decor is hit only near its wall, so a ray past it reaches the other wall of an inner corner
        for (const p of this.decor.get(cellKey(i, j, k)) ?? []) {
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
    cam.lookAt(0, 0.45, 0);
    const url = this.snapshot(scene, cam, target, size, size);
    this.iconCache.set(typeId, url);
    return url;
  }

  /** renders a scene off screen into a PNG data URL (transparent background) */
  private snapshot(scene: THREE.Scene, cam: THREE.Camera, target: THREE.WebGLRenderTarget, width: number, height: number): string {
    this.renderer.setRenderTarget(target);
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.clear();
    this.renderer.render(scene, cam);
    const pixels = new Uint8Array(width * height * 4);
    this.renderer.readRenderTargetPixels(target, 0, 0, width, height, pixels);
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
      const key = c ? `${b.type}|${c.kind}:${c.side}` : b.type;
      const list = byType.get(key);
      if (list) list.push(b);
      else byType.set(key, [b]);
    }
    const box = new THREE.Box3();
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const one = new THREE.Vector3(1, 1, 1);
    const p = new THREE.Vector3();
    const meshes: THREE.InstancedMesh[] = [];
    for (const [key, list] of byType) {
      const [type, form] = key.split("|") as [string, string | undefined];
      const t = blockType(type);
      if (!t) continue;
      const [kind, side] = (form ?? "").split(":") as [Corner["kind"], string];
      const mesh = new THREE.InstancedMesh(form ? cornerGeometry(t, kind, Number(side) as 1 | -1) : shapeGeometry(t), this.materialsOf(t), list.length);
      list.forEach((b, i) => {
        mesh.setMatrixAt(i, m.compose(p.set(b.x, b.y, b.z), q.setFromAxisAngle(up, (b.rot * Math.PI) / 2), one));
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

  requestRender = (): void => {
    if (this.frame || this.disposed) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.draw();
    });
  };

  // ---------- D161: the birds and the sea ----------

  /** the birds and the sea move only in the beautiful look, in a visible tab, while somebody used the page lately, without reduced motion */
  private get ambientOn(): boolean {
    return this.quality === "beautiful" && !this.reducedMotion && !this.disposed && document.visibilityState === "visible" && performance.now() - this.lastInput < IDLE_MS;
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
    if (now - this.ambientLast >= AMBIENT_FRAME_MS) {
      const dt = Math.min(0.1, (now - this.ambientLast) / 1000);
      this.ambientLast = now;
      const t = (this.ambientTime += dt);
      this.waterMap.offset.set(t * 0.012, Math.sin(t * 0.35) * 0.008);
      this.waterLook.setTime(t);
      this.birds.update(dt, t, this.flightPath);
      this.seaLife.update(dt, this.seaPlaces);
      if (this.frame) {
        cancelAnimationFrame(this.frame);
        this.frame = 0;
      }
      this.draw();
    }
    this.ambientFrame = requestAnimationFrame(this.ambientStep);
  };
  /** a flock's way across the view: high above the builds, through a point near the middle of the screen, in any direction */
  private flightPath = (): FlightPath | null => {
    const h = 16 + Math.random() * 8;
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

  private draw(): void {
    // grass tufts are below a pixel when zoomed far out: not drawn there (one draw call per region and kind of grass saved)
    const tufts = this.camera.zoom >= TUFT_ZOOM;
    if (tufts !== this.tuftsShown) {
      this.tuftsShown = tufts;
      for (const mesh of this.tufts.values()) mesh.visible = tufts;
    }
    this.coast.center(this.controls.target.x, this.controls.target.z);
    const coast = this.coast.update();
    if (coast.changed) {
      this.waterLook.updateOrigin();
      this.waterLook.texture.needsUpdate = true;
    }
    if (coast.pending) this.requestRender();
    const heavy = this.dirty.size > 0;
    if (heavy) {
      const t0 = performance.now();
      for (const group of this.dirty) this.rebuild(group);
      this.dirty.clear();
      this.lastRebuildMs = performance.now() - t0;
      this.perf.rebuilds++;
      this.perf.rebuildMax = Math.max(this.perf.rebuildMax, this.lastRebuildMs);
    }
    // a "beautiful" view that moves slower than about 20 frames a second on this device, in two measuring windows in a row (48 frames
    // while the view, the birds or the sea move, frames that rebuilt the map left out), falls back to the simple one (D145, D161)
    const now = performance.now();
    if (this.lastFrame && !this.lastHeavy && now - this.lastFrame < 250) keepLast(this.perf.gaps, now - this.lastFrame);
    if (this.quality === "beautiful" && this.lastFrame && !this.lastHeavy && now - this.lastFrame < 250) {
      this.frameGaps.push(now - this.lastFrame);
      if (this.frameGaps.length >= 24) {
        const sorted = [...this.frameGaps].sort((a, b) => a - b);
        this.frameGaps = [];
        this.slowWindows = sorted[12]! > 50 ? this.slowWindows + 1 : 0;
        if (this.slowWindows >= 2) {
          this.slowWindows = 0;
          this.perf.slowSteps++;
          // first fewer pixels (a sharp screen at full resolution is often what is slow), then the simple look
          if (this.renderer.getPixelRatio() > 1) {
            this.renderer.setPixelRatio(1);
            this.resize();
          } else this.onSlow?.();
        }
      }
    }
    this.lastFrame = now;
    this.lastHeavy = heavy;
    this.renderer.shadowMap.needsUpdate = this.shadowDirty || heavy;
    this.shadowDirty = false;
    this.frames++;
    const r0 = performance.now();
    this.renderer.render(this.scene, this.camera);
    keepLast(this.perf.renders, performance.now() - r0);
  }

  private onDragStart = (): void => {
    this.dragging = true;
    this.dragMoved = false;
  };
  private onDragEnd = (): void => {
    this.dragging = false;
    if (!this.dragMoved) return;
    this.dragMoved = false;
    // the preview comes back under the pointer where the view stopped
    if (this.lastPointer) this.events.onHover(this.pick(this.lastPointer.x, this.lastPointer.y), { ...this.lastPointer });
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
    // the haze starts behind the ground under the view: the camera sits some way off the target and a wider view (zoomed out) reaches
    // further into the depth, so a fixed haze would cover the whole zone once the view is wide
    if (this.scene.fog instanceof THREE.Fog) {
      const away = this.camera.position.distanceTo(t);
      this.scene.fog.near = away + 70 + 300 / this.camera.zoom;
      this.scene.fog.far = away + 500 + 900 / this.camera.zoom;
    }
    if (this.quality === "beautiful") this.placeSun();
    this.requestRender();
    this.events.onView();
  };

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
    if (this.quality === "beautiful") this.placeSun();
    this.requestRender();
    this.events.onView();
  }

  private onPointerMove = (e: PointerEvent): void => {
    this.lastPointer = { x: e.clientX, y: e.clientY };
    if (this.hoverFrame) return;
    this.hoverFrame = requestAnimationFrame(() => {
      this.hoverFrame = 0;
      if (!this.lastPointer || e.pointerType === "touch" || this.dragMoved) return;
      this.events.onHover(this.pick(this.lastPointer.x, this.lastPointer.y), { x: this.lastPointer.x, y: this.lastPointer.y });
    });
  };
  private onPointerDown = (e: PointerEvent): void => {
    // only the main button clicks; the others turn and move the view
    this.down = e.pointerType === "mouse" && e.button !== 0 ? null : { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId, touch: e.pointerType !== "mouse" };
  };
  private onPointerUp = (e: PointerEvent): void => {
    const d = this.down;
    this.down = null;
    // a click, not a drag: the pointer stayed within a few pixels and was not held long
    if (!d || d.id !== e.pointerId || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6 || performance.now() - d.t > 700) return;
    this.events.onClick(this.pick(e.clientX, e.clientY), d.touch);
  };
  private onPointerLeave = (): void => {
    this.lastPointer = null;
    this.events.onHover(null);
  };
  private onContextMenu = (e: Event): void => e.preventDefault();

  /** frees the GPU and the listeners; shared geometries and materials go with the page */
  dispose(): void {
    this.disposed = true;
    if (this.flashTimer) clearTimeout(this.flashTimer);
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
    for (const { mesh } of this.meshes.values()) mesh.dispose();
    this.meshes.clear();
    for (const mesh of this.tufts.values()) mesh.dispose();
    this.tufts.clear();
    for (const mesh of this.parts.values()) mesh.dispose();
    this.parts.clear();
    this.birds.dispose();
    this.seaLife.dispose();
    disposeAmbient();
    for (const mats of this.ghostMaterials.values()) for (const m of mats) m.dispose();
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
