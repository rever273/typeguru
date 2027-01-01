import * as THREE from "three";
import { cellKey, chunkKey, chunkOf, isNameBoard, slotsClash } from "@typeguru/core";
import type { WorldBuildCelebration } from "@typeguru/contracts";
import type { WorldCrowd } from "../api";
import { disposeAmbient, groundHaze } from "./ambient";
import { BlockLooks } from "./scene/blockLooks";
import { BlockMap, type Block } from "./scene/blockMap";
import { BlockMeshes } from "./scene/blockMeshes";
import { BuildGhost, type Ghost } from "./scene/buildGhost";
import { CellMarks } from "./scene/cellMarks";
import { ClickEffects } from "./scene/clickEffects";
import { isCoastLand } from "./coast";
import type { Cell } from "./construction";
import { Cutaway } from "./scene/cutaway";
import { DesignGhosts, type DesignSlot, type DesignSpec } from "./scene/designGhosts";
import { explorer } from "./explorer";
import { FarView } from "./scene/farView";
import { FramePace } from "./scene/framePace";
import { HomeSigns, type HomeInView } from "./scene/homeSigns";
import { HomeSites } from "./scene/homeSites";
import type { DropHome } from "./letterDrops";
import type { LetterCell } from "./letterWords";
import { LivingWorld } from "./scene/livingWorld";
import { LoadedChunks } from "./scene/loadedChunks";
import { MonumentSite } from "./scene/monumentSite";
import { NameBoards } from "./scene/nameBoards";
import { chooseViews, OVERVIEW_ZOOM, OVERVIEW_ZOOM_OUT, viewSwitch } from "./overview";
import { pickBlock, type Hover } from "./scene/pickBlock";
import { Pictures } from "./scene/pictures";
import { placeSounds, SILENCE, soundLevelAt } from "./scene/placeSounds";
import { PointerInput } from "./scene/pointerInput";
import { SeaSurface } from "./scene/seaSurface";
import { ShaderWarmup } from "./scene/shaderWarmup";
import { disposeShapes } from "./shapes";
import { SightPlaces } from "./scene/sightPlaces";
import { CLOUD_SHADE, cloudStrength, daylight, disposeSky, setSkyTime, worldMotion, type Daylight } from "./sky";
import { Sunlight } from "./scene/sunlight";
import { disposeTextures, setLayerLimit, setSurfaceDetail, worldFade } from "./textures";
import { buildTower, type TowerHandle, type TowerScreen } from "./tower";
import type { PlaqueStyleId, TreeSpecies } from "./trees";
import { ViewCamera, VIEW_HEIGHT, type CameraView } from "./scene/viewCamera";
import type { Ambient } from "./worldSounds";

export type { Block } from "./scene/blockMap";
export type { Hover } from "./scene/pickBlock";
export type { CameraView } from "./scene/viewCamera";

/**
 * The 3D view of TypeWorld (Three.js, WebGL). One InstancedMesh per block type holds every loaded block of that type, so a frame costs
 * about one draw call per type in view. Picking walks the grid cell by cell along the ray (no per-instance ray tests). It renders only on
 * demand: after a camera move, a resize or a change of the map; nothing runs while the scene is still, except (D161) the birds and the
 * sea's drift in the "beautiful" look while somebody is at the page.
 *
 * WorldEngine puts the parts together: it owns the scene, the order in which things are added to it and the frame loop, and passes the page's
 * calls to the part they are about. The loaded blocks are blockMap.ts; their meshes blockLooks.ts, blockMeshes.ts and farView.ts; the camera
 * viewCamera.ts; what moves by itself livingWorld.ts.
 */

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

/** grass tufts are drawn from this zoom in */
const TUFT_ZOOM = 0.45;
/** 2026-12-23: a cell this many screen pixels wide or narrower: heavy pieces are drawn in their light form (shapeSets/far.ts) */
const LIGHT_PIXELS = 16;
/** D161: the birds and the sea stop after this long without input */
const IDLE_MS = 90_000;
/** D161: the shortest time between two frames of the birds and the sea (about 30 a second) */
const AMBIENT_FRAME_MS = 31;

