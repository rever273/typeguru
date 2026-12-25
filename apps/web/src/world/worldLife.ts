import * as THREE from "three";
import { soundAt } from "./worldSounds";
import { explorer } from "./explorer";
import { blockType } from "@typeguru/core";
import { WORLD_LESSON_FIREWORK_COOLDOWN_MS, type WorldLessonFirework, type WorldLessonFireworkEvent } from "@typeguru/contracts";
import { cornerOf } from "./corners";
import { StreetLife } from "./streetLife";
import type { Block } from "./scene/blockMap";
import type { WorldCrowd } from "../api";
import type { Walkers } from "./walkers";

type Lookup = (x: number, y: number, z: number) => Block | undefined;
const BURSTS = {
  small: { count: 18, radius: 1.2, duration: 1.35, size: 0.10, colors: [0xffd07a, 0xfff0cd] },
  medium: { count: 48, radius: 2.1, duration: 2, size: 0.115, colors: [0xffb526, 0xffb526, 0xff577e] },
  colorful: { count: 84, radius: 3.1, duration: 2.6, size: 0.145, colors: [0xff5b96, 0xffb842, 0xffec64, 0x5effae, 0x4bdcff, 0xaa7bff] },
};
const FIREWORK_SESSION_KEY = "tg_world_lesson_firework";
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
  private readonly sparks = new THREE.InstancedMesh(cube(), new THREE.MeshBasicMaterial(), BURSTS.colorful.count);
  private readonly pose = new THREE.Object3D();
  private readonly tint = new THREE.Color();
  private readonly fireworkFrustum = new THREE.Frustum();
  private readonly viewProjection = new THREE.Matrix4();
  private readonly burstBounds = new THREE.Sphere();
  private readonly pendingOrigin = new THREE.Vector3();
  private lastLetter = 0;
  private lastFirework = 0;
  private lastFireworkPlayedAt = 0;
  private pendingLetter = false;
  private pendingFirework?: WorldLessonFireworkEvent & { expiresAt: number };
  private route?: Block[];
  private catTime = -20 - Math.random() * 40;
  private burst = 0;
  private burstKind: WorldLessonFirework = "medium";
  private retry = 0;

  constructor() {
    try {
      const seen: unknown = JSON.parse(sessionStorage.getItem(FIREWORK_SESSION_KEY) ?? "null");
      if (Array.isArray(seen) && Number.isFinite(seen[0]) && Number.isFinite(seen[1])) {
        [this.lastFirework, this.lastFireworkPlayedAt] = seen;
      }
    } catch { /* session storage unavailable */ }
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

  notify(events: WorldCrowd["events"], firework?: WorldLessonFireworkEvent) {
    const letter = events?.letter ?? 0;
    if (letter > this.lastLetter) {
      this.lastLetter = letter;
      this.pendingLetter = true;
    }
    if (firework && firework.at > this.lastFirework) {
      this.lastFirework = firework.at;
      this.pendingFirework = { ...firework, expiresAt: Date.now() + WORLD_LESSON_FIREWORK_COOLDOWN_MS };
    }
  }

  /** how far the moving car nearest to (x, z) is, while the traffic is shown */
  nearestCar(x: number, z: number): number {
    return this.street.mesh.visible ? this.street.nearestCar(x, z) : Infinity;
  }

  /** a click on a moving car makes it honk (streetLife.ts) */
  honk(ray: THREE.Ray, limit?: number): boolean {
    return this.street.mesh.visible && this.street.honk(ray, limit);
  }

  /** the look is off: no cat and no sparks left in the air */
  clear() {
    this.street.clear();
    this.cat.visible = this.sparks.visible = false;
    this.route = undefined;
    this.burst = 0;
    if (this.catTime >= 0) this.catTime = -20 - Math.random() * 40;
  }

  /**
   * `close`: the view is near enough to see a cat (it neither comes nor stays when it is not); `traffic`: near enough to see cars, which are
   * larger and move, so from farther out
   */
  update(dt: number, camera: THREE.Camera, at: Lookup, walkers: Walkers, close = true, traffic = close) {
    this.retry -= dt;
    if ((this.pendingLetter || this.pendingFirework) && this.retry <= 0) {
      this.retry = 1;
      if (this.pendingLetter && walkers.applaud()) this.pendingLetter = false;
      const now = Date.now();
      if (this.pendingFirework && now >= this.pendingFirework.expiresAt) this.pendingFirework = undefined;
      const next = this.burst <= 0 && now - this.lastFireworkPlayedAt >= WORLD_LESSON_FIREWORK_COOLDOWN_MS
        ? this.pendingFirework : undefined;
      if (next) {
        this.pendingFirework = undefined;
        this.pendingOrigin.set(next.x, next.y, next.z);
        if (this.fireworkInView(camera, next.kind, this.pendingOrigin)) {
          this.lastFireworkPlayedAt = now;
          try {
            sessionStorage.setItem(FIREWORK_SESSION_KEY, JSON.stringify([this.lastFirework, now]));
          } catch { /* session storage unavailable */ }
          this.burstKind = next.kind;
          explorer.see(`firework_${next.kind}`);
          soundAt("firework", next.x, next.z);
          this.sparks.position.copy(this.pendingOrigin);
          this.sparks.count = BURSTS[next.kind].count;
          this.burst = BURSTS[next.kind].duration;
        }
      }
    }
    if (this.burst > 0) this.firework(dt, camera);
    if (traffic) this.street.update(dt, camera, at);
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
      if (this.route) {
        explorer.see("cat");
        soundAt("meow", this.route[0]!.x, this.route[0]!.z);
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

  private fireworkInView(camera: THREE.Camera, kind: WorldLessonFirework, origin: THREE.Vector3): boolean {
    this.viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.fireworkFrustum.setFromProjectionMatrix(this.viewProjection, camera.coordinateSystem);
    this.burstBounds.set(origin, BURSTS[kind].radius + 1.25);
    return this.fireworkFrustum.intersectsSphere(this.burstBounds);
  }

  private firework(dt: number, camera: THREE.Camera) {
    this.burst -= dt;
    const mesh = this.sparks;
    mesh.visible = this.burst > 0 && this.fireworkInView(camera, this.burstKind, mesh.position);
    if (!mesh.visible) return;
    const { duration, radius: maxRadius, size, colors } = BURSTS[this.burstKind];
    const t = 1 - this.burst / duration;
    const radius = maxRadius * (1 - (1 - t) ** 3);
    for (let i = 0; i < mesh.count; i++) {
      const reach = this.burstKind === "colorful" && i % 3 === 0 ? radius * 0.64 : radius;
      sphereSpark(this.pose.position, i, mesh.count, reach, t * t);
      this.pose.scale.setScalar(Math.max(0.001, size * (1 - t)));
      this.pose.rotation.set(i * 2.4, t, 0);
      this.pose.updateMatrix();
      mesh.setMatrixAt(i, this.pose.matrix);
      mesh.setColorAt(i, this.tint.setHex(colors[i % colors.length]!));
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
