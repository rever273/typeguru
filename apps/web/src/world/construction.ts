import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

/**
 * 2026-12-14 (owner): the shared monuments (D168) are visibly under construction, the way the ancient wonders were built. Up to three
 * machines (a wooden treadwheel crane by a block high up, an ox cart bringing stone by one near the ground) stand beside the newest monument
 * blocks; when blocks arrive somewhere else a machine fades out and fades in beside them; with no new blocks for a while they fade away.
 * The crane's wheel turns and its stone is hoisted, the ox nods, with the birds' loop (engine ambientStep); the fades run on their own
 * short timer (engine), so they are seen in the simple look too.
 */

export interface Cell {
  x: number;
  y: number;
  z: number;
}

type Kind = "crane" | "cart";

/** machines at most, the distance (cells) between their sites, fade seconds, and how long one stays without new blocks near it */
export const MACHINES = 3;
const APART = 7;
const FADE_S = 0.9;
const LINGER_MS = 100_000;
/** a block this low (cells above sea level) gets an ox cart; higher up, a crane */
const GROUND = 1;

interface Slot {
  kind: Kind | null;
  /** the standing machine (null: none) and the block it works on */
  body: THREE.Group | null;
  target: Cell | null;
  /** where it goes once faded out */
  next: { kind: Kind; at: Cell; target: Cell } | null;
  opacity: number;
  fading: "in" | "out" | null;
  /** when it was last given a block */
  since: number;
  phase: number;
  /** the parts: the whole machine (turned to its block), the crane's wheel or the ox's head, the crane's hoisted stone */
  swing: THREE.Object3D | null;
  arm: THREE.Object3D | null;
  hook: THREE.Object3D | null;
  baseYaw: number;
}

const COLOURS = { wood: 0xa8743f, darkWood: 0x6e4524, rope: 0xd9c49a, stone: 0xd8cdb4, ox: 0x8c5a35, horn: 0xefe4cc } as const;
type Paint = keyof typeof COLOURS;

export class Construction {
  readonly group = new THREE.Group();
  private readonly slots: Slot[] = [];

  /** `stand`: where a machine can stand beside a block (the cell its base sits in), null when there is no room for one */
  constructor(private readonly stand: (block: Cell) => Cell | null) {
    this.group.name = "construction";
    for (let i = 0; i < MACHINES; i++)
      this.slots.push({ kind: null, body: null, target: null, next: null, opacity: 0, fading: null, since: 0, phase: i * 2.1, swing: null, arm: null, hook: null, baseYaw: 0 });
  }

  get active(): boolean {
    return this.slots.some((s) => s.body || s.next);
  }

  /** the blocks the machines standing now work on (where the building site sounds from) */
  sites(): Cell[] {
    return this.slots.flatMap((s) => (s.body && s.target && s.opacity > 0.05 ? [s.target] : []));
  }

  /** new monument blocks, oldest first: the machines go to the newest of them, a few cells apart */
  arrive(cells: readonly Cell[], now: number): void {
    if (cells.length === 0) return;
    const sites: Cell[] = [];
    for (let i = cells.length - 1; i >= 0 && sites.length < MACHINES; i--) {
      const c = cells[i]!;
      if (sites.every((s) => Math.hypot(s.x - c.x, s.z - c.z) >= APART || Math.abs(s.y - c.y) >= APART)) sites.push(c);
    }
    const taken = new Set<Slot>();
    for (const site of sites) {
      // no room for a machine beside this block (inside a room, between walls): it works unseen
      const spot = this.stand(site);
      if (!spot) continue;
      const near = (s: Slot) => {
        const t = s.next?.target ?? s.target;
        return t ? Math.hypot(t.x - site.x, t.z - site.z) + Math.abs(t.y - site.y) : Infinity;
      };
      // a machine already working close by keeps working (it only turns to the new block); else the one longest without new blocks
      // moves there (it fades out and in by them); only when every standing one has its site does another come
      const free = this.slots.filter((s) => !taken.has(s));
      const close = free.filter((s) => near(s) < APART).sort((a, b) => near(a) - near(b))[0];
      const working = free.filter((s) => s.body || s.next).sort((a, b) => a.since - b.since)[0];
      const slot = close ?? working ?? free[0];
      if (!slot) break;
      taken.add(slot);
      slot.since = now;
      const kind: Kind = site.y <= GROUND ? "cart" : "crane";
      if (close && close.body && close.kind === kind && !close.next) {
        close.target = site;
        this.aim(close);
        continue;
      }
      slot.next = { kind, at: spot, target: site };
      if (slot.body) slot.fading = "out";
      else this.place(slot);
    }
  }

