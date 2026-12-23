import * as THREE from "three";
import { soundAt } from "./worldSounds";
import { Onlooker, type FlightPath } from "./ambient";
import { explorer } from "./explorer";

/**
 * Two more rare sights in the spirit of the airship (owner, 2026-12-20): now and then a sailing ship crosses the open sea in view, and,
 * rarer still, a flying saucer drops in, hovers over the land with its beam on for a moment and shoots off. Each is a handful of meshes
 * built once, moves with the birds' loop (engine ambientStep: the beautiful look, a visible tab, somebody there, no reduced motion) and
 * is not drawn while it is away.
 */

class Parts {
  readonly materials: THREE.Material[] = [];
  readonly geometries: THREE.BufferGeometry[] = [];
  mat(color: number, extra: THREE.MeshLambertMaterialParameters = {}): THREE.MeshLambertMaterial {
    const m = new THREE.MeshLambertMaterial({ color, ...extra });
    this.materials.push(m);
    return m;
  }
  add(into: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
    this.geometries.push(g);
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(x, y, z);
    into.add(mesh);
    return mesh;
  }
  dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
  }
}

/** cells a second, and how fast the ship turns (radians a second: a circle of about 4 cells) */
const SHIP_SPEED = 1.3;
const SHIP_TURN = 0.33;
/** how far ahead a ship looks for land */
export const SHIP_LOOKOUT = 14;

/** a sailing ship crossing the sea: a voxel hull, two masts with square sails and a pennant; it rocks on the swell */
export class SailingShip {
  readonly group = new THREE.Group();
  private readonly ship = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly pennant: THREE.Mesh;
  private readonly sails: THREE.Mesh[] = [];
  private readonly parts = new Parts();
  /** the foam ring of a horn blast and the seconds left of it (2026-12-21: a click makes the ship sound its horn, bob and kick up foam) */
  private readonly foam: THREE.Mesh;
  private readonly foamMaterial = new THREE.MeshBasicMaterial({ color: 0xf4fbff, transparent: true, opacity: 0, depthWrite: false });
  private blast = 0;
  private voyage: { path: FlightPath; travelled: number; phase: number; heading: number; course: number; check: number; /** past its planned way, steering by itself */ free: boolean } | null = null;
  private wait = 180 + Math.random() * 240;
  private readonly onlooker = new Onlooker();

  constructor() {
    const p = this.parts;
    const hull = p.mat(0x7a4a2a), dark = p.mat(0x4e2f1c), deck = p.mat(0xc79a62), sail = p.mat(0xf6efe0), stripe = p.mat(0xc8433a), mast = p.mat(0x5a3a22);
    // the ship points along +z (the way it sails)
    p.add(this.body, new THREE.BoxGeometry(1.1, 0.5, 3.2), hull, 0, 0.15, 0);
    p.add(this.body, new THREE.BoxGeometry(0.8, 0.42, 0.7), hull, 0, 0.17, 1.9);
    p.add(this.body, new THREE.BoxGeometry(0.4, 0.34, 0.45), hull, 0, 0.22, 2.4);
    p.add(this.body, new THREE.BoxGeometry(1.14, 0.12, 3.24), dark, 0, 0.0, 0);
    p.add(this.body, new THREE.BoxGeometry(1.0, 0.05, 3.0), deck, 0, 0.42, 0);
    p.add(this.body, new THREE.BoxGeometry(1.1, 0.4, 0.8), hull, 0, 0.6, -1.2);
    p.add(this.body, new THREE.BoxGeometry(0.05, 0.05, 1.1), mast, 0, 0.5, 2.9).rotation.x = -0.35;
    for (const [z, h] of [[0.7, 2.6], [-0.5, 2.1]] as const) {
      p.add(this.body, new THREE.CylinderGeometry(0.07, 0.08, h, 6), mast, 0, 0.42 + h / 2, z);
      for (const [y, w, s] of [[0.42 + h * 0.45, 1.6, sail], [0.42 + h * 0.78, 1.2, sail]] as const) {
        const m = p.add(this.body, new THREE.BoxGeometry(w, h * 0.3, 0.04), s, 0, y, z + 0.06);
        this.sails.push(m);
        p.add(this.body, new THREE.BoxGeometry(w, 0.08, 0.05), stripe, 0, y - h * 0.08, z + 0.07);
      }
    }
    this.pennant = p.add(this.body, new THREE.BoxGeometry(0.02, 0.14, 0.45), stripe, 0, 3.0, 0.7);
    this.pennant.geometry.translate(0, 0, -0.22);
    this.body.scale.setScalar(1.25);
    this.ship.add(this.body);
    this.parts.materials.push(this.foamMaterial);
    this.foam = p.add(this.ship, new THREE.RingGeometry(0.6, 1, 28).rotateX(-Math.PI / 2), this.foamMaterial, 0, 0.2, 0);
    this.foam.visible = false;
    this.ship.visible = false;
    this.group.add(this.ship);
  }

