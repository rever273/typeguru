import * as THREE from "three";
import { soundAt } from "./worldSounds";
import { explorer } from "./explorer";

/**
 * D165: dolphins and, rarely, a whale leaping out of the open sea. Like the birds they move only in the "beautiful" look, and only in
 * the view, where no land lies within 10 cells (12 for a whale). The water is opaque, so a body below its surface is simply hidden.
 */

export interface SeaPlaces {
  /** a cell of open sea in the view, or null */
  spot(radius: number): THREE.Vector3 | null;
  /** a point in the view with no land within `radius` cells, and the chunks around are loaded */
  open(x: number, z: number, radius: number): boolean;
}

const MAX_DOLPHINS = 3;
const DOLPHIN_RADIUS = 10;
const WHALE_RADIUS = 12;
/** a dolphin's leap: seconds in the air, cells along, height above the water; then a dive of DIVE seconds over SWIM cells */
const LEAP = 1.0, LEAP_LENGTH = 2.6, LEAP_HEIGHT = 1.1, DIVE = 0.7, SWIM = 1.8;
const WHALE_TIME = 4.6;

/** a low-poly sea animal along +z (front), back up: a stretched body, a beak, a dorsal fin, flukes and two flippers */
function animal(o: { length: number; girth: number; fin: number; flukes: number; flipper: number; beak: number }): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const body = new THREE.SphereGeometry(1, 12, 8);
  body.scale(o.girth, o.girth * 0.92, o.length / 2);
  parts.push(body);
  if (o.beak) parts.push(new THREE.ConeGeometry(o.girth * 0.3, o.beak, 6).rotateX(Math.PI / 2).translate(0, -o.girth * 0.15, o.length / 2 + o.beak * 0.3));
  const tri = (a: number[], b: number[], c: number[]) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute([...a, ...b, ...c, ...a, ...c, ...b], 3));
    return g;
  };
  const top = o.girth * 0.85;
  parts.push(tri([0, top, o.length * 0.12], [0, top, -o.length * 0.12], [0, top + o.fin, -o.length * 0.2]));
  const tail = -o.length / 2;
  for (const s of [-1, 1]) {
    parts.push(tri([0, 0, tail + 0.05], [s * o.flukes, 0, tail - o.flukes * 0.55], [s * o.flukes * 0.3, 0, tail - o.flukes * 0.25]));
    parts.push(tri([s * o.girth * 0.8, -o.girth * 0.4, o.length * 0.22], [s * o.girth * 0.8, -o.girth * 0.4, o.length * 0.08], [s * (o.girth + o.flipper), -o.girth * 0.75, o.length * 0.02]));
  }
  // one non-indexed geometry with its own normals, so an animal is one draw
  const flat = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  const pos: number[] = [];
  for (const g of flat) pos.push(...Array.from(g.getAttribute("position").array as ArrayLike<number>));
  for (const g of new Set([...parts, ...flat])) g.dispose();
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  out.computeVertexNormals();
  return out;
}

const UP = new THREE.Vector3(0, 1, 0);
const SIDE = new THREE.Vector3(1, 0, 0);
const FRONT = new THREE.Vector3(0, 0, 1);

export class SeaLife {
  readonly group = new THREE.Group();
  private readonly dolphins: THREE.InstancedMesh;
  private readonly whale: THREE.Mesh;
  private readonly materials: THREE.Material[] = [];
  private readonly rings: Array<{ mesh: THREE.Mesh; material: THREE.MeshBasicMaterial; age: number; life: number; size: number }> = [];
  private pod: { from: THREE.Vector3; dir: THREE.Vector3; t: number; jumps: number; members: Array<{ side: number; delay: number; splashed: number }> } | null = null;
  private breach: { at: THREE.Vector3; dir: THREE.Vector3; t: number; splashed: number } | null = null;
  private podWait = 25 + Math.random() * 35;
  private whaleWait = 300 + Math.random() * 300;

