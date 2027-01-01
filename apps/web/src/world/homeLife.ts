import * as THREE from "three";
import { FLOOR_HEIGHT, restsOnFloor } from "@typeguru/core";

/**
 * TG_013 stage 9: quiet signs that the owner of a finished home has just practised. The only fact behind them is the server's "seconds since the
 * owner's last finished lesson" (never typing, never browsing), so each sign is labelled and timed by that:
 *  - windows glow warm for 10 minutes after a lesson ends,
 *  - the chimney smokes faintly for 15 minutes after,
 *  - the plaque glows for the first 90 seconds after.
 * Everything is built from the home's own blocks, redrawn only when the data changes, and the only motion (rising smoke, a slow plaque pulse)
 * rides the engine's existing ambient step: nothing runs in reduced-motion or simple-graphics mode but a still picture.
 */
const WINDOWS_LIT_S = 600;
const SMOKE_S = 900;
const GLOW_S = 90;
/** at most this many practising homes are decorated at once, and a plot is scanned up to this height */
const MAX_LIT_HOMES = 8;
const SCAN_HEIGHT = 16;

export interface LitHome {
  key: string;
  plot: readonly [number, number, number, number];
  ago: number;
  plaque?: { x: number; y: number; z: number };
}
type Lookup = (x: number, y: number, z: number) => { type: string } | undefined;

/** the cells of a plot that hold a window or a chimney, found once per update (a plot is at most 32 x 32) */
export function scanHome(plot: readonly [number, number, number, number], at: Lookup): { windows: Array<[number, number, number]>; chimneys: Array<[number, number, number]>; mailboxes: Array<[number, number, number, number]> } {
  const windows: Array<[number, number, number]> = [];
  const chimneys: Array<[number, number, number]> = [];
  const mailboxes: Array<[number, number, number, number]> = [];
  for (let x = plot[0]; x <= plot[2]; x++) for (let z = plot[1]; z <= plot[3]; z++) for (let y = 1; y <= SCAN_HEIGHT; y++) {
    const type = at(x, y, z)?.type;
    if (!type) continue;
    if (type.startsWith("window_")) windows.push([x, y, z]);
    else if (type.startsWith("chimney_")) chimneys.push([x, y, z]);
    else if (type === "mailbox") mailboxes.push([x, y, z, (at(x, y, z) as { rot?: number }).rot ?? 0]);
  }
  return { windows, chimneys, mailboxes };
}

const PUFFS = 4;

/** TG_013 stage 10: the earned mailbox finishes (stage 7) as a band, a front emblem and a cap on each mailbox of a finished home */
export type MailboxFinishLook = "bronze" | "silver" | "gold" | "crystal";
const FINISH_COLOUR: Record<MailboxFinishLook, number> = { bronze: 0xb87333, silver: 0xd9dde3, gold: 0xf2c94c, crystal: 0x9ff3ff };
export interface FinishedHome {
  plot: readonly [number, number, number, number];
  finish: MailboxFinishLook;
}