  /** where it is and which way it sails (an angle about y, 0 along +z), or null */
  get where(): { x: number; z: number; heading: number } | null {
    return this.voyage && { x: this.ship.position.x, z: this.ship.position.z, heading: this.voyage.heading };
  }
  get sailing(): boolean {
    return this.voyage !== null;
  }

  /** a click on the ship: true when the ray passes within its size (nearer than `limit`) */
  poke(ray: THREE.Ray, limit: number): boolean {
    if (!this.voyage || this.blast > 0) return false;
    const centre = this.ship.position.clone().add(new THREE.Vector3(0, 1.1, 0));
    if (ray.distanceSqToPoint(centre) > 2.3 * 2.3 || ray.origin.distanceTo(centre) > limit) return false;
    this.blast = BLAST_S;
    soundAt("shipHorn", centre.x, centre.z);
    return true;
  }

  /** `lane`: a way across open sea in view at the water level, or null; `steer`: the way on past its end, a heading with open sea ahead */
  update(dt: number, time: number, lane: () => FlightPath | null, waterY: number, seen?: (p: THREE.Vector3) => boolean, steer?: (at: THREE.Vector3, heading: number) => number): void {
    if (!this.voyage) {
      this.wait -= dt;
      if (this.wait > 0) return;
      const path = lane();
      if (!path) {
        this.wait = 25;
        return;
      }
      const heading = Math.atan2(path.dir.x, path.dir.z);
      this.voyage = { path, travelled: 0, phase: Math.random() * 6, heading, course: heading, check: 0, free: false };
      this.ship.position.copy(path.from);
      this.onlooker.start();
      this.ship.visible = true;
      explorer.see("ship");
    }
    const v = this.voyage;
    const before = v.travelled;
    v.travelled += SHIP_SPEED * dt;
    // its bell rings as it passes the middle of the view
    if (before < v.path.length / 2 && v.travelled >= v.path.length / 2) soundAt("shipBell", this.ship.position.x, this.ship.position.z);
    if (!this.onlooker.follow(dt, v.path, v.travelled, seen, v.free ? this.ship.position : undefined)) {
      this.ship.visible = false;
      this.voyage = null;
      this.wait = this.onlooker.wait(600 + Math.random() * 600);
      return;
    }
    // the sea is known to be open only as far as the planned way goes: it looks out before the end of it
    if (!v.free && v.travelled <= v.path.length - (steer ? SHIP_LOOKOUT : 0)) this.ship.position.copy(v.path.from).addScaledVector(v.path.dir, v.travelled);
    else {
      // D229: somebody saw it, so it sails on past its planned way, turning gently aside where land or a pier comes near
      v.free = true;
      if ((v.check -= dt) <= 0) {
        v.check = 1;
        v.course = steer?.(this.ship.position, v.heading) ?? v.course;
      }
      const off = Math.atan2(Math.sin(v.course - v.heading), Math.cos(v.course - v.heading));
      v.heading += Math.max(-SHIP_TURN * dt, Math.min(SHIP_TURN * dt, off));
      this.ship.position.x += Math.sin(v.heading) * SHIP_SPEED * dt;
      this.ship.position.z += Math.cos(v.heading) * SHIP_SPEED * dt;
    }
    this.ship.rotation.y = v.heading;
    this.blast = Math.max(0, this.blast - dt);
    const u = 1 - this.blast / BLAST_S;
    const bump = this.blast > 0 ? Math.sin(Math.PI * u) : 0;
    // it dips at the blast and bobs back, and a ring of foam spreads round the hull
    this.ship.position.y = waterY - 0.18 + Math.sin(time * 1.1 + v.phase) * 0.05 - bump * 0.18 * Math.cos(u * 9) ** 2;
    this.foam.visible = this.blast > 0;
    if (this.blast > 0) {
      this.foam.scale.set(1.4 + u * 1.8, 1, 2.6 + u * 2.4);
      this.foamMaterial.opacity = 0.7 * (1 - u);
    }
    // it grows out of the haze at the start of its way
    this.ship.scale.setScalar(Math.min(1, v.travelled / 3));
    this.body.rotation.z = Math.sin(time * 0.9 + v.phase) * 0.05 + bump * Math.sin(u * 14) * 0.1;
    this.body.rotation.x = Math.sin(time * 0.7 + v.phase * 2) * 0.025;
    this.pennant.rotation.y = Math.sin(time * 5) * 0.35;
    for (const s of this.sails) s.scale.z = 1 + Math.sin(time * 1.3 + v.phase) * 0.6;
  }

