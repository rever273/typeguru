import * as THREE from "three";
import { blockType } from "@typeguru/core";
import { cornerOf } from "./corners";
import type { Block } from "./engine";
import type { WorldCrowd } from "../api";
import type { Walkers } from "./walkers";

type Lookup = (x: number, y: number, z: number) => Block | undefined;
type Event = "speed" | "accuracy" | "letter";
const roofs = (b?: Block) => b && blockType(b.type)?.shape === "roof";
const cube = () => new THREE.BoxGeometry();

export class WorldLife {
  readonly group = new THREE.Group();
  private readonly roofs = new Set<Block>();
  private readonly cat = new THREE.InstancedMesh(cube(), new THREE.MeshLambertMaterial(), 11);
  private readonly sparks = new THREE.InstancedMesh(cube(), new THREE.MeshBasicMaterial(), 48);
  private readonly pose = new THREE.Object3D();
  private readonly tint = new THREE.Color();
  private readonly last = { speed: 0, accuracy: 0, letter: 0 };
  private readonly pending = new Set<Event>();
  private roof?: Block;
  private catTime = -20 - Math.random() * 40;
  private burst = 0;
  private ring = false;
  private retry = 0;

  constructor() {
    for (const mesh of [this.cat, this.sparks]) {
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.group.add(mesh);
    }
  }

  edit(b: Block, added: boolean) {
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
    this.cat.visible = this.sparks.visible = false;
    this.roof = undefined;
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
    this.catTime += dt;
    if (this.catTime < 0) return;
    if (!this.roof && close) {
      const p = new THREE.Vector3();
      let seen = 0;
      for (const b of this.roofs) {
        p.set(b.x, b.y + 0.5, b.z).project(camera);
        if (Math.abs(p.x) > 0.92 || Math.abs(p.y) > 0.92 || p.z > 1 || at(b.x, b.y + 1, b.z) || cornerOf(b, at)) continue;
        if (Math.random() * ++seen < 1) this.roof = b;
      }
    }
    const b = this.roof;
    if (!b || !close || !this.roofs.has(b) || at(b.x, b.y + 1, b.z) || cornerOf(b, at) || this.catTime > 12) {
      this.cat.visible = false;
      this.roof = undefined;
      this.catTime = -30 - Math.random() * 60;
      return;
    }
    const t = this.catTime;
    const cat = this.cat;
    cat.visible = true;
    const angle = b.rot * Math.PI / 2;
    const x = 0.29 * Math.sin(t * 1.65);
    cat.position.set(b.x + x * Math.cos(angle), b.y + 0.5, b.z - x * Math.sin(angle));
    cat.rotation.y = angle + (Math.cos(t * 1.65) < 0 ? Math.PI : 0);
    cat.scale.setScalar(Math.min(1, t * 3, (12 - t) * 3));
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
        const slope = side * Math.sign(Math.cos(t * 1.65)) * 0.042;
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
      const h = this.ring ? 0 : (i + 0.5) / 24 - 1;
      const r = radius * (this.ring && i >= 24 ? 0.6 : Math.sqrt(1 - h * h));
      if (this.ring) this.pose.position.set(r * Math.cos(a), r * Math.sin(a) - t * t, 0);
      else this.pose.position.set(r * Math.cos(a), h * radius - t * t, r * Math.sin(a));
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
    for (const mesh of [this.cat, this.sparks]) {
      mesh.dispose();
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }
}
