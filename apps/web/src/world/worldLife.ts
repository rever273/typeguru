import * as THREE from "three";
import { blockType } from "@typeguru/core";
import { cornerOf } from "./corners";
import { StreetLife } from "./streetLife";
import type { Block } from "./engine";
import type { WorldCrowd } from "../api";
import type { Walkers } from "./walkers";

type Lookup = (x: number, y: number, z: number) => Block | undefined;
type Event = "speed" | "accuracy" | "letter";
const roofs = (b?: Block) => b && blockType(b.type)?.shape === "roof";
const cube = () => new THREE.BoxGeometry();

export function sphereSpark(out: THREE.Vector3, i: number, count: number, radius: number, fall: number): void {
  const angle = i * 2.4;
  const height = ((i + 0.5) / count) * 2 - 1;
  const r = radius * Math.sqrt(1 - height * height);
  out.set(r * Math.cos(angle), height * radius - fall, r * Math.sin(angle));
}

/** Four distinct roof cells connected by edges. A 2x2 patch can turn twice. */
export function roofRoute(start: Block, at: Lookup): Block[] | undefined {
  const route: Block[] = [];
  function extend(b: Block): boolean {
    if (at(b.x, b.y + 1, b.z) || route.includes(b)) return false;
    route.push(b);
    if (route.length === 4) return true;
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const next = at(b.x + dx, b.y, b.z + dz);
      if (next && roofs(next) && extend(next)) return true;
    }
    route.pop();
    return false;
  }
  return extend(start) ? route : undefined;
}

function roofHeight(b: Block, x: number, z: number, at: Lookup) {
  const a = b.rot * Math.PI / 2;
  const rise = -(x - b.x) * Math.sin(a) - (z - b.z) * Math.cos(a);
  const c = cornerOf(b, at);
  if (!c) return rise;
  const across = c.side * ((x - b.x) * Math.cos(a) - (z - b.z) * Math.sin(a));
  return c.kind === "outer" ? Math.min(rise, across) : Math.max(rise, across);
}

export class WorldLife {
  readonly group = new THREE.Group();
  private readonly roofs = new Set<Block>();
  private readonly street = new StreetLife();
  private readonly cat = new THREE.InstancedMesh(cube(), new THREE.MeshLambertMaterial(), 11);
  private readonly sparks = new THREE.InstancedMesh(cube(), new THREE.MeshBasicMaterial(), 48);
  private readonly pose = new THREE.Object3D();
  private readonly tint = new THREE.Color();
  private readonly last = { speed: 0, accuracy: 0, letter: 0 };
  private readonly pending = new Set<Event>();
  private route?: Block[];
  private catTime = -20 - Math.random() * 40;
  private burst = 0;
  private ring = false;
  private retry = 0;

  constructor() {
    this.group.add(this.street.mesh);
    for (const mesh of [this.cat, this.sparks]) {
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.group.add(mesh);
    }
  }

  edit(b: Block, added: boolean) {
    this.street.edit(b, added);
    if (!roofs(b)) return;
    if (added) this.roofs.add(b);
    else this.roofs.delete(b);
  }

  notify(events: WorldCrowd["events"]) {
    for (const kind of ["speed", "accuracy", "letter"] as const) {
      const time = events?.[kind] ?? 0;
      if (time > this.last[kind]) {
        this.last[kind] = time;
        this.pending.add(kind);
      }
    }
  }

  /** the look is off: no cat and no sparks left in the air */
  clear() {
    this.street.clear();
    this.cat.visible = this.sparks.visible = false;
    this.route = undefined;
    this.burst = 0;
    if (this.catTime >= 0) this.catTime = -20 - Math.random() * 40;
  }

