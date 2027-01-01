import * as THREE from "three";
import { soundAt } from "../worldSounds";
import { explorer } from "../explorer";

/** D161: the birds, the balloon and the airship that cross the view now and then, and when a sight on its way is over (also for rareSights.ts). */

// ---------- birds (gulls) ----------

const MAX_BIRDS = 7;
/** cells a second */
const SPEED = 5.5;
const REACT_S = 1.8;
const SCARE_S = 2.4;

export interface FlightPath {
  /** where the flock enters, at its height */
  from: THREE.Vector3;
  /** a horizontal unit vector */
  dir: THREE.Vector3;
  /** how far it flies before it has left the view */
  length: number;
}

/** seconds in view that count as seen, and how long a sight that was seen goes on out of the view, for somebody who follows it */
const NOTICED_S = 1;
const FOLLOW_S = 60;
/**
 * D225, D229: whether a sight on its way (birds, an airship, a ship) is still for somebody. One that nobody has seen ends as soon as the rest of its
 * way cannot come into the view. One that was seen never ends before anybody's eyes, nor just beyond the edge: it goes on, past the end of its
 * planned way too, until it has been out of the view for FOLLOW_S, so the player can go after it. One that was hardly seen is still owed: it
 * comes again soon instead of after its long wait.
 */
export class Onlooker {
  private looked = 0;
  private away = 0;
  private check = 0;
  private readonly point = new THREE.Vector3();
  start(): void {
    this.looked = this.away = this.check = 0;
  }
  /** false when the sight is over; `spot`: where it is, when it has left the straight line of its path */
  follow(dt: number, path: FlightPath, travelled: number, seen?: (p: THREE.Vector3) => boolean, spot?: THREE.Vector3): boolean {
    if (!seen) return travelled <= path.length;
    const at = (along: number) => seen(this.point.copy(path.from).addScaledVector(path.dir, along));
    if (spot ? seen(spot) : at(travelled)) {
      this.looked += dt;
      this.away = 0;
      return true;
    }
    if (this.looked >= NOTICED_S) return (this.away += dt) < FOLLOW_S;
    if (travelled >= path.length) return false;
    this.check -= dt;
    if (this.check > 0) return true;
    this.check = 1;
    for (let i = 1; i <= 24; i++) if (at(travelled + ((path.length - travelled) * i) / 24)) return true;
    return false;
  }
  /** the wait for the next one: `usual`, or a short one when this one was hardly seen */
  wait(usual: number): number {
    return this.looked < 4 ? 15 + Math.random() * 15 : usual;
  }
}

/**
 * A flock of a few gulls crossing the view high above the builds now and then: a body and two wings each, flapping and gliding. Three
 * instanced meshes, so a flock is three draw calls; nothing is drawn between flocks.
 */
export class Birds {
  readonly group = new THREE.Group();
  private readonly left: THREE.InstancedMesh;
  private readonly right: THREE.InstancedMesh;
  private readonly body: THREE.InstancedMesh;
  private readonly material = new THREE.MeshLambertMaterial({ color: 0xf2f3f0, side: THREE.DoubleSide });
  private readonly bodyMaterial = new THREE.MeshLambertMaterial({ color: 0xdfe2e4 });
  private flock: { path: FlightPath; travelled: number; birds: Array<{ side: number; back: number; up: number; phase: number }> } | null = null;
  /** seconds until the next flock */
  private wait = 20 + Math.random() * 25;
  private readonly onlooker = new Onlooker();
  /** seconds until the flock calls again */
  private call = 0;
  /** 2026-12-21: seconds left of a scare (a click on the flock): it flaps hard, spreads and climbs, then settles back into its flight */
  private scare = 0;
  /** where the wings are in their beat */
  private beat = 0;
  private readonly spots: THREE.Vector3[] = [];