  constructor(private readonly waterY: number) {
    const dolphinMaterial = new THREE.MeshLambertMaterial({ color: 0x7d93a6 });
    const whaleMaterial = new THREE.MeshLambertMaterial({ color: 0x3e4b58 });
    this.materials.push(dolphinMaterial, whaleMaterial);
    this.dolphins = new THREE.InstancedMesh(animal({ length: 1.15, girth: 0.15, fin: 0.17, flukes: 0.2, flipper: 0.1, beak: 0.16 }), dolphinMaterial, MAX_DOLPHINS);
    this.dolphins.count = 0;
    this.dolphins.frustumCulled = false;
    this.whale = new THREE.Mesh(animal({ length: 4.8, girth: 0.62, fin: 0.18, flukes: 0.9, flipper: 1.3, beak: 0 }), whaleMaterial);
    this.whale.visible = false;
    this.group.add(this.dolphins, this.whale);
    const ring = new THREE.RingGeometry(0.55, 1, 28).rotateX(-Math.PI / 2);
    for (let i = 0; i < 8; i++) {
      const material = new THREE.MeshBasicMaterial({ color: 0xf4fbff, transparent: true, opacity: 0, depthWrite: false });
      const mesh = new THREE.Mesh(ring, material);
      mesh.visible = false;
      this.group.add(mesh);
      this.rings.push({ mesh, material, age: 0, life: 1, size: 1 });
    }
  }

  /** a widening ring of foam on the water */
  private splash(x: number, z: number, size: number, life = 1.1): void {
    soundAt("splash", x, z);
    const r = this.rings.find((r) => !r.mesh.visible) ?? this.rings[0]!;
    r.mesh.position.set(x, this.waterY + 0.02, z);
    r.mesh.visible = true;
    Object.assign(r, { age: 0, life, size });
  }

  /** a way through open sea: a spot in the view and a direction whose two ends are open too */
  private way(places: SeaPlaces, radius: number, half: number): { centre: THREE.Vector3; dir: THREE.Vector3 } | null {
    const centre = places.spot(radius);
    if (!centre) return null;
    for (let i = 0; i < 6; i++) {
      const a = Math.random() * Math.PI * 2;
      const dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
      const end = (s: number) => centre.clone().addScaledVector(dir, s * half);
      const [a0, a1] = [end(-1), end(1)];
      if (places.open(Math.round(a0.x), Math.round(a0.z), radius) && places.open(Math.round(a1.x), Math.round(a1.z), radius)) return { centre, dir };
    }
    return null;
  }

  update(dt: number, places: SeaPlaces): void {
    this.updatePod(dt, places);
    this.updateWhale(dt, places);
    for (const r of this.rings) {
      if (!r.mesh.visible) continue;
      r.age += dt;
      const k = r.age / r.life;
      if (k >= 1) {
        r.mesh.visible = false;
        continue;
      }
      r.mesh.scale.setScalar(r.size * (0.35 + 0.9 * k));
      r.material.opacity = 0.75 * (1 - k) * (1 - k);
    }
  }