  /** `close`: the view is near enough to see a cat (it neither comes nor stays when it is not) */
  update(dt: number, camera: THREE.Camera, at: Lookup, walkers: Walkers, land: () => THREE.Vector3 | undefined, close = true) {
    this.retry -= dt;
    if (this.pending.size && this.retry <= 0) {
      this.retry = 1;
      if (this.pending.has("letter") && walkers.applaud()) this.pending.delete("letter");
      if (this.burst <= 0 && (this.pending.has("speed") || this.pending.has("accuracy"))) {
        const origin = land();
        if (origin) {
          this.ring = !this.pending.has("speed");
          this.pending.delete(this.ring ? "accuracy" : "speed");
          this.sparks.position.copy(origin);
          this.burst = 2;
        }
      }
    }
    if (this.burst > 0) this.firework(dt, camera);
    if (close) this.street.update(dt, camera, at);
    else this.street.mesh.visible = false; // Pause traffic in overview, preserving routes and positions.
    this.catTime += dt;
    if (this.catTime < 0) return;
    if (!this.route && close) {
      const p = new THREE.Vector3();
      let seen = 0;
      for (const b of this.roofs) {
        p.set(b.x, b.y + 0.5, b.z).project(camera);
        if (Math.abs(p.x) > 0.92 || Math.abs(p.y) > 0.92 || p.z > 1) continue;
        const path = roofRoute(b, at);
        if (path && Math.random() * ++seen < 1) this.route = path;
      }
    }
    const route = this.route;
    if (!route || !close || route.some(b => !this.roofs.has(b) || at(b.x, b.y + 1, b.z)) || this.catTime > 6.9) {
      this.cat.visible = false;
      this.route = undefined;
      this.catTime = -30 - Math.random() * 60;
      return;
    }
    const t = this.catTime;
    const cat = this.cat;
    cat.visible = true;
    const i0 = Math.min(2, Math.floor(t / 2));
    const b = route[i0]!, end = route[i0 + 1]!;
    const dx = end.x - b.x, dz = end.z - b.z;
    const jump = Math.max(0, (t - 6) / 0.9);
    const u = Math.min(1, t / 2 - i0);
    const x = b.x + dx * u, z = b.z + dz * u;
    const a = roofHeight(b, x, z, at), h = roofHeight(end, x, z, at);
    const level = THREE.MathUtils.lerp(a, h, THREE.MathUtils.smoothstep(u, 0.34, 0.66));
    const hop = Math.min(0.55, Math.abs(a - h) * 0.55) * Math.sin(Math.PI * u);
    cat.position.set(x + dx * jump * 1.45, b.y + 0.5 + level + hop + 3.6 * jump - 5.4 * jump * jump, z + dz * jump * 1.45);
    cat.rotation.y = Math.atan2(-dz, dx);
    cat.rotation.z = jump ? 0.55 - jump * 1.5 : 0;
    cat.scale.setScalar(Math.min(1, t * 3));
    let i = 0;
    const part = (x: number, y: number, z: number, w: number, h: number, d: number, colour: number, tilt = 0) => {
      this.pose.position.set(x, y, z);
      this.pose.scale.set(w, h, d);
      this.pose.rotation.set(0, 0, tilt);
      this.pose.updateMatrix();
      cat.setMatrixAt(i, this.pose.matrix);
      cat.setColorAt(i++, this.tint.setHex(colour));
    };
    part(0, 0.145, 0, 0.25, 0.125, 0.12, 0xd77934);
    part(0.126, 0.22, 0, 0.135, 0.135, 0.146, 0xffa24c);
    part(-0.15, 0.23, 0, 0.036, 0.21, 0.036, 0x874728, 0.35 + Math.sin(t * 3) * 0.22);
    for (const side of [-1, 1]) {
      part(0.107, 0.30, side * 0.05, 0.05, 0.052, 0.04, 0x874728);
      part(0.196, 0.23, side * 0.035, 0.012, 0.025, 0.02, 0x231c29);
      for (const leg of [-1, 1]) {
        const slope = jump ? 0 : level - roofHeight(u < 0.5 ? b : end, x - side * dz * 0.042, z + side * dx * 0.042, at);
        part(leg * 0.081, 0.068 - slope / 2, side * 0.042, 0.044, 0.135 + slope, 0.036, 0xffdeb0,
          leg * side * 0.31 * Math.sin(t * 12));
      }
    }
    cat.instanceMatrix.needsUpdate = true;
    cat.instanceColor!.needsUpdate = true;
  }

  private firework(dt: number, camera: THREE.Camera) {
    this.burst -= dt;
    const mesh = this.sparks;
    mesh.visible = this.burst > 0;
    const t = 1 - this.burst / 2;
    const radius = 2.1 * (1 - (1 - t) ** 3);
    // the accuracy burst is two rings turned to face the view (seen edge-on they would be a line); the speed burst is a ball
    if (this.ring) mesh.quaternion.copy(camera.quaternion);
    else mesh.quaternion.identity();
    for (let i = 0; i < mesh.count; i++) {
      const a = this.ring ? i * Math.PI / 12 : i * 2.4;
      if (this.ring) {
        const r = radius * (i >= 24 ? 0.6 : 1);
        this.pose.position.set(r * Math.cos(a), r * Math.sin(a) - t * t, 0);
      } else sphereSpark(this.pose.position, i, mesh.count, radius, t * t);
      this.pose.scale.setScalar(Math.max(0.001, 0.115 * (1 - t)));
      this.pose.rotation.set(a, t, 0);
      this.pose.updateMatrix();
      mesh.setMatrixAt(i, this.pose.matrix);
      mesh.setColorAt(i, this.tint.setHex(this.ring ? (i < 24 ? 0x50ffe0 : 0xeeeeff) : (i % 3 ? 0xffb526 : 0xff577e)));
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor!.needsUpdate = true;
  }

  dispose() {
    this.street.dispose();
    for (const mesh of [this.cat, this.sparks]) {
      mesh.dispose();
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }
}