  /** the work is over (the monument is finished, or another is being built now): every machine fades away */
  leave(): void {
    for (const s of this.slots) {
      s.next = null;
      if (s.body) s.fading = "out";
    }
  }

  /**
   * Fades and lifetimes: returns the milliseconds until it should run again (a fade: the next frame; machines standing: when the first
   * of them is due to leave), or null when nothing is left to do.
   */
  step(now: number, dt: number): number | null {
    let wait: number | null = null;
    const soon = (ms: number) => (wait = wait === null ? ms : Math.min(wait, ms));
    for (const s of this.slots) {
      if (s.body && !s.fading && !s.next && now - s.since >= LINGER_MS) s.fading = "out";
      if (s.fading === "in") {
        s.opacity = Math.min(1, s.opacity + dt / FADE_S);
        if (s.opacity >= 1) s.fading = null;
      } else if (s.fading === "out") {
        s.opacity = Math.max(0, s.opacity - dt / FADE_S);
        if (s.opacity <= 0) {
          this.remove(s);
          if (s.next) this.place(s);
        }
      }
      if (s.body) setOpacity(s.body, s.opacity);
      if (s.fading) soon(33);
      else if (s.body) soon(Math.max(250, LINGER_MS - (now - s.since)));
    }
    return wait;
  }

  /** the work: the treadwheel turns as the stone goes up and down; the ox nods and shifts its weight */
  animate(t: number): void {
    for (const s of this.slots) {
      if (!s.body) continue;
      const p = t + s.phase;
      if (s.kind === "crane") {
        const share = 0.55 + 0.4 * Math.sin(p * 0.3);
        if (s.hook) lower(s.hook, share);
        // the wheel turns with the rope: its angle follows the stone's height
        if (s.arm) s.arm.rotation.x = share * 6;
      } else {
        if (s.arm) s.arm.rotation.x = 0.12 + 0.12 * Math.sin(p * 1.1);
        if (s.swing) s.swing.rotation.y = s.baseYaw + 0.03 * Math.sin(p * 0.5);
      }
    }
  }

  dispose(): void {
    for (const s of this.slots) this.remove(s);
  }

  private place(s: Slot): void {
    const n = s.next!;
    s.next = null;
    s.kind = n.kind;
    s.target = n.target;
    const reach = Math.max(0.8, Math.hypot(n.target.x - n.at.x, n.target.z - n.at.z));
    const body = n.kind === "crane" ? crane(n.target.y + 1 - n.at.y, reach) : cart();
    // the boxes of one colour in one moving part become one mesh: a machine is about eight draws, not forty
    compact(body.group);
    body.group.position.set(n.at.x, n.at.y, n.at.z);
    body.group.name = n.kind;
    s.body = body.group;
    s.swing = body.swing;
    s.arm = body.arm;
    s.hook = body.hook;
    this.aim(s);
    s.opacity = 0;
    s.fading = "in";
    setOpacity(s.body, 0);
    this.group.add(s.body);
  }

  /** the machine turns towards its block (the crane leans over it, the cart stands by it) */
  private aim(s: Slot): void {
    if (!s.body || !s.target) return;
    const dx = s.target.x - s.body.position.x, dz = s.target.z - s.body.position.z;
    // the cart stands alongside its block, the ox walking past it, not into it
    s.baseYaw = Math.atan2(dx, dz) + (s.kind === "cart" ? Math.PI / 2 : 0);
    if (s.swing) s.swing.rotation.y = s.baseYaw;
  }