  private updatePod(dt: number, places: SeaPlaces): void {
    if (!this.pod) {
      this.podWait -= dt;
      if (this.podWait > 0) return;
      const jumps = 1 + Math.floor(Math.random() * 3);
      const span = jumps * (LEAP_LENGTH + SWIM);
      const way = this.way(places, DOLPHIN_RADIUS, span / 2 + 0.5);
      if (!way) {
        this.podWait = 6;
        return;
      }
      const n = 1 + Math.floor(Math.random() * MAX_DOLPHINS);
      const members = Array.from({ length: n }, (_, i) => ({ side: i === 0 ? 0 : (i % 2 ? 0.8 : -0.8) + (Math.random() - 0.5) * 0.3, delay: i === 0 ? 0 : 0.15 + Math.random() * 0.45, splashed: -1 }));
      explorer.see("dolphin");
      this.pod = { from: way.centre.clone().addScaledVector(way.dir, -span / 2), dir: way.dir, t: 0, jumps, members };
    }
    const p = this.pod;
    p.t += dt;
    const cycle = LEAP + DIVE;
    const side = new THREE.Vector3(-p.dir.z, 0, p.dir.x);
    const yaw = new THREE.Quaternion().setFromAxisAngle(UP, Math.atan2(p.dir.x, p.dir.z));
    const m = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const one = new THREE.Vector3(1, 1, 1);
    let drawn = 0;
    let busy = false;
    for (const b of p.members) {
      const u = p.t - b.delay;
      const k = Math.floor(u / cycle);
      if (u < 0 || k < p.jumps) busy = true;
      if (u < 0 || k >= p.jumps) continue;
      const within = u - k * cycle;
      if (within >= LEAP) continue;
      const s = within / LEAP;
      const rise = LEAP_HEIGHT + 0.5;
      pos.copy(p.from).addScaledVector(p.dir, k * (LEAP_LENGTH + SWIM) + s * LEAP_LENGTH).addScaledVector(side, b.side);
      pos.y = this.waterY - 0.5 + rise * 4 * s * (1 - s);
      if (b.splashed < k * 2 && s > 0.12) {
        b.splashed = k * 2;
        this.splash(pos.x, pos.z, 0.55);
      } else if (b.splashed < k * 2 + 1 && s > 0.86) {
        b.splashed = k * 2 + 1;
        this.splash(pos.x, pos.z, 0.6);
      }
      const pitch = Math.atan2(rise * 4 * (1 - 2 * s), LEAP_LENGTH);
      q.copy(yaw).multiply(new THREE.Quaternion().setFromAxisAngle(SIDE, -pitch));
      this.dolphins.setMatrixAt(drawn++, m.compose(pos, q, one));
    }
    this.dolphins.count = drawn;
    this.dolphins.instanceMatrix.needsUpdate = true;
    if (!busy) {
      this.pod = null;
      this.podWait = 50 + Math.random() * 60;
    }
  }

  private updateWhale(dt: number, places: SeaPlaces): void {
    if (!this.breach) {
      this.whaleWait -= dt;
      if (this.whaleWait > 0) return;
      const way = this.way(places, WHALE_RADIUS, 4);
      if (!way) {
        this.whaleWait = 20;
        return;
      }
      explorer.see("whale");
      soundAt("whale", way.centre.x, way.centre.z);
      this.breach = { at: way.centre.addScaledVector(way.dir, -1.5), dir: way.dir, t: 0, splashed: 0 };
    }
    const w = this.breach;
    w.t += dt;
    const u = w.t / WHALE_TIME;
    if (u >= 1) {
      this.breach = null;
      this.whale.visible = false;
      this.whaleWait = 480 + Math.random() * 480;
      return;
    }
    // rises steeply, arcs over and falls back on its side
    const e = u * u * (3 - 2 * u);
    this.whale.visible = true;
    this.whale.position.copy(w.at).addScaledVector(w.dir, 3 * e);
    this.whale.position.y = this.waterY - 3.4 + 5.4 * 4 * u * (1 - u);
    const pitch = THREE.MathUtils.degToRad(72 - 95 * e);
    const roll = THREE.MathUtils.degToRad(110 * e);
    this.whale.quaternion.setFromAxisAngle(UP, Math.atan2(w.dir.x, w.dir.z))
      .multiply(new THREE.Quaternion().setFromAxisAngle(SIDE, -pitch))
      .multiply(new THREE.Quaternion().setFromAxisAngle(FRONT, roll));
    const { x, z } = this.whale.position;
    if (w.splashed === 0 && u > 0.12) {
      w.splashed = 1;
      this.splash(x, z, 1.8, 1.6);
    } else if (w.splashed === 1 && u > 0.8) {
      w.splashed = 2;
      this.splash(x, z, 2.6, 2.0);
      this.splash(x, z, 1.4, 1.3);
    }
  }

  dispose(): void {
    this.dolphins.geometry.dispose();
    this.whale.geometry.dispose();
    this.rings[0]?.mesh.geometry.dispose();
    for (const r of this.rings) r.material.dispose();
    for (const m of this.materials) m.dispose();
  }
}
