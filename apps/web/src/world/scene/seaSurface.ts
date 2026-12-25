import * as THREE from "three";
import { WATER_Y } from "./blockMap";
import { CoastMask } from "../coast";
import { waterTexture } from "../textures";
import { coastalWater } from "../water";

/** The sea of TypeWorld: one quad that follows the camera, its shallows painted from the loaded land (coast.ts) and its drift. */

/** the sea quad, in cells: wider than the farthest view (D165: the dark far sea made its edge show at the widest zoom) */
const WATER_SIZE = 2400;
/** the longest newly painted shallows wait for the rest of theirs */
const COAST_HELD_MS = 700;

export class SeaSurface {
  readonly mesh: THREE.Mesh;
  readonly coast = new CoastMask();
  private readonly map: THREE.CanvasTexture;
  private readonly look: ReturnType<typeof coastalWater>;
  /** since when painted shallows wait to be shown (0: none), and the window they were last shown for */
  private coastHeld = 0;
  private coastWindow = "";

  constructor() {
    this.map = waterTexture();
    this.look = coastalWater(this.map, this.coast);
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.look.material);
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.scale.set(WATER_SIZE, WATER_SIZE, 1);
    this.map.repeat.set(WATER_SIZE / 10, WATER_SIZE / 10);
    this.mesh.position.y = WATER_Y;
    this.mesh.renderOrder = -1;
  }

  /** the shallows round this point; true while some are still to be painted */
  paint(x: number, z: number): boolean {
    this.coast.center(x, z);
    const coast = this.coast.update();
    // the shallows of new ground are painted chunk by chunk over a few frames: shown together, so no squares run over the sea (and the picture
    // goes to the graphics card once, not every frame); a moved window must be shown at once
    if (coast.changed && !this.coastHeld) this.coastHeld = performance.now();
    const window = `${this.coast.x},${this.coast.z},${this.coast.farDataX},${this.coast.farDataZ}`;
    if (this.coastHeld && (!coast.pending || window !== this.coastWindow || performance.now() - this.coastHeld > COAST_HELD_MS)) {
      this.coastHeld = 0;
      this.coastWindow = window;
      this.look.updateOrigin();
      this.look.texture.needsUpdate = true;
    }
    return coast.pending;
  }
  /** the water follows the camera in whole tiles, so its ripples stay put */
  follow(x: number, z: number): void {
    this.mesh.position.x = Math.round(x / 10) * 10;
    this.mesh.position.z = Math.round(z / 10) * 10;
  }
  drift(t: number): void {
    this.map.offset.set(t * 0.012, Math.sin(t * 0.35) * 0.008);
    this.look.setTime(t);
  }
  /** `footprint`: the ground one CSS pixel covers */
  setView(polar: number, footprint: number): void {
    this.look.setViewAngle(polar);
    this.look.setFootprint(footprint);
  }
  setShadows(on: boolean): void {
    this.mesh.receiveShadow = on;
    (this.mesh.material as THREE.Material).needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.map.dispose();
    this.look.texture.dispose();
    this.look.farTexture.dispose();
  }
}
