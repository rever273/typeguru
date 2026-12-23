import * as THREE from "three";
import { soundAt } from "./worldSounds";
import { explorer } from "./explorer";

/**
 * D230: the rarest sight of the sea. The water boils and something growls below, six arms and a head with two yellow eyes come up, look at the
 * player for a while and sink again; beside a sailing ship when one is in view (it does the ship no harm). It moves with the birds' loop
 * like the whale (seaLife.ts), only in the "beautiful" look. The water is opaque, so what is below it is simply hidden.
 */

const ARMS = 6;
const LINKS = 13;
const LINK = 0.4;
/** seconds: boiling water before the first arm, the moment it starts to sink, and the end */
const BOIL = 2.4;
const SINK = 24;
const END = 27.5;
const ROAR_S = 2.2;
/** no ship steers nearer than this, and a click within the head and arms counts */
const ROOM = 5;
const HEAD = 0x7b3350;

const ease = (u: number): number => THREE.MathUtils.smoothstep(u, 0, 1);

export class Kraken {
  readonly group = new THREE.Group();
  private readonly arms: THREE.InstancedMesh;
  private readonly suckers: THREE.InstancedMesh;
  private readonly head = new THREE.Group();
  private readonly lids: THREE.Mesh[] = [];
  private readonly eye = new THREE.MeshBasicMaterial({ color: 0xffd23a });
  private readonly materials: THREE.Material[] = [this.eye];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly rings: Array<{ mesh: THREE.Mesh; material: THREE.MeshBasicMaterial; age: number; life: number; size: number }> = [];
  private readonly shape: Array<{ angle: number; curl: number; phase: number; delay: number; length: number }> = [];
  private visit: { t: number; up: boolean[]; growls: number; foam: number } | null = null;
  /** seconds left of the answer to a click: it growls, rears up and beats the water */
  private roar = 0;
  /** the first one after ten to twenty minutes, then less often than any other sight */
  private wait = 600 + Math.random() * 600;