export class HomeLife {
  private readonly finishGroup = new THREE.Group();
  constructor() {
    this.group.add(this.finishGroup);
  }
  /** replaces the mailbox finishes shown (rescanned when the plots change and whenever a mailbox is built, removed or loaded) */
  setFinishes(homes: readonly FinishedHome[], at: Lookup): void {
    for (const g of [...this.finishGroup.children]) this.finishGroup.remove(g);
    for (const h of homes.slice(0, MAX_LIT_HOMES * 4)) {
      const material = this.finishMaterial(h.finish);
      for (const [x, y, z, rot] of scanHome(h.plot, at).mailboxes) {
        const g = new THREE.Group();
        g.position.set(x, y + (restsOnFloor("mailbox", at(x, y - 1, z)?.type) ? FLOOR_HEIGHT - 1 : 0), z);
        g.rotation.y = (rot * Math.PI) / 2;
        const piece = (w: number, hh: number, d: number, px: number, py: number, pz: number) => {
          const m = new THREE.Mesh(this.boxGeo, material);
          m.scale.set(w, hh, d);
          m.position.set(px, py, pz);
          g.add(m);
        };
        piece(0.275, 0.03, 0.465, 0, 0.69, 0);
        piece(0.08, 0.08, 0.012, 0, 0.66, 0.24);
        piece(0.06, 0.05, 0.06, 0, 0.88, 0);
        this.finishGroup.add(g);
      }
    }
  }
  /** one material per finish, shared by every mailbox wearing it */
  private readonly finishMaterials = new Map<MailboxFinishLook, THREE.Material>();
  private finishMaterial(finish: MailboxFinishLook): THREE.Material {
    let m = this.finishMaterials.get(finish);
    if (!m) {
      const color = FINISH_COLOUR[finish];
      m = finish === "crystal" ? new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8 }) : new THREE.MeshLambertMaterial({ color });
      this.finishMaterials.set(finish, m);
    }
    return m;
  }

  readonly group = new THREE.Group();
  private readonly glass = new THREE.MeshBasicMaterial({ color: 0xffc95a, transparent: true, opacity: 0.38, depthWrite: false });
  private readonly smoke = new THREE.MeshBasicMaterial({ color: 0xe9e6e0, transparent: true, opacity: 0.5, depthWrite: false });
  private readonly halo = new THREE.MeshBasicMaterial({ color: 0xffd966, transparent: true, opacity: 0, depthWrite: false });
  private readonly boxGeo = new THREE.BoxGeometry(1, 1, 1);
  private windows: THREE.InstancedMesh | null = null;
  private puffs: Array<{ mesh: THREE.Mesh; x: number; y: number; z: number; phase: number }> = [];
  private halos: THREE.Mesh[] = [];
  private animated = false;
  private pulse = 0;

  /** replaces everything shown; `animated` is false with reduced motion (still smoke, still glow); `smoke` is off in the simple graphics look */
  set(homes: readonly LitHome[], at: Lookup, animated: boolean, smoke: boolean): void {
    this.clear();
    this.animated = animated;
    const win: Array<[number, number, number]> = [];
    for (const h of homes.slice(0, MAX_LIT_HOMES)) {
      const { windows, chimneys } = scanHome(h.plot, at);
      if (h.ago <= WINDOWS_LIT_S) win.push(...windows);
      if (smoke && h.ago <= SMOKE_S) {
        for (const [x, y, z] of chimneys) for (let i = 0; i < PUFFS; i++) {
          const mesh = new THREE.Mesh(this.boxGeo, this.smoke);
          const puff = { mesh, x, y: y + 1, z, phase: i / PUFFS };
          this.puffs.push(puff);
          this.group.add(mesh);
        }
      }
      if (h.ago <= GLOW_S && h.plaque) {
        const m = new THREE.Mesh(this.boxGeo, this.halo);
        m.scale.set(1.5, 1.1, 1.5);
        m.position.set(h.plaque.x, h.plaque.y + 0.5, h.plaque.z);
        m.userData.fade = 1 - h.ago / GLOW_S;
        this.halos.push(m);
        this.group.add(m);
      }
    }
    if (win.length) {
      const mesh = new THREE.InstancedMesh(this.boxGeo, this.glass, win.length);
      const m = new THREE.Matrix4();
      win.forEach(([x, y, z], i) => mesh.setMatrixAt(i, m.makeScale(1.03, 1.03, 1.03).setPosition(x, y + 0.5, z)));
      mesh.frustumCulled = false;
      this.windows = mesh;
      this.group.add(mesh);
    }
    this.pulse = 0;
    this.update(0, 0);
  }

  /** true while something moves (the engine keeps its ambient loop for it; it already runs for birds and walkers) */
  get moving(): boolean {
    return this.animated && (this.puffs.length > 0 || this.halos.length > 0);
  }

  update(dt: number, t: number): void {
    if (this.animated) this.pulse += dt;
    for (const p of this.puffs) {
      // a still puff pair when not animated; otherwise each puff rises, drifts and fades over ~4 s, offset from its neighbours
      const k = this.animated ? (t * 0.25 + p.phase) % 1 : p.phase === 0 || p.phase === 0.5 ? 0.2 + p.phase * 0.6 : -1;
      p.mesh.visible = k >= 0;
      if (k < 0) continue;
      const s = 0.22 + k * 0.4;
      p.mesh.scale.set(s, s, s);
      p.mesh.position.set(p.x + k * 0.5 + Math.sin(t * 0.6 + p.phase * 6) * 0.08, p.y + 0.2 + k * 2.2, p.z + Math.cos(t * 0.5 + p.phase * 6) * 0.08);
    }
    const fade = Math.max(0, ...this.halos.map((m) => m.userData.fade as number));
    this.halo.opacity = this.halos.length ? 0.55 * fade * (this.animated ? 0.65 + 0.35 * Math.sin(this.pulse * 2.4) : 1) : 0;
  }

  private clear(): void {
    for (const c of [...this.group.children]) if (c !== this.finishGroup) this.group.remove(c);
    this.windows?.dispose();
    this.windows = null;
    this.puffs = [];
    this.halos = [];
    this.halo.opacity = 0;
  }

  dispose(): void {
    this.setFinishes([], () => undefined);
    for (const m of this.finishMaterials.values()) m.dispose();
    this.finishMaterials.clear();
    this.clear();
    this.glass.dispose();
    this.smoke.dispose();
    this.halo.dispose();
    this.boxGeo.dispose();
  }
}