export class WorldEngine {
  readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly reducedMotion = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  private frame = 0;
  private disposed = false;
  /** TG_014: a full-screen book covers the map: no frames and no ambient motion until it is put away (one frame then catches up) */
  private covered = false;
  requestRender = (): void => {
    if (this.frame || this.disposed || this.covered) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.draw();
    });
  };

  private readonly map = new BlockMap();
  private readonly cutaway = new Cutaway();
  private readonly looks = new BlockLooks(this.map, this.cutaway);
  private readonly meshes = new BlockMeshes(this.scene, this.map, this.looks);
  private readonly far = new FarView(this.scene, this.map);
  private readonly loaded = new LoadedChunks();
  private readonly boards = new NameBoards(this.map);
  private readonly living = new LivingWorld();
  /** 2026-12-14: the light of this opening (sky.ts): the player's hour, a little chance */
  private readonly light: Daylight = daylight(new Date().getHours() + new Date().getMinutes() / 60, Math.random());
  private readonly monument = new MonumentSite(this.scene, this.map, this.requestRender);
  private readonly homeSigns = new HomeSigns(this.living.homeLife, this.living.walkers, this.map, this.reducedMotion, this.requestRender);
  private readonly homeSites = new HomeSites(this.scene);
  private readonly marks = new CellMarks(this.scene, this.map, this.reducedMotion, this.requestRender);
  private readonly designs = new DesignGhosts(this.scene, this.map);
  private readonly effects = new ClickEffects(
    this.living.interactions,
    this.reducedMotion,
    (piece, on) => {
      if (this.looks.suppress(piece, on)) this.requestRender();
    },
    this.requestRender,
  );
  private readonly pace = new FramePace();
  private readonly sea: SeaSurface;
  private readonly sunlight: Sunlight;
  private readonly viewer: ViewCamera;
  private readonly places: SightPlaces;
  private readonly ghost: BuildGhost;
  private readonly pictures: Pictures;
  private readonly shaders: ShaderWarmup;
  private readonly pointer: PointerInput;
  private readonly observer: ResizeObserver;

  /** "beautiful": sun shadows and surface relief; "simple": the plain look for slow devices */
  private quality: "beautiful" | "simple" = "simple";
  /** the look now (D157: in a lag report) */
  get look(): "beautiful" | "simple" {
    return this.quality;
  }
  /** which views the zoom wants (see showViews), and whether each has been complete since it became wanted */
  private views = viewSwitch();
  onSlow: (() => void) | null = null;
  /** the graphics card the browser reports (the measurements panel; a software renderer means hardware acceleration is off) */
  readonly gpu: string;
  /** the last mesh rebuild, for the measurements panel */
  lastRebuildMs = 0;
  /** frames drawn, for the measurements panel */
  frames = 0;
  /** D157: the latest measurements for a lag report (frame gaps while the view moves, the time to issue a frame, map rebuilds) */
  readonly perf = this.pace.perf;
  private ambientFrame = 0;
  private ambientLast = 0;
  private ambientTime = 0;
  /** the frame being drawn is one of the birds and the sea held back by their cost (see ambientStep) */
  private paced = false;
  private lastInput = performance.now();
  /** D151: the view is being dragged (turned, moved or zoomed): the preview would jump across the map, so it is hidden until the drag ends */
  private dragging = false;
  private dragMoved = false;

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
    // a context that was lost and came back has no shadow map left and nothing on the screen
    this.renderer.domElement.addEventListener("webglcontextrestored", () => {
      this.sunlight.stale = true;
      this.requestRender();
    });

    this.scene.background = new THREE.Color(this.light.background);
    // a haze towards the horizon: the far sea melts into the sky (costs nothing per pixel worth noting)
    this.scene.fog = new THREE.Fog(this.light.background, 470, 900);
    this.sunlight = new Sunlight(this.scene, this.light);
    // PCFSoftShadowMap was removed from three.js (it fell back to PCF with a warning)
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;

    this.sea = new SeaSurface();
    this.scene.add(this.sea.mesh);
    const living = this.living;
    living.birds.group.visible = false;
    this.scene.add(living.birds.group);
    living.airship.group.visible = false;
    this.scene.add(living.airship.group);
    for (const g of [living.ship.group, living.ufo.group]) {
      g.visible = false;
      this.scene.add(g);
    }
    living.walkers.group.visible = false;
    this.scene.add(living.walkers.group);
    this.scene.add(living.drops.group);
    this.scene.add(living.homeLife.group);
    this.scene.add(living.interactions.group);
    living.seaLife.group.visible = false;
    this.scene.add(living.seaLife.group, living.kraken.group);
    this.scene.add(this.boards.group);
    this.scene.add(living.groundLife.group);
    living.butterflies.group.visible = false;
    this.scene.add(living.butterflies.group);
    living.pigeon.group.visible = false;
    this.scene.add(living.pigeon.group);
    living.life.group.visible = false;
    this.scene.add(living.life.group);
    this.scene.add(this.monument.machines.group);

    this.viewer = new ViewCamera(this.renderer.domElement);
    this.living.walkers.setView(this.viewer.camera);
    this.places = new SightPlaces(this.viewer, this.map, this.far, this.sea.coast, this.homeSites.planted, this.living.ship, this.living.kraken);
    this.pictures = new Pictures(this.renderer, this.requestRender);
    this.shaders = new ShaderWarmup(this.renderer, this.scene, this.viewer.camera, this.requestRender);
    const controls = this.viewer.controls;
    controls.addEventListener("change", this.onControls);
    controls.addEventListener("start", this.onDragStart);
    controls.addEventListener("end", this.onDragEnd);
    controls.update();

    this.ghost = new BuildGhost(this.scene, this.map);

    this.pointer = new PointerInput(
      this.renderer.domElement,
      { hover: (at) => this.hoverAt(at), click: (x, y, touch) => this.clickAt(x, y, touch), leave: () => this.events.onHover(null) },
      () => this.dragMoved,
    );
    for (const kind of ["pointermove", "pointerdown", "keydown", "wheel"] as const) window.addEventListener(kind, this.wake, { passive: true });
    document.addEventListener("visibilitychange", this.wake);
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(host);
    this.resize();
  }

  // ---------- the map ----------

  has = this.map.has;
  blockAt = this.map.blockAt;
  blockInSlot = this.map.blockInSlot;
  decorRots = this.map.decorRots;
  blockById = this.map.blockById;
  get blockCount(): number {
    return this.map.byId.size;
  }
  /** groups (and far-view regions) waiting for their meshes: the loading line's measure */
  get pendingRebuild(): number {
    return (this.viewer.camera.zoom > OVERVIEW_ZOOM ? this.looks.dirty.size : 0) + (this.far.wanted ? this.far.dirty.size : 0);
  }
  /** the map is still being rebuilt (a loaded area is drawn in slices): other main-thread work such as the palette's pictures waits */
  get rebuilding(): boolean {
    // nor is anything drawn before the first shaders are there: a picture of the palette would stop the page for its own
    if (!this.shaders.ready) return true;
    // a queue that waits for its view (the real blocks while far out) does not count
    return (this.viewer.camera.zoom > OVERVIEW_ZOOM && this.looks.dirty.size > 0) || (this.far.wanted && this.far.dirty.size > 0);
  }
  /** meshes in the scene (one per block type and region) */
  get meshCount(): number {
    return this.far.shown && !this.meshes.shown ? this.far.size : this.meshes.size;
  }
  /** instances drawn after hiding the blocks enclosed on all sides (the joined pieces of a region count as one) */
  get drawnCount(): number {
    return this.meshes.drawn;
  }

  /** puts a block in; a newer block (higher id) replaces whatever stood in its place (D154: decor on another wall of the cell stays) */
  add(b: Block): void {
    if (this.map.byId.has(b.id)) return;
    const clash = this.map.occupants(cellKey(b.x, b.y, b.z)).filter((o) => slotsClash(o, b));
    if (clash.some((o) => o.id > b.id)) return;
    for (const o of clash) this.remove(o.id);
    this.map.put(b);
    this.edited(b, true);
  }

  remove(id: number): void {
    const b = this.map.byId.get(id);
    if (!b) return;
    this.map.take(b);
    this.edited(b, false);
  }

  /** a block came or went: everything that looks at the map hears of it, and the meshes round it are rebuilt */
  private edited(b: Block, present: boolean): void {
    if (isCoastLand(b.y, b.type)) this.sea.coast.setLand(b.x, b.z, present);
    this.living.walkers.edit(b, present, this.blockAt);
    if (b.y === 0) this.tower?.groundEdited(b.x, b.z, this.towerGround);
    if (!present) this.effects.removed(b.x, b.y, b.z);
    this.homeSigns.blockEdited(b);
    if (isNameBoard(b.type)) this.boardEdited(b, present);
    this.living.life.edit(b, present);
    this.onPlotChange?.(chunkOf(b.x), chunkOf(b.z));
    this.living.groundLife.invalidate(b.x, b.z);
    this.looks.touch(b);
    this.far.touch(b);
    this.requestRender();
  }

  /** a shown block takes another id (an own build the server confirmed): same place, type and turn, so no mesh changes */
  rekey(from: number, to: number): boolean {
    const { byId } = this.map;
    const b = byId.get(from);
    if (!b || byId.has(to)) return false;
    byId.delete(from);
    b.id = to;
    this.onPlotChange?.(chunkOf(b.x), chunkOf(b.z));
    byId.set(to, b);
    this.meshes.rekey(b, from, to);
    if (this.boards.has(b)) this.boardEdited(b, true);
    return true;
  }

  /** every block of a chunk (to replace it with a newer snapshot or to forget it) */
  blocksInChunk(cx: number, cz: number): Block[] {
    return [...(this.map.byChunk.get(chunkKey(cx, cz)) ?? [])];
  }
  // Installed only while the owner is inspecting the completed plot.
  onPlotChange?: (cx: number, cz: number) => void;
  /** `kept`: a tile this browser kept, shown at once */
  setChunkKnown(cx: number, cz: number, known: boolean, kept = false): void {
    this.onPlotChange?.(cx, cz);
    this.loaded.set(cx, cz, known, !kept && this.animated && !!this.map.byChunk.get(chunkKey(cx, cz))?.size);
    this.sea.coast.setKnown(cx, cz, known);
    this.requestRender();
  }

  /** D196: called when a name board appears, goes or takes another id (the page then asks for the texts it does not know) */
  onBoardsChange?: () => void;
  private boardEdited(b: Block, present: boolean): void {
    this.boards.edit(b, present);
    this.onBoardsChange?.();
  }
  /** D196: the ids of the loaded name boards the server knows */
  nameBoardIds(): number[] {
    return this.boards.ids();
  }
  /** D196: the texts of name boards (block id -> text); boards without one are blank */
  setSignTexts(texts: ReadonlyMap<number, string>): void {
    this.boards.setTexts(texts);
    this.requestRender();
  }

  // ---------- people, letters and homes ----------

  private online = 0;
  /** D173: the look of each walker, one code per page online (0..99: the last digit picks the kind, the tens the colours) */
  private costumes?: readonly number[];
  setOnline(crowd: WorldCrowd): void {
    this.living.life.notify(crowd.events, crowd.firework);
    if (crowd.you !== undefined && crowd.you !== this.selfCode) {
      this.selfCode = crowd.you;
      this.living.walkers.setSelf(this.selfCode, this.ownHome);
      this.requestRender();
    }
    for (const event of crowd.builds ?? []) this.playBuildCelebration(event);
    if (this.online === crowd.online && sameCodes(this.costumes, crowd.costumes)) return;
    this.online = crowd.online;
    this.costumes = crowd.costumes;
    this.requestRender();
  }

  private ownDrops: ReadonlySet<number> = new Set();
  /** TG_014: the letters around the homes in view, and which of them are the viewer's own (those answer a click) */
  setLetterDrops(homes: readonly DropHome[], own: ReadonlySet<number>): void {
    this.ownDrops = own;
    this.living.drops.set(homes, own, this.blockAt);
    this.requestRender();
  }
  private dropFrame = 0;
  /** a letter was picked up: it rises and fades (frames run until it is gone, whatever the look) */
  collectLetter(id: number): void {
    this.living.drops.collect(id);
    if (this.dropFrame) return;
    let last = performance.now();
    const step = (now: number) => {
      this.dropFrame = 0;
      if (this.disposed) return;
      this.living.drops.update(Math.min(0.05, (now - last) / 1000));
      last = now;
      this.requestRender();
      if (this.living.drops.flying) this.dropFrame = requestAnimationFrame(step);
    };
    this.dropFrame = requestAnimationFrame(step);
  }

  /** guests: this page's own walker (its look code from the heartbeat) and its home, if it lives at one */
  private selfCode?: number;
  private ownHome?: string;
  /** called when this page's own walker goes into a finished home that it happened to pass */
  set onHomeVisit(fn: ((key: string) => void) | undefined) {
    this.living.walkers.onVisit = fn;
  }
  setOwnHome(key: string | null | undefined): void {
    this.ownHome = key ?? undefined;
    this.living.walkers.setSelf(this.selfCode, this.ownHome);
    this.requestRender();
  }
  setHomeLife(homes: readonly HomeInView[]): void {
    this.homeSigns.set(homes);
  }

  setPlotOutlines(plots: ReadonlyArray<{ x0: number; z0: number; x1: number; z1: number; own: boolean }>): void {
    this.homeSites.setPlots(plots);
    this.requestRender();
  }
  setTrees(trees: ReadonlyArray<{ species: TreeSpecies; stage: number; x: number; z: number; ghost?: boolean }>): void {
    this.homeSites.setTrees(trees);
    for (const t of trees) if (!t.ghost) this.living.groundLife.invalidate(t.x, t.z);
    this.requestRender();
  }
  setTreeSpots(spots: ReadonlyArray<{ x: number; z: number; chosen: boolean }>): void {
    this.homeSites.setTreeSpots(spots);
    this.requestRender();
  }
  setPlaques(plaques: ReadonlyArray<{ x: number; y: number; z: number; rot: number; style: PlaqueStyleId }>): void {
    this.homeSites.setPlaques(plaques);
    this.requestRender();
  }

  // ---------- reactions to clicks ----------

  interact(b: { x: number; y: number; z: number; rot: number; type: string }): boolean {
    return this.effects.play({ ...b, drop: this.map.drop(b) });
  }
  playBuildCelebration(event: WorldBuildCelebration): void {
    this.effects.playBuild(event, this.viewer.camera);
  }
  playDailyCelebration(block?: { x: number; y: number; z: number }): void {
    this.effects.playDaily(block ?? this.viewer.controls.target);
  }
  playWord(cells: readonly { x: number; y: number; z: number; rot: number; type: string }[]): void {
    this.effects.playWord(cells.map((c) => ({ ...c, drop: this.map.drop(c) })));
  }
  letterCellsInView(): (LetterCell & { rot: number; type: string })[] {
    return this.places.letterCellsInView();
  }

  // ---------- the preview, designs and marks ----------

  setGhost(g: Ghost | null): void {
    if (this.ghost.set(g)) this.requestRender();
  }
  setPlanGhost(spec: DesignSpec | null, slot: DesignSlot = "plan"): void {
    this.designs.set(spec, slot);
    this.requestRender();
  }
  mark(cell: { x: number; y: number; z: number } | null): void {
    this.marks.mark(cell);
  }
  flash(cell: { x: number; y: number; z: number }): void {
    this.marks.flash(cell);
  }
  setWrongBlocks(cells: ReadonlyArray<{ x: number; y: number; z: number }>): void {
    this.marks.setWrong(cells);
  }
  get prefersReducedMotion(): boolean {
    return this.reducedMotion;
  }
  showRecapMarks(cells: ReadonlyArray<readonly [number, number, number]>): Promise<void> {
    return this.marks.showRecap(cells);
  }
  clearRecapMarks(): void {
    this.marks.clearRecap();
  }

  // ---------- monuments and the tower ----------

  setReserved(runs: ReadonlyArray<readonly [number, number, number]>): void {
    this.monument.setReserved(runs);
  }
  setMachineZone(zone: { x0: number; z0: number; x1: number; z1: number } | null): void {
    this.monument.setZone(zone);
  }
  construction(cells: readonly Cell[]): void {
    this.monument.arrive(cells);
  }
  constructionFromNewest(): void {
    this.monument.fromNewest();
  }

  /** TG_013 stage 11: the statistics tower; set once when the site is known, its screens are redrawn only when the shown figure changes */
  private tower: (TowerHandle & { key: string }) | null = null;
  /** land built under the tower stands in for its own island there */
  private readonly towerGround = (x: number, z: number): boolean => this.map.cells.has(cellKey(x, 0, z));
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

  // ---------- cutaway by layers ----------

  get cut(): number | null {
    return this.cutaway.y;
  }
  setCut(y: number | null): void {
    if (y === this.cutaway.y) return;
    this.looks.cutMoves(this.cutaway.y, y);
    this.cutaway.set(y);
    this.renderer.localClippingEnabled = y !== null;
    this.cutaway.clip(this.scene);
    this.sunlight.stale = true;
    this.requestRender();
  }
  topLayer(): number {
    return this.map.topLayer();
  }

  // ---------- graphics quality (D130) ----------

  setQuality(q: "beautiful" | "simple"): void {
    this.shaders.startSoon();
    if (this.quality === q) return;
    this.quality = q;
    const on = q === "beautiful";
    this.homeSigns.setLook(on);
    this.renderer.shadowMap.enabled = on;
    // a tone curve that keeps colours rich without burning the bright surfaces (the light itself: sunlight.ts)
    this.renderer.toneMapping = on ? THREE.NeutralToneMapping : THREE.NoToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.sunlight.setLook(on);
    // the plants and boats move, the clouds cast shadows, only in this look
    worldMotion.value = on && !this.reducedMotion ? 1 : 0;
    cloudStrength.value = on ? CLOUD_SHADE : 0;
    this.sea.setShadows(on);
    setSurfaceDetail(on);
    this.meshes.setShadows(on);
    this.far.setShadows(on);
    // D161: the birds and the sea move in this look only
    if (!on) this.loaded.settleAll();
    this.living.show(on);
    if (on) this.startAmbient();
    else if (this.ambientFrame) {
      cancelAnimationFrame(this.ambientFrame);
      this.ambientFrame = 0;
    }
    this.pace.reset();
    this.sunlight.stale = true;
    this.placeSun();
    this.requestRender();
  }
  /** blocks and lights may appear and move */
  private get animated(): boolean {
    return this.quality === "beautiful" && !this.reducedMotion;
  }
  /** true when the browser draws on the CPU (no graphics card): everything is slow there, whatever the look */
  get softwareRendering(): boolean {
    return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(this.gpu);
  }

  private placeSun(): void {
    const { camera, controls } = this.viewer;
    this.sunlight.place(controls.target, camera, this.far.wanted, this.dragMoved);
  }

  // ---------- camera ----------

  setDragMode(mode: "rotate" | "pan"): void {
    this.viewer.setDragMode(mode);
  }
  screenOf(x: number, y: number, z: number): { left: number; top: number } | null {
    return this.viewer.screenOf(x, y, z);
  }
  get view(): CameraView {
    return this.viewer.current;
  }
  setView(v: Partial<CameraView>): void {
    this.viewer.set(v);
    this.onControls();
  }
  visibleChunks(): Array<[number, number]> {
    return this.viewer.visibleChunks();
  }
  wantedChunks(): Array<[number, number]> {
    return this.viewer.wantedChunks();
  }
  chunksAhead(): Array<[number, number]> | null {
    return this.viewer.chunksAhead();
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
    if (this.pointer.last) this.hoverAt(this.pointer.last);
  };

  private onControls = (): void => {
    if (this.dragging && !this.dragMoved) {
      this.dragMoved = true;
      this.events.onHover(null);
    }
    const t = this.viewer.controls.target;
    this.sea.follow(t.x, t.z);
    this.updateAtmosphere();
    if (this.quality === "beautiful") this.placeSun();
    this.requestRender();
    this.events.onView();
  };

  private updateAtmosphere(): void {
    const { camera, controls } = this.viewer;
    const polar = controls.getPolarAngle();
    // the ground one CSS pixel covers (a phone's denser screen must not count as a closer view)
    const cssHeight = Math.max(1, this.renderer.domElement.clientHeight);
    this.sea.setView(polar, (camera.top - camera.bottom) / camera.zoom / cssHeight / Math.max(0.34, Math.cos(polar)));
    if (this.scene.fog instanceof THREE.Fog) groundHaze(this.scene.fog, camera.position.distanceTo(controls.target), polar, camera.top / camera.zoom);
  }

  private resize(): void {
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h, false);
    this.viewer.resize(w / h);
    this.updateAtmosphere();
    if (this.quality === "beautiful") this.placeSun();
    this.requestRender();
    this.events.onView();
  }

  // ---------- pointing and clicking ----------

  pick(clientX: number, clientY: number): Hover {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const { raycaster, camera } = this.viewer;
    raycaster.setFromCamera(new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1), camera);
    return pickBlock(raycaster.ray, this.map, this.cutaway.y);
  }
  /** the planted tree in front of what the last pick hit */
  private treeAt(hit: Hover): { x: number; z: number } | undefined {
    return this.events.canGreet?.() ? this.homeSites.pickTree(this.viewer.raycaster, hit) : undefined;
  }
  private hoverAt(at: { x: number; y: number }) {
    const hit = this.pick(at.x, at.y);
    this.events.onHover(hit, { ...at }, this.treeAt(hit));
  }
  /** what is under the mouse now, after a change of the map under a pointer that did not move (null: no mouse over the map) */
  pointed(): Hover {
    const at = this.pointer.last;
    return at ? this.pick(at.x, at.y) : null;
  }
  private clickAt(x: number, y: number, touch: boolean): void {
    const hit = this.pick(x, y);
    const ray = this.viewer.raycaster.ray;
    // how far the ray goes before the block the click hits: nothing behind it answers
    const limit = hit?.kind === "block" ? ray.origin.distanceTo(new THREE.Vector3(hit.block.x, hit.block.y + 0.5, hit.block.z)) + 0.25 : Infinity;
    // TG_014: one's own letter in front of whatever else the click hits is picked up
    if (this.events.onLetter && this.ownDrops.size) {
      const letter = this.living.drops.pick(ray, limit);
      if (letter !== null) {
        this.events.onLetter(letter);
        return;
      }
    }
    const tree = this.treeAt(hit);
    if (tree) {
      this.events.onClick(hit, touch, tree);
      return;
    }
    if (this.events.canGreet?.() && this.ambientOn) {
      if (this.living.walkers.greet(ray, limit, this.events.onGreet)) return;
      if (this.living.life.honk(ray, limit)) {
        this.events.onHonk?.();
        return;
      }
      // the sound comes with them, at their distance
      const sight = this.living.poke(ray, limit);
      if (sight) {
        explorer.click(sight);
        return;
      }
    }
    this.events.onClick(hit, touch);
  }

  // ---------- pictures of blocks and plans ----------

  icon(typeId: string): string {
    return this.pictures.icon(typeId);
  }
  /** D155: a picture of a plan of blocks standing on its land */
  preview(blocks: ReadonlyArray<Omit<Block, "id">>, width: number, height: number): string {
    return this.pictures.preview(blocks, width, height);
  }

  // ---------- sounds of places ----------

  soundLevels(): Record<Ambient, number> {
    if (this.disposed || this.covered || this.far.shown) return { ...SILENCE };
    const { life } = this.living;
    return placeSounds(this.viewer, this.map, () => this.monument.machines.sites(), (x, z) => life.nearestCar(x, z));
  }
  /** 0..1: how well a sound at (x, z) is heard: near the middle of the view and with the camera close (as soundLevels) */
  soundLevelAt(x: number, z: number): number {
    if (this.disposed || this.covered || this.far.shown || !this.ambientOn) return 0;
    return soundLevelAt(this.viewer, x, z);
  }

  // ---------- frames ----------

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

  /** the birds and the sea move only in the beautiful look, in a visible tab, while somebody used the page lately, without reduced motion */
  private get ambientOn(): boolean {
    return this.quality === "beautiful" && !this.reducedMotion && !this.disposed && !this.covered && document.visibilityState === "visible" && performance.now() - this.lastInput < IDLE_MS;
  }
  private get canSeeGroundLife(): boolean {
    return this.viewer.camera.zoom >= 0.7 && !this.far.shown && this.ambientOn;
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
      this.monument.machines.animate(t);
      this.sea.drift(t);
      this.living.step(dt, t, elapsed, this.places, this.canSeeGroundLife, this.dropFrame !== 0);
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

  /** one frame: what is out of date is built first, then the views, the shadows and the picture */
  private draw(): void {
    const { camera, controls } = this.viewer;
    const target = controls.target;
    const zoom = camera.zoom;
    this.living.groundLife.group.visible = this.canSeeGroundLife;
    // grass tufts are below a pixel when zoomed far out: not drawn there (one draw call per region and kind of grass saved)
    this.meshes.showTufts(zoom >= TUFT_ZOOM);
    this.meshes.showLight((this.renderer.domElement.height / VIEW_HEIGHT) * zoom <= LIGHT_PIXELS);
    this.boards.draw(target);
    if (this.sea.paint(target.x, target.z)) this.requestRender();
    // the far view (overview.ts): below OVERVIEW_ZOOM_OUT the regions' columns are kept, above OVERVIEW_ZOOM the real meshes; in
    // between both, the real blocks dissolving into the columns as the view goes out. A view not wanted is not rebuilt (its queue waits).
    const wantOverview = zoom < OVERVIEW_ZOOM_OUT;
    const wantReal = zoom > OVERVIEW_ZOOM;
    const heavy = this.rebuild(wantReal, wantOverview);
    const now = performance.now();
    // a device that cannot keep up: first fewer pixels in either look (a sharp screen at full resolution is often what is slow), then the
    // beautiful look falls back to the simple one (D145, D161)
    if (this.pace.slow(now, heavy, this.paced, this.quality === "beautiful" || this.renderer.getPixelRatio() > 1)) {
      if (this.renderer.getPixelRatio() > 1) {
        this.renderer.setPixelRatio(1);
        this.resize();
      } else this.onSlow?.();
    }
    const swapped = this.showViews(zoom);
    const settled = (!wantOverview || this.far.dirty.size === 0) && (!wantReal || this.looks.dirty.size === 0);
    const growing = this.loaded.step(this.viewer, wantReal, wantOverview, this.looks.dirty, this.far.dirty, this.animated);
    const rising = growing && this.loaded.rising;
    // while a loaded area is still being rebuilt in slices the sun's shadows wait for the last slice (one shadow pass, not one per slice)
    this.renderer.shadowMap.needsUpdate = this.sunlight.due(swapped || (heavy && settled), growing, rising, now);
    if (growing) this.requestRender();
    this.frames++;
    const r0 = performance.now();
    const { walkers, drops } = this.living;
    if (walkers.group.visible) {
      walkers.sync(this.online, this.blockAt, this.costumes, this.homeSigns.residents);
      walkers.turnLetters(controls.getAzimuthalAngle());
    }
    this.cutaway.clip(this.scene);
    drops.scale((this.renderer.domElement.height * camera.zoom) / (camera.top - camera.bottom));
    this.renderer.render(this.scene, camera);
    this.pace.rendered(performance.now() - r0);
    // the first frame (the sea) is out
    this.shaders.start();
  }

  /** rebuilds the meshes of the views that are wanted; true when there was something to rebuild */
  private rebuild(real: boolean, columns: boolean): boolean {
    const target = this.viewer.controls.target;
    this.far.wanted = columns;
    const rebuildable = this.shaders.ready;
    const overviewWork = rebuildable && columns && this.far.dirty.size > 0;
    if (overviewWork) {
      this.lastRebuildMs = this.far.update(target);
      if (this.far.dirty.size > 0) this.requestRender();
    }
    if (real) this.looks.dropFlatEdits();
    const realWork = rebuildable && real && this.looks.dirty.size > 0;
    if (realWork) {
      this.lastRebuildMs = this.meshes.update(target);
      if (this.meshes.slicing) this.requestRender();
      this.pace.rebuilt(this.lastRebuildMs);
    }
    return realWork || overviewWork;
  }

  /** a view leaves only once the other is complete; the real blocks dissolve into the columns across the band (overview.ts). True when they changed */
  private showViews(zoom: number): boolean {
    const { real, columns, fade } = chooseViews(zoom, this.views, { real: this.looks.dirty.size > 0, overview: this.far.dirty.size > 0 });
    const swapped = real !== this.meshes.shown || columns !== this.far.shown;
    if (swapped) {
      this.meshes.show(real);
      this.far.show(columns);
    }
    worldFade.value = fade;
    return swapped;
  }

  /** frees the GPU and the listeners; shared geometries and materials go with the page */
  dispose(): void {
    this.disposed = true;
    this.monument.dispose();
    this.setTower(null);
    this.homeSigns.dispose();
    this.marks.dispose();
    this.effects.dispose();
    this.shaders.dispose();
    cancelAnimationFrame(this.frame);
    this.pointer.dispose();
    this.observer.disconnect();
    const controls = this.viewer.controls;
    controls.removeEventListener("change", this.onControls);
    controls.removeEventListener("start", this.onDragStart);
    controls.removeEventListener("end", this.onDragEnd);
    controls.dispose();
    cancelAnimationFrame(this.ambientFrame);
    for (const kind of ["pointermove", "pointerdown", "keydown", "wheel"] as const) window.removeEventListener(kind, this.wake);
    document.removeEventListener("visibilitychange", this.wake);
    this.loaded.dispose();
    this.meshes.dispose();
    this.far.dispose();
    this.living.dispose();
    cancelAnimationFrame(this.dropFrame);
    this.boards.dispose();
    disposeAmbient();
    disposeSky();
    this.homeSites.dispose();
    this.designs.dispose();
    this.ghost.dispose();
    this.sea.dispose();
    disposeShapes();
    disposeTextures();
    this.renderer.dispose();
    this.renderer.domElement.remove();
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