  private remove(s: Slot): void {
    if (!s.body) return;
    this.group.remove(s.body);
    s.body.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        (o.material as THREE.Material).dispose();
      }
    });
    s.body = s.swing = s.arm = s.hook = null;
    s.kind = null;
    s.opacity = 0;
    s.fading = null;
  }
}

function setOpacity(body: THREE.Object3D, opacity: number): void {
  body.visible = opacity > 0.01;
  body.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const m = o.material as THREE.MeshLambertMaterial;
    m.opacity = opacity;
    // whole, it is drawn like any solid thing (sorted with the opaque ones, writing depth)
    const solid = opacity >= 0.999;
    if (m.transparent === solid) {
      m.transparent = !solid;
      m.needsUpdate = true;
    }
  });
}

/** merges the boxes of each part by colour (the hook's moving pieces stay apart) */
function compact(part: THREE.Object3D): void {
  const byColour = new Map<number, THREE.Mesh[]>();
  for (const child of [...part.children]) {
    if (child instanceof THREE.Mesh) {
      const colour = (child.material as THREE.MeshLambertMaterial).color.getHex();
      (byColour.get(colour) ?? byColour.set(colour, []).get(colour)!).push(child);
    } else if (child.name !== "hook") compact(child);
  }
  for (const meshes of byColour.values()) {
    if (meshes.length < 2) continue;
    const merged = mergeGeometries(
      meshes.map((m) => {
        m.updateMatrix();
        return m.geometry.clone().applyMatrix4(m.matrix);
      }),
    );
    if (!merged) continue;
    const one = new THREE.Mesh(merged, meshes[0]!.material);
    one.receiveShadow = true;
    for (const m of meshes) {
      part.remove(m);
      m.geometry.dispose();
      if (m.material !== one.material) (m.material as THREE.Material).dispose();
    }
    part.add(one);
  }
}

/** lets the crane's hook down to a share of its full drop */
function lower(hook: THREE.Object3D, share: number): void {
  const { drop, cable, block } = hook.userData as { drop: number; cable: THREE.Mesh; block: THREE.Mesh };
  const length = Math.max(0.2, drop * share);
  cable.scale.y = length;
  cable.position.y = -length / 2;
  block.position.y = -length;
}

/** a box from (x0, y0, z0) to (x1, y1, z1), in its own material (each machine fades on its own) */
function box(paint: Paint, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), new THREE.MeshLambertMaterial({ color: COLOURS[paint], transparent: true }));
  mesh.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  mesh.receiveShadow = true;
  return mesh;
}

/** a wooden beam from one point to another */
function beam(paint: Paint, from: THREE.Vector3, to: THREE.Vector3, thick: number): THREE.Mesh {
  const dir = to.clone().sub(from);
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(thick, dir.length(), thick), new THREE.MeshLambertMaterial({ color: COLOURS[paint], transparent: true }));
  mesh.position.copy(from).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * an ancient treadwheel crane: two leaning legs (an A-frame) over the block `reach` cells ahead (+z), the top a little more than a cell
 * above the block `height` cells over its base; a rope down to a dressed stone, a big wheel at its foot that winds it
 */
