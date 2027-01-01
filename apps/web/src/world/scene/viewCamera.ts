import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { chunkKey, WORLD } from "@typeguru/core";
import { STRAY } from "../growth";
import { chunksWithin, nearestFirst } from "../viewChunks";

/** The camera of TypeWorld with its controls: the view as the page keeps it, what is on the screen and which chunks a view needs. */

export interface CameraView {
  x: number;
  z: number;
  zoom: number;
  azimuth: number;
  polar: number;
}

/** the height of the view at zoom 1, in cells */
export const VIEW_HEIGHT = 30;
/** cells round the screen that are loaded with it: more than the edges of loaded ground draw back (growth.ts) */
const VIEW_MARGIN = STRAY + 1;
/** how far the camera stands from the point it looks at: with orthographic projection it changes no picture, only what is clipped */
const DISTANCE = 400;
/** the most chunks loaded for a view (within the sync's MAX_CHUNKS) */
const MAX_VIEW_CHUNKS = 2_300;
/** the ground read ahead round a view at rest: as wide as the view so many times farther out, up to so many chunks with the view's own */
const AHEAD = 2.5;
const MAX_AHEAD_CHUNKS = 1_200;

export class ViewCamera {
  readonly camera: THREE.OrthographicCamera;
  readonly controls: OrbitControls;
  /** aimed anew by each use: a pick leaves the ray of the pointer in it */
  readonly raycaster = new THREE.Raycaster();

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 2000);
    this.camera.position.set(60, 80, 60);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.target.set(0, 1, 0);
    this.controls.enableDamping = false;
    this.controls.screenSpacePanning = false;
    // below about 0.18 the far view draws regions as coloured columns (overview.ts), so zooming out further stays cheap
    this.controls.minZoom = 0.08;
    this.controls.maxZoom = 5;
    this.controls.minPolarAngle = 0.25;
    this.controls.maxPolarAngle = 1.22;
    this.controls.zoomToCursor = true;
    // zooming to the cursor moves the camera and its target unevenly, so the distance shrank trip by trip until the near plane cut the ground
    this.controls.addEventListener("change", () => {
      const off = new THREE.Vector3().subVectors(this.camera.position, this.controls.target);
      if (Math.abs(off.length() - DISTANCE) > 0.01) this.camera.position.copy(this.controls.target).add(off.setLength(DISTANCE));
    });
    // D158: moving the view along the ground: OrbitControls moves the target by the dragged screen distance, but a step on the tilted ground
    // looks shorter on screen (by the cosine of the tilt), so a drag up or down lagged behind the pointer (a third of its speed at the
    // flattest tilt). Stretched back, the ground under the pointer stays under it.
    const controls = this.controls as unknown as { _panUp(distance: number, matrix: THREE.Matrix4): void };
    const panUp = controls._panUp.bind(this.controls);
    controls._panUp = (distance, matrix) => panUp(distance / Math.max(0.25, Math.cos(this.controls.getPolarAngle())), matrix);
    this.setDragMode("pan");
  }

  /** the picture's proportions changed */
  resize(aspect: number): void {
    const half = VIEW_HEIGHT / 2;
    this.camera.left = -half * aspect;
    this.camera.right = half * aspect;
    this.camera.top = half;
    this.camera.bottom = -half;
    this.camera.updateProjectionMatrix();
  }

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
    const el = this.canvas;
    return { left: ((p.x + 1) / 2) * el.clientWidth, top: ((1 - p.y) / 2) * el.clientHeight };
  }

  get current(): CameraView {
    const off = new THREE.Vector3().subVectors(this.camera.position, this.controls.target);
    const s = new THREE.Spherical().setFromVector3(off);
    return { x: this.controls.target.x, z: this.controls.target.z, zoom: this.camera.zoom, azimuth: s.theta, polar: s.phi };
  }

  set(v: Partial<CameraView>): void {
    const cur = this.current;
    const next = { ...cur, ...v };
    this.controls.target.set(next.x, 1, next.z);
    const off = new THREE.Vector3().setFromSpherical(new THREE.Spherical(DISTANCE, Math.min(this.controls.maxPolarAngle, Math.max(this.controls.minPolarAngle, next.polar)), next.azimuth));
    this.camera.position.copy(this.controls.target).add(off);
    this.camera.zoom = Math.min(this.controls.maxZoom, Math.max(this.controls.minZoom, next.zoom));
    this.camera.updateProjectionMatrix();
    this.controls.update();
  }

  /** where the corners of the screen meet the level `y` when the view is at `zoom` (a level above the camera too: the way of the ray both ways) */
  corners(y: number, zoom = this.camera.zoom): Array<[number, number]> {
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
}