  clear(): void {
    this.ship.visible = false;
    if (this.voyage) this.wait = 60;
    this.voyage = null;
  }
  dispose(): void {
    this.parts.dispose();
  }
}

/** how long the ship's blast of its horn, with the bobbing and the foam, lasts; and the saucer's answer to a click */
const BLAST_S = 1.5;
const ZIP_S = 1.4;
/** how long the saucer takes to come in, hovers with its beam on, and goes */
const UFO_IN = 3.2;
const UFO_HOVER = 4.5;
const UFO_OUT = 2.2;

/** a flying saucer: it glides in, stops over the land, shines its beam down and darts up and away */
export class Ufo {
  readonly group = new THREE.Group();
  private readonly craft = new THREE.Group();
  private readonly beam: THREE.Mesh;
  private readonly beamMaterial: THREE.MeshBasicMaterial;
  private readonly lights: THREE.Mesh[] = [];
  private readonly parts = new Parts();
  /** 2026-12-21: seconds left of a click's answer: the saucer wobbles, flashes its beam and zips aside and back */
  private zip = 0;
  private zipSide = 1;
  private visit: { from: THREE.Vector3; stop: THREE.Vector3; away: THREE.Vector3; t: number; ground: number } | null = null;
  private wait = 360 + Math.random() * 360;