function crane(height: number, reach: number): { group: THREE.Group; swing: THREE.Object3D; arm: THREE.Object3D; hook: THREE.Object3D } {
  const group = new THREE.Group();
  const swing = new THREE.Group();
  group.add(swing);
  const top = new THREE.Vector3(0, Math.max(2.4, height + 1.5), reach);
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  // the frame on the ground, the two legs, a cross bar and the back stays
  for (const x of [-0.42, 0.42]) {
    swing.add(box("darkWood", x - 0.06, 0, -0.85, x + 0.06, 0.1, 0.45));
    swing.add(beam("wood", v(x, 0.08, 0.3), top.clone().setX(x * 0.18), 0.13));
    swing.add(beam("rope", v(x * 0.9, 0.08, -0.8), top, 0.018));
  }
  swing.add(beam("wood", v(-0.3, top.y * 0.45, top.z * 0.45 + 0.3 * 0.55), v(0.3, top.y * 0.45, top.z * 0.45 + 0.3 * 0.55), 0.07));
  swing.add(box("darkWood", -0.12, top.y - 0.05, top.z - 0.12, 0.12, top.y + 0.1, top.z + 0.12)); // the pulley block
  // the treadwheel: a rim, spokes and steps, turning about the x axis behind the legs
  const wheel = new THREE.Group();
  wheel.name = "wheel";
  wheel.position.set(0, 0.72, -0.45);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.06, 5, 18).rotateY(Math.PI / 2), new THREE.MeshLambertMaterial({ color: COLOURS.wood, transparent: true }));
  rim.receiveShadow = true;
  wheel.add(rim);
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 4;
    wheel.add(beam("darkWood", v(0, -0.56 * Math.cos(a), -0.56 * Math.sin(a)), v(0, 0.56 * Math.cos(a), 0.56 * Math.sin(a)), 0.04));
  }
  swing.add(wheel);
  for (const x of [-0.42, 0.42]) swing.add(beam("darkWood", v(x, 0.08, -0.45), v(x * 0.5, 0.7, -0.45), 0.06));
  // the rope from the pulley down to a stone, let down and hoisted while it works (animate)
  const hook = new THREE.Group();
  hook.name = "hook";
  hook.position.set(0, top.y - 0.06, top.z);
  const cable = box("rope", -0.014, -0.5, -0.014, 0.014, 0.5, 0.014);
  const block = box("stone", -0.2, -0.32, -0.2, 0.2, 0, 0.2);
  hook.add(cable, block);
  hook.userData = { drop: Math.max(0.6, top.y - height - 0.2), cable, block };
  swing.add(hook);
  lower(hook, 0.7);
  return { group, swing, arm: wheel, hook };
}

/** an ox cart bringing dressed stone: two wheels, a bed with two stones, shafts and the ox ahead (+z) */
function cart(): { group: THREE.Group; swing: THREE.Object3D; arm: THREE.Object3D; hook: null } {
  const group = new THREE.Group();
  group.scale.setScalar(1.15);
  const swing = new THREE.Group();
  group.add(swing);
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  swing.add(box("wood", -0.32, 0.26, -0.55, 0.32, 0.34, 0.25)); // the bed
  for (const x of [-0.32, 0.28]) swing.add(box("darkWood", x, 0.34, -0.55, x + 0.04, 0.46, 0.25)); // its sides
  swing.add(box("stone", -0.26, 0.34, -0.5, 0.02, 0.6, -0.18));
  swing.add(box("stone", -0.02, 0.34, -0.14, 0.26, 0.56, 0.2));
  for (const x of [-0.38, 0.38]) {
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.07, 10).rotateZ(Math.PI / 2), new THREE.MeshLambertMaterial({ color: COLOURS.darkWood, transparent: true }));
    wheel.position.set(x, 0.25, -0.2);
    wheel.receiveShadow = true;
    swing.add(wheel);
    swing.add(beam("wood", v(x * 0.6, 0.3, 0.2), v(x * 0.35, 0.42, 0.9), 0.045)); // the shafts
  }
  // the ox: a body on four legs, its head (nodding, animate) with two horns
  swing.add(box("ox", -0.17, 0.3, 0.75, 0.17, 0.62, 1.42));
  for (const [x, z] of [[-0.11, 0.82], [0.07, 0.82], [-0.11, 1.32], [0.07, 1.32]] as const) swing.add(box("ox", x - 0.02, 0, z - 0.04, x + 0.06, 0.32, z + 0.04));
  const head = new THREE.Group();
  head.position.set(0, 0.55, 1.42);
  head.add(box("ox", -0.11, -0.16, 0, 0.11, 0.08, 0.26));
  head.add(box("horn", -0.2, 0.04, 0.04, 0.2, 0.08, 0.08));
  swing.add(head);
  return { group, swing, arm: head, hook: null };
}