  constructor(private readonly waterY: number) {
    const mat = (color: number) => {
      const m = new THREE.MeshLambertMaterial({ color, flatShading: true });
      this.materials.push(m);
      return m;
    };
    const geometry = <G extends THREE.BufferGeometry>(g: G): G => {
      this.geometries.push(g);
      return g;
    };
    this.arms = new THREE.InstancedMesh(geometry(new THREE.CylinderGeometry(0.84, 1, 1.25, 7)), mat(0x8c3d58), ARMS * LINKS);
    this.suckers = new THREE.InstancedMesh(geometry(new THREE.SphereGeometry(1, 6, 4)), mat(0xf0c3ae), ARMS * LINKS);
    for (const m of [this.arms, this.suckers]) {
      m.frustumCulled = false;
      this.group.add(m);
    }
    const put = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
      const mesh = new THREE.Mesh(geometry(g), m);
      mesh.position.set(x, y, z);
      this.head.add(mesh);
      return mesh;
    };
    // the head looks along +z: a tall mantle leaning back, a brow, two eyes with slits and lids, a few pale spots
    const skin = mat(HEAD);
    put(new THREE.SphereGeometry(1, 12, 9).scale(1.15, 1.6, 1.15).rotateX(-0.28), skin, 0, 0.75, -0.3);
    put(new THREE.SphereGeometry(1, 10, 6).scale(1.3, 0.62, 1.1), skin, 0, 0, 0.1);
    const spot = mat(0xb8627a);
    for (const [x, y, z, r] of [[0.45, 1.75, 0.42, 0.2], [-0.35, 2.0, 0.2, 0.15], [-0.75, 1.35, 0.35, 0.17], [0.05, 1.35, 0.8, 0.13]] as const) put(new THREE.SphereGeometry(r, 7, 5), spot, x, y, z);
    const pupil = new THREE.MeshBasicMaterial({ color: 0x1a0d12 });
    this.materials.push(pupil);
    for (const s of [-1, 1]) {
      put(new THREE.SphereGeometry(0.3, 10, 8), this.eye, s * 0.56, 0.52, 0.82);
      put(new THREE.BoxGeometry(0.09, 0.34, 0.1), pupil, s * 0.6, 0.52, 1.1);
      put(new THREE.BoxGeometry(0.72, 0.2, 0.42).rotateZ(s * 0.34), skin, s * 0.58, 0.86, 0.9);
      const lid = put(new THREE.SphereGeometry(0.34, 10, 8), skin, s * 0.56, 0.52, 0.82);
      lid.visible = false;
      this.lids.push(lid);
    }
    this.group.add(this.head);
    const ring = geometry(new THREE.RingGeometry(0.72, 1, 28).rotateX(-Math.PI / 2));
    for (let i = 0; i < 8; i++) {
      const material = new THREE.MeshBasicMaterial({ color: 0xf4fbff, transparent: true, opacity: 0, depthWrite: false });
      this.materials.push(material);
      const mesh = new THREE.Mesh(ring, material);
      mesh.visible = false;
      this.group.add(mesh);
      this.rings.push({ mesh, material, age: 0, life: 1, size: 1 });
    }
    this.group.visible = false;
  }

  get awake(): boolean {
    return this.visit !== null;
  }
  /** a cell too near for a ship */
  near(x: number, z: number): boolean {
    return this.visit !== null && Math.hypot(x - this.group.position.x, z - this.group.position.z) < ROOM;
  }

  /** a click on it: true when the ray passes within its size (nearer than `limit`) */
  poke(ray: THREE.Ray, limit: number): boolean {
    const v = this.visit;
    if (!v || v.t < BOIL + 1 || v.t > SINK || this.roar > 0) return false;
    const centre = new THREE.Vector3(this.group.position.x, this.waterY + 1.2, this.group.position.z);
    if (ray.distanceSqToPoint(centre) > 2.6 * 2.6 || ray.origin.distanceTo(centre) > limit) return false;
    this.roar = ROAR_S;
    soundAt("kraken", centre.x, centre.z);
    for (let i = 0; i < 3; i++) this.foam(Math.random() * Math.PI * 2, 2.2, 1.5, 1.4);
    return true;
  }

  /** a widening ring of foam round a point `far` from the middle */
  private foam(angle: number, far: number, size: number, life: number): void {
    const r = this.rings.find((r) => !r.mesh.visible);
    if (!r) return;
    r.mesh.position.set(Math.cos(angle) * far, 0.02 + this.rings.indexOf(r) * 0.002, Math.sin(angle) * far);
    r.mesh.visible = true;
    Object.assign(r, { age: 0, life, size });
  }

  /** `place`: a point of open sea in the view, or null; `facing`: the way from the view's middle to the camera (an angle about y, 0 along +z) */
  update(dt: number, time: number, place: () => THREE.Vector3 | null, facing: number): void {
    if (!this.visit) {
      this.wait -= dt;
      if (this.wait > 0) return;
      const at = place();
      if (!at) {
        this.wait = 15;
        return;
      }
      this.group.position.set(at.x, this.waterY, at.z);
      this.group.visible = true;
      this.head.rotation.y = facing;
      // arms all round, none right in front of the eyes; some curl out and down, some up and in
      this.shape.length = 0;
      for (let i = 0; i < ARMS; i++) {
        this.shape.push({
          angle: Math.PI / 2 - facing + ((i + 0.5) / ARMS) * Math.PI * 2 + (Math.random() - 0.5) * 0.3,
          curl: i % 2 ? 2.5 + Math.random() * 0.8 : -2.1 - Math.random() * 0.8,
          phase: Math.random() * 6, delay: i * 0.3 + Math.random() * 0.3, length: 0.85 + Math.random() * 0.3,
        });
      }
      this.visit = { t: 0, up: this.shape.map(() => false), growls: 0, foam: 0 };
      explorer.see("kraken");
    }
    const v = this.visit;
    v.t += dt;
    this.roar = Math.max(0, this.roar - dt);
    if (v.t >= END) {
      this.clear();
      this.wait = 1500 + Math.random() * 1200;
      return;
    }
    const { x, z } = this.group.position;
    // a growl from below before anything is seen, and another while it looks about
    if (v.growls < 2 && v.t > [0.3, 13][v.growls]!) {
      v.growls++;
      soundAt("kraken", x, z);
    }
    if ((v.foam -= dt) <= 0) {
      const boiling = v.t < BOIL + 2.5 || v.t > SINK;
      v.foam = boiling ? 0.32 : 0.9;
      this.foam(Math.random() * Math.PI * 2, boiling ? Math.random() * 1.8 : 1.2 + Math.random(), boiling ? 1.1 : 0.8, boiling ? 1.2 : 1.6);
    }
    const rear = this.roar > 0 ? Math.sin(Math.PI * (1 - this.roar / ROAR_S)) : 0;
    const sink = ease((v.t - SINK) / 2.6);

    const headUp = ease((v.t - BOIL - 1.1) / 2.4) * (1 - sink);
    this.head.position.y = -3.1 + 3.2 * headUp + Math.sin(time * 1.1) * 0.08 + rear * 0.55;
    const off = Math.atan2(Math.sin(facing - this.head.rotation.y), Math.cos(facing - this.head.rotation.y));
    this.head.rotation.y += off * Math.min(1, dt * 1.5);
    this.head.rotation.z = Math.sin(time * 0.7) * 0.06 + rear * Math.sin(time * 26) * 0.04;
    for (const lid of this.lids) lid.visible = time % 4.3 < 0.14 && !rear;
    this.eye.color.setHex(rear > 0.15 ? 0xff5a2a : 0xffd23a);

    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const [out, side, dir, belly, pos, middle, size] = Array.from({ length: 7 }, () => new THREE.Vector3()) as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
    this.shape.forEach((a, i) => {
      const rise = ease((v.t - BOIL - a.delay) / 1.9) * (1 - ease((v.t - SINK - a.delay * 0.4) / 2.2));
      if (!v.up[i] && rise > 0.12) {
        v.up[i] = true;
        soundAt("splash", x, z);
        this.foam(a.angle, 1.9, 1, 1.2);
      }
      out.set(Math.cos(a.angle), 0, Math.sin(a.angle));
      side.set(-out.z, 0, out.x);
      pos.copy(out).multiplyScalar(1.75);
      pos.y = -0.35 - (1 - rise) * 5.6;
      for (let n = 0; n < LINKS; n++) {
        const u = n / (LINKS - 1);
        // the lean from upright: out of the water a little outwards, then the curl; a wave runs from the root to the tip
        const lean = 0.3 + a.curl * u ** 1.7 * (1 - rear * 0.55) + Math.sin(time * (1.3 + rear * 4) + a.phase - u * 3) * (0.1 + 0.3 * u);
        const sway = Math.sin(time * 0.9 + a.phase * 2 - u * 2.4) * 0.35 * u;
        dir.copy(up).multiplyScalar(Math.cos(lean)).addScaledVector(out, Math.sin(lean)).addScaledVector(side, sway).normalize();
        const long = LINK * a.length * (1 - u * 0.25);
        const thick = 0.36 * (1 - u * 0.82);
        middle.copy(pos).addScaledVector(dir, long / 2);
        q.setFromUnitVectors(up, dir);
        this.arms.setMatrixAt(i * LINKS + n, m.compose(middle, q, size.set(thick, long, thick)));
        // the suckers sit on the inside of the curl
        belly.copy(out).multiplyScalar(Math.cos(lean)).addScaledVector(up, -Math.sin(lean)).multiplyScalar(Math.sign(a.curl));
        middle.addScaledVector(belly, thick * 0.86);
        this.suckers.setMatrixAt(i * LINKS + n, m.compose(middle, q, size.setScalar(thick * 0.42)));
        pos.addScaledVector(dir, long);
      }
    });
    this.arms.instanceMatrix.needsUpdate = this.suckers.instanceMatrix.needsUpdate = true;

    for (const r of this.rings) {
      if (!r.mesh.visible) continue;
      r.age += dt;
      const k = r.age / r.life;
      if (k >= 1) {
        r.mesh.visible = false;
        continue;
      }
      r.mesh.scale.setScalar(r.size * (0.3 + 0.9 * k));
      r.material.opacity = 0.7 * (1 - k) * (1 - k);
    }
  }

  /** gone at once; one that was up comes again later */
  clear(): void {
    if (this.visit) this.wait = 120;
    this.visit = null;
    this.roar = 0;
    this.group.visible = false;
    for (const r of this.rings) r.mesh.visible = false;
  }
  dispose(): void {
    this.arms.dispose();
    this.suckers.dispose();
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
  }
}