  constructor() {
    const p = this.parts;
    const disc = new THREE.SphereGeometry(1, 20, 8).scale(1.25, 0.28, 1.25);
    p.add(this.craft, disc, p.mat(0xaab3bf));
    p.add(this.craft, new THREE.CylinderGeometry(0.62, 0.8, 0.14, 20), p.mat(0x6d7682), 0, -0.2, 0);
    const dome = p.mat(0x7fe7ff, { transparent: true, opacity: 0.75, emissive: 0x1d6f80 });
    p.add(this.craft, new THREE.SphereGeometry(0.52, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), dome, 0, 0.18, 0);
    // a small green pilot under the dome
    p.add(this.craft, new THREE.BoxGeometry(0.2, 0.22, 0.2), p.mat(0x7ad65a), 0, 0.34, 0);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const light = p.add(this.craft, new THREE.SphereGeometry(0.11, 6, 4), new THREE.MeshBasicMaterial({ color: 0xffffff }), Math.cos(a) * 1.15, 0, Math.sin(a) * 1.15);
      this.parts.materials.push(light.material as THREE.Material);
      this.lights.push(light);
    }
    this.beamMaterial = new THREE.MeshBasicMaterial({ color: 0xb6ff8a, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    this.parts.materials.push(this.beamMaterial);
    // a cone of light, 1 high with its tip at the top: scaled to reach the ground
    const cone = new THREE.CylinderGeometry(0.25, 1.1, 1, 20, 1, true).translate(0, -0.5, 0);
    this.beam = p.add(this.group, cone, this.beamMaterial);
    this.beam.visible = false;
    this.craft.visible = false;
    this.group.add(this.craft);
  }

  get flying(): boolean {
    return this.visit !== null;
  }

  /** a click on the saucer: true when the ray passes within its size (nearer than `limit`) */
  poke(ray: THREE.Ray, limit: number): boolean {
    if (!this.visit || this.zip > 0) return false;
    const at = this.craft.position;
    if (ray.distanceSqToPoint(at) > 1.6 * 1.6 || ray.origin.distanceTo(at) > limit) return false;
    this.zip = ZIP_S;
    this.zipSide = Math.random() < 0.5 ? -1 : 1;
    soundAt("zip", at.x, at.z);
    return true;
  }

  /** `start`: a high way across the view (its middle is where the saucer stops); `ground`: the height of the top at a cell */
  update(dt: number, time: number, start: () => FlightPath | null, ground: (x: number, z: number) => number, seen?: (p: THREE.Vector3) => boolean): void {
    if (!this.visit) {
      this.wait -= dt;
      if (this.wait > 0) return;
      const path = start();
      if (!path) {
        this.wait = 30;
        return;
      }
      const stop = path.from.clone().addScaledVector(path.dir, path.length / 2);
      const top = ground(Math.round(stop.x), Math.round(stop.z));
      stop.y = Math.max(stop.y - 8, top + 6);
      const away = stop.clone().addScaledVector(path.dir, path.length * 0.6);
      away.y += 25;
      this.visit = { from: path.from.clone(), stop, away, t: 0, ground: top + 0.5 };
      this.craft.visible = true;
      explorer.see("ufo");
    }
    const v = this.visit;
    v.t += dt;
    const ease = (u: number) => 1 - (1 - u) ** 3;
    let beam = 0;
    if (v.t < UFO_IN) this.craft.position.lerpVectors(v.from, v.stop, ease(v.t / UFO_IN));
    else if (v.t < UFO_IN + UFO_HOVER) {
      const h = v.t - UFO_IN;
      if (h < dt) soundAt("ufo", v.stop.x, v.stop.z);
      this.craft.position.copy(v.stop);
      this.craft.position.y += Math.sin(h * 2.4) * 0.12;
      beam = Math.min(1, h / 0.5, (UFO_HOVER - h) / 0.5);
    } else if (v.t < UFO_IN + UFO_HOVER + UFO_OUT || seen?.(this.craft.position)) {
      // D229: faster and faster, and never gone before it has left the view
      const u = (v.t - UFO_IN - UFO_HOVER) / UFO_OUT;
      this.craft.position.lerpVectors(v.stop, v.away, u * u);
    } else {
      this.clear();
      this.wait = 900 + Math.random() * 900;
      return;
    }
    this.zip = Math.max(0, this.zip - dt);
    const u = 1 - this.zip / ZIP_S;
    const bump = this.zip > 0 ? Math.sin(Math.PI * u) : 0;
    // it darts aside and up, and comes back at once, wobbling
    this.craft.position.y += bump * bump * 1.2;
    this.craft.position.x += this.zipSide * Math.sin(Math.PI * Math.min(1, u * 1.6)) * 2.4 * (this.zip > 0 ? 1 : 0);
    this.craft.rotation.y = time * 1.8 * (1 + bump * 4);
    this.craft.rotation.z = (v.t < UFO_IN ? 0.12 * (1 - v.t / UFO_IN) : 0) + bump * Math.sin(u * 30) * 0.35;
    this.lights.forEach((l, i) => (l.material as THREE.MeshBasicMaterial).color.setHSL(((i / 8) + time * 0.6) % 1, 1, Math.sin(time * 8 + i) > 0 ? 0.65 : 0.4));
    // a click flashes the beam, even when it is not on
    const flash = this.zip > 0 ? bump * (0.6 + 0.4 * Math.sin(u * 50)) : 0;
    beam = Math.max(beam, flash);
    this.beam.visible = beam > 0;
    if (beam > 0) {
      const reach = Math.max(1, this.craft.position.y - 0.2 - v.ground);
      this.beam.position.set(this.craft.position.x, this.craft.position.y - 0.2, this.craft.position.z);
      this.beam.scale.set(1, reach, 1);
      this.beamMaterial.opacity = 0.4 * beam;
    }
  }

  clear(): void {
    this.zip = 0;
    this.craft.visible = this.beam.visible = false;
    if (this.visit) this.wait = 60;
    this.visit = null;
  }
  dispose(): void {
    this.parts.dispose();
  }
}
