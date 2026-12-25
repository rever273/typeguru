import * as THREE from "three";
import type { Daylight } from "../sky";
import { VIEW_HEIGHT } from "./viewCamera";

/** The sun and the sky light of TypeWorld: their colours in either look, the area the sun's shadows cover and when the shadow map is drawn again. */

/** the longest the shadows wait while loaded blocks appear one after another */
const SHADOWS_HELD_MS = 2_000;
const SUN_DISTANCE = 120;
/** half the side of the sun's shadow area at zoom 1 (it shrinks as the camera zooms in: sharper shadows near) */
const SHADOW_HALF = 48;
/** cells the sun's shadow area moves by (see place) */
const SHADOW_STEP = 8;

export class Sunlight {
  private readonly sun: THREE.DirectionalLight;
  private readonly sky: THREE.HemisphereLight;
  /** the beautiful look */
  private detailed = false;
  /** the shadow map is drawn only when something it shows changed (the map, the sun's area, the look), not on every frame */
  stale = true;
  private area = "";
  /** since when the sun's shadows wait for the growing blocks */
  private shadowsHeld = 0;
  private wasGrowing = false;
  private wasRising = false;

  constructor(
    scene: THREE.Scene,
    private readonly light: Daylight,
  ) {
    this.sky = new THREE.HemisphereLight(0xffffff, 0x7f9a86, 2.1);
    scene.add(this.sky);
    this.sun = new THREE.DirectionalLight(0xfff3dc, 2.2);
    this.sun.position.set(0.55, 1, 0.35).multiplyScalar(SUN_DISTANCE);
    scene.add(this.sun, this.sun.target);
    const shadow = this.sun.shadow;
    shadow.mapSize.set(2048, 2048);
    shadow.bias = -0.0004;
    shadow.normalBias = 0.03;
    shadow.camera.near = 1;
    shadow.camera.far = SUN_DISTANCE * 2.5;
  }

  /** with shadows the light is split differently: less sky, a stronger warm sun (otherwise the shade would be as white as the sunlit ground) */
  setLook(on: boolean): void {
    this.detailed = on;
    this.sky.color.setHex(on ? 0xe0f0ff : 0xffffff);
    this.sky.intensity = on ? 1.78 : 2.1;
    this.sky.groundColor.setHex(on ? 0xcabba6 : 0x7f9a86);
    this.sun.intensity = (on ? 2.55 : 2.2) * this.light.sunScale;
    // the hour's light (sky.ts): the sun's colour, the sky light half way to the hour's tint
    this.sun.color.setHex(this.light.sun);
    this.sky.color.lerp(new THREE.Color(this.light.skyTint), 0.5);
    this.sun.shadow.radius = on ? 1.65 : 1;
    this.sun.shadow.bias = on ? -0.00016 : -0.0004;
    this.area = "";
    this.sun.castShadow = on;
  }

  /** whether this frame draws the shadow map; `changed`: the map or the view on screen did */
  due(changed: boolean, growing: boolean, rising: boolean, now: number): boolean {
    // blocks that are appearing throw no shadows yet: the shadows are drawn once they stand (or every two seconds of a long loading)
    const shadows = this.stale || changed || (this.wasGrowing && !growing) || (this.wasRising && !rising);
    if (!this.wasRising) this.shadowsHeld = now;
    this.wasGrowing = growing;
    this.wasRising = rising;
    const hold = rising && now - this.shadowsHeld < SHADOWS_HELD_MS;
    if (!hold) this.shadowsHeld = now;
    this.stale = shadows && hold;
    return shadows && !hold;
  }

  /** the sun's shadow area follows the view: as large as the view, never larger than needed; `far`: the far view is wanted, `dragged`: the view is moving under a drag */
  place(t: { x: number; z: number }, camera: THREE.OrthographicCamera, far: boolean, dragged: boolean): void {
    // the area moves in steps of SHADOW_STEP cells and grows in steps too (with a step of margin), so while the view pans the shadow map
    // stays valid and is not drawn again on every frame
    // the far view covers more ground: its shadows reach further, a little softer
    const want = Math.min(far ? 360 : 220, SHADOW_HALF / Math.max(0.3, camera.zoom) * Math.max(1, camera.right / (VIEW_HEIGHT / 2)));
    // the step doubles for a wide area (zoomed out): panning there redraws the shadow map half as often; its margin (one step) makes
    // that area 3–8% wider, so far shadows are only that much softer
    const step = want >= 12 * SHADOW_STEP ? 2 * SHADOW_STEP : SHADOW_STEP;
    const sx = Math.round(t.x / step) * step;
    const sz = Math.round(t.z / step) * step;
    const half = Math.ceil(want / (2 * SHADOW_STEP)) * 2 * SHADOW_STEP + step;
    const area = `${sx},${sz},${half}`;
    if (area === this.area) return;
    // while the view is dragged the shadow map stays where it is as long as it still reaches well past the view: drawing it again costs
    // as much as a second frame, every few cells of the way. It catches up where the drag ends.
    const [ax = 0, az = 0, was] = this.area.split(",").map(Number);
    if (dragged && was === half && Math.abs(t.x - ax) < half / 4 && Math.abs(t.z - az) < half / 4) return;
    this.area = area;
    this.stale = true;
    this.sun.target.position.set(sx, 0, sz);
    // the hour turns the sun a little round the vertical (sky.ts daylight)
    const ox = this.detailed ? 0.88 : 0.55, oz = this.detailed ? -0.36 : 0.35;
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
}