  constructor() {
    const wing = (s: number) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0.1, 0, 0, -0.08, s * 0.55, 0, -0.12], 3));
      g.computeVertexNormals();
      return g;
    };
    this.left = new THREE.InstancedMesh(wing(-1), this.material, MAX_BIRDS);
    this.right = new THREE.InstancedMesh(wing(1), this.material, MAX_BIRDS);
    const body = new THREE.OctahedronGeometry(1, 0).applyMatrix4(new THREE.Matrix4().makeScale(0.06, 0.05, 0.2));
    this.body = new THREE.InstancedMesh(body, this.bodyMaterial, MAX_BIRDS);
    for (const m of [this.left, this.right, this.body]) {
      m.count = 0;
      m.frustumCulled = false;
      this.group.add(m);
    }
  }

  get flying(): boolean {
    return this.flock !== null;
  }

  /** a click that hits a bird of the flock (the ray passes within its reach, nearer than `limit`) scares the whole flock */
  poke(ray: THREE.Ray, limit: number): boolean {
    if (!this.flock || this.scare > 0) return false;
    for (const spot of this.spots) {
      if (ray.distanceSqToPoint(spot) > 0.9 * 0.9 || ray.origin.distanceTo(spot) > limit) continue;
      this.scare = SCARE_S;
      soundAt("flutter", spot.x, spot.z);
      return true;
    }
    return false;
  }

  /** moves the birds on by `dt` seconds; `start` gives a path across the view when a new flock is due */
  update(dt: number, time: number, start: () => FlightPath | null, seen?: (p: THREE.Vector3) => boolean): void {
    if (!this.flock) {
      this.wait -= dt;
      if (this.wait > 0) return;
      const path = start();
      if (!path) {
        this.wait = 5;
        return;
      }
      const n = 3 + Math.floor(Math.random() * (MAX_BIRDS - 2));
      // a loose V behind the leader
      const birds = Array.from({ length: n }, (_, i) => {
        const rank = Math.ceil(i / 2);
        return { side: (i % 2 ? -1 : 1) * rank * 0.9 + (Math.random() - 0.5) * 0.3, back: rank * 1.1 + (Math.random() - 0.5) * 0.4, up: (Math.random() - 0.5) * 0.6, phase: Math.random() * Math.PI * 2 };
      });
      this.flock = { path, travelled: 0, birds };
      this.onlooker.start();
      explorer.see("birds");
    }
    const f = this.flock;
    this.scare = Math.max(0, this.scare - dt);
    // 0 at rest, up to 1 in the middle of a scare
    const fright = Math.sin(Math.PI * (this.scare / SCARE_S)) ** 0.7;
    f.travelled += SPEED * dt * (1 + fright * 0.8);
    if (!this.onlooker.follow(dt, f.path, f.travelled, seen)) {
      this.flock = null;
      this.scare = 0;
      this.left.count = this.right.count = this.body.count = 0;
      this.wait = this.onlooker.wait(90 + Math.random() * 90);
      return;
    }
    const { from, dir } = f.path;
    if ((this.call -= dt) <= 0) {
      this.call = 1.5 + Math.random() * 3;
      soundAt("chirp", from.x + dir.x * f.travelled, from.z + dir.z * f.travelled);
    }
    const side = new THREE.Vector3(-dir.z, 0, dir.x);
    const yaw = Math.atan2(dir.x, dir.z);
    const m = new THREE.Matrix4();
    const wingTurn = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    const one = new THREE.Vector3(1, 1, 1);
    // a gentle curve in the flight, and wing beats in bursts with glides between them
    const sway = Math.sin(f.travelled * 0.05) * 2;
    this.beat += dt * (9 + fright * 14);
    f.birds.forEach((b, i) => {
      const along = f.travelled - b.back;
      pos.copy(from).addScaledVector(dir, along).addScaledVector(side, (b.side + sway) * (1 + fright * 0.7)).add(new THREE.Vector3(0, b.up + Math.sin(time * 1.3 + b.phase) * 0.15 + fright * (1.2 + (i % 3) * 0.5), 0));
      const beating = Math.max(Math.max(0, Math.sin(time * 0.6 + b.phase * 0.3)), fright);
      const flap = 0.06 + beating * 0.38 * Math.sin(this.beat + b.phase);
      (this.spots[i] ??= new THREE.Vector3()).copy(pos);
      m.compose(pos, q, one);
      this.body.setMatrixAt(i, m);
      this.left.setMatrixAt(i, wingTurn.makeRotationZ(-flap).premultiply(m));
      this.right.setMatrixAt(i, wingTurn.makeRotationZ(flap).premultiply(m));
    });
    this.spots.length = f.birds.length;
    this.left.count = this.right.count = this.body.count = f.birds.length;
    for (const mesh of [this.left, this.right, this.body]) mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    for (const mesh of [this.left, this.right, this.body]) mesh.geometry.dispose();
    this.material.dispose();
    this.bodyMaterial.dispose();
  }
}

/**
 * Owner's list of 2026-12-19: now and then, rarely, a hot-air balloon or a small airship drifts slowly across the view, high above the
 * builds. One at a time, a handful of meshes built once; nothing is drawn while none is flying.
 */
export class Airship {
  readonly group = new THREE.Group();
  private readonly balloon = new THREE.Group();
  private readonly ship = new THREE.Group();
  /** the airship's model points along +x; it sits turned in `ship`, which faces the path's +z like the birds */
  private readonly shipBody = new THREE.Group();
  private readonly propeller: THREE.Mesh;
  /** the balloon's burner flame, lit while it answers a click */
  private readonly flame: THREE.Mesh;
  /** 2026-12-21: seconds left of an answer to a click: the balloon fires its burner and hops up, the airship rolls over and revs */
  private react = 0;
  private readonly materials: THREE.Material[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private flight: { path: FlightPath; travelled: number; craft: THREE.Group; speed: number; phase: number } | null = null;
  /** seconds until the next one: the first comes after a few minutes, then rarely */
  private wait = 240 + Math.random() * 240;
  private readonly onlooker = new Onlooker();

  constructor() {
    const mat = (color: number) => {
      const m = new THREE.MeshLambertMaterial({ color });
      this.materials.push(m);
      return m;
    };
    const add = (into: THREE.Group, g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => {
      this.geometries.push(g);
      const mesh = new THREE.Mesh(g, m);
      mesh.position.set(x, y, z);
      into.add(mesh);
      return mesh;
    };
    // the balloon: an envelope in coloured gores, a band, a basket hung on four cords
    const gores = new THREE.SphereGeometry(1.3, 16, 12);
    const colours = [new THREE.Color(0xd94b3b), new THREE.Color(0xf2c94c)];
    const pos = gores.getAttribute("position");
    const col: number[] = [];
    for (let i = 0; i < pos.count; i++) {
      const c = colours[Math.floor(((Math.atan2(pos.getZ(i), pos.getX(i)) / Math.PI + 1) * 8 + 0.5)) % 2]!;
      col.push(c.r, c.g, c.b);
      // narrower towards the bottom, like a teardrop
      const y = pos.getY(i);
      if (y < 0) pos.setXYZ(i, pos.getX(i) * (1 + y / 2.4), y * 1.25, pos.getZ(i) * (1 + y / 2.4));
    }
    gores.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    const envelope = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.materials.push(envelope);
    add(this.balloon, gores, envelope, 0, 2.2, 0);
    add(this.balloon, new THREE.BoxGeometry(0.42, 0.32, 0.42), mat(0x8a5a32), 0, 0.16, 0);
    const fire = new THREE.MeshBasicMaterial({ color: 0xffb02e, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending });
    this.materials.push(fire);
    this.flame = add(this.balloon, new THREE.ConeGeometry(0.2, 0.9, 8).translate(0, 0.45, 0), fire, 0, 0.55, 0);
    this.flame.visible = false;
    const cord = mat(0x4a3a2a);
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
      const c = add(this.balloon, new THREE.CylinderGeometry(0.015, 0.015, 0.95, 3), cord, x * 0.24, 0.75, z * 0.24);
      c.rotation.set(z * 0.12, 0, -x * 0.12);
    }
    // the airship: a long envelope, fins, a gondola with a propeller at the back
    add(this.shipBody, new THREE.SphereGeometry(1, 18, 10).scale(2.4, 0.8, 0.8), mat(0xc9ccd2), 0, 1.6, 0);
    add(this.shipBody, new THREE.CylinderGeometry(0.81, 0.81, 0.18, 18).rotateZ(Math.PI / 2), mat(0x3b6fd6), 0.6, 1.6, 0);
    const fin = mat(0x3b6fd6);
    for (const r of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      const f = add(this.shipBody, new THREE.BoxGeometry(0.7, 0.55, 0.05), fin, -2.05, 1.6, 0);
      f.rotation.x = r;
      f.geometry.translate(0, 0.45, 0);
    }
    add(this.shipBody, new THREE.BoxGeometry(0.9, 0.28, 0.32), mat(0x5a4636), 0.1, 0.62, 0);
    this.propeller = add(this.shipBody, new THREE.BoxGeometry(0.03, 0.5, 0.08), mat(0x2a2c30), -0.42, 0.62, 0);
    this.shipBody.rotation.y = -Math.PI / 2;
    this.ship.add(this.shipBody);
    for (const g of [this.balloon, this.ship]) {
      g.visible = false;
      this.group.add(g);
    }
  }

  get flying(): boolean {
    return this.flight !== null;
  }

  /** a click on the craft in flight: true when the ray passes within its size (nearer than `limit`) */
  poke(ray: THREE.Ray, limit: number): boolean {
    const f = this.flight;
    if (!f || this.react > 0) return false;
    const balloon = f.craft === this.balloon;
    const centre = f.craft.position.clone().add(new THREE.Vector3(0, balloon ? 1.8 : 1.6, 0));
    if (ray.distanceSqToPoint(centre) > (balloon ? 1.5 : 1.9) ** 2 || ray.origin.distanceTo(centre) > limit) return false;
    this.react = REACT_S;
    soundAt(balloon ? "burner" : "engine", centre.x, centre.z);
    return true;
  }
  /** which craft is hit, for the notebook: "balloon" or "airship" */
  get kind(): "balloon" | "airship" {
    return this.flight?.craft === this.balloon ? "balloon" : "airship";
  }

  update(dt: number, time: number, start: () => FlightPath | null, seen?: (p: THREE.Vector3) => boolean): void {
    if (!this.flight) {
      this.react = 0;
      this.wait -= dt;
      if (this.wait > 0) return;
      const path = start();
      if (!path) {
        this.wait = 20;
        return;
      }
      const craft = Math.random() < 0.5 ? this.balloon : this.ship;
      craft.visible = true;
      // slow: a balloon drifts, an airship cruises
      this.flight = { path, travelled: -6, craft, speed: craft === this.balloon ? 1.1 : 1.7, phase: Math.random() * 6 };
      craft.rotation.y = Math.atan2(path.dir.x, path.dir.z);
      this.onlooker.start();
      explorer.see(craft === this.balloon ? "balloon" : "airship");
    }
    const f = this.flight;
    f.travelled += f.speed * dt;
    if (!this.onlooker.follow(dt, f.path, f.travelled, seen)) {
      f.craft.visible = false;
      this.flight = null;
      this.wait = this.onlooker.wait(600 + Math.random() * 600);
      return;
    }
    f.craft.position.copy(f.path.from).addScaledVector(f.path.dir, f.travelled);
    f.craft.position.y += Math.sin(time * 0.4 + f.phase) * 0.25;
    // 0 -> 1 -> 0 over the answer to a click
    this.react = Math.max(0, this.react - dt);
    const u = 1 - this.react / REACT_S;
    const bump = this.react > 0 ? Math.sin(Math.PI * u) : 0;
    if (f.craft === this.balloon) {
      f.craft.rotation.y += dt * 0.05;
      // the burner flares and the balloon hops up, then sinks back
      f.craft.position.y += bump * 1.1;
      this.flame.visible = bump > 0.02;
      this.flame.scale.set(1 + 0.2 * Math.sin(time * 40), bump * (0.8 + 0.3 * Math.sin(time * 33)), 1);
    } else {
      // a full roll about its own length, eased, with a lift at the middle of it
      f.craft.rotation.z = this.react > 0 ? 2 * Math.PI * (u * u * (3 - 2 * u)) : 0;
      f.craft.position.y += bump * 0.5;
      f.craft.rotation.x = Math.sin(time * 0.3 + f.phase) * 0.03;
    }
    this.propeller.rotation.x += dt * 25 * (1 + bump * 1.5);
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
  }
}
