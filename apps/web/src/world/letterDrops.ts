import * as THREE from "three";
import { FLOOR_HEIGHT, LETTER_ALPHABETS, blockType, isLetterLang } from "@typeguru/core";
import { voxelGlyph } from "./voxelFont";

/**
 * TG_014: the letters lying around finished homes: upright voxel letters that turn slowly and bob above a glow. The server stores only the
 * letter; every page places it from its id on the free tops of the plot's columns (a path, the yard, the roof, a flower), never inside the
 * house (under its roof) and never on the tree. Only the viewer's own letters answer a click.
 */

type Lookup = (x: number, y: number, z: number) => { type: string } | undefined;
export interface DropHome {
  key: string;
  plot: readonly [number, number, number, number];
  tree?: { x: number; z: number };
  letters: ReadonlyArray<readonly [number, string, string]>;
}
interface DropSpot {
  id: number;
  lang: string;
  letter: string;
  x: number;
  y: number;
  z: number;
}

const V = 0.085;
const MAX_Y = 40;
/** a deterministic hash of an id (the same place on every page) */
const hash = (n: number): number => {
  let h = n | 0;
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  return (h ^ (h >>> 16)) >>> 0;
};

/**
 * The cells the letters of one home stand in: each letter, in id order, takes the first free candidate from a place its id picks. A candidate
 * is the cell above the top block of a column of the plot with room for a letter (two empty cells), not the tree's column.
 */
export function dropSpots(home: DropHome, at: Lookup): DropSpot[] {
  const [x0, z0, x1, z1] = home.plot;
  // [x, the height the letter stands on, z]: on a paving or floor tile it stands on the tile itself, else on top of the block
  const cells: Array<[number, number, number]> = [];
  for (let x = x0; x <= x1; x++) {
    for (let z = z0; z <= z1; z++) {
      if (home.tree && home.tree.x === x && home.tree.z === z) continue;
      let top = -1;
      for (let y = MAX_Y; y >= 0; y--) if (at(x, y, z)) {
        top = y;
        break;
      }
      if (top < 0 || at(x, top + 1, z) || at(x, top + 2, z)) continue;
      const flat = blockType(at(x, top, z)!.type)?.shape === "floor";
      cells.push([x, flat ? top + FLOOR_HEIGHT : top + 1, z]);
    }
  }
  if (!cells.length) return [];
  const taken = new Set<number>();
  const out: DropSpot[] = [];
  for (const [id, lang, letter] of [...home.letters].sort((a, b) => a[0] - b[0])) {
    if (taken.size >= cells.length) break;
    let i = hash(id) % cells.length;
    while (taken.has(i)) i = (i + 1) % cells.length;
    taken.add(i);
    const [x, y, z] = cells[i]!;
    out.push({ id, lang, letter, x, y, z });
  }
  return out;
}

const colourOf = (lang: string, letter: string, out: THREE.Color): THREE.Color => {
  const alphabet = isLetterLang(lang) ? LETTER_ALPHABETS[lang] : [];
  const i = Math.max(0, alphabet.indexOf(letter));
  return out.setHSL((i / Math.max(1, alphabet.length) + 0.02) % 1, 0.85, 0.55);
};

function glowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const g = canvas.getContext("2d")!;
  const r = g.createRadialGradient(32, 32, 2, 32, 32, 32);
  r.addColorStop(0, "rgba(255,255,255,0.95)");
  r.addColorStop(0.35, "rgba(255,240,190,0.45)");
  r.addColorStop(1, "rgba(255,220,140,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

interface Shown extends DropSpot {
  own: boolean;
  /** a picked-up letter rises and fades: seconds since the pick, or -1 */
  leaving: number;
  phase: number;
}

export class LetterDrops {
  readonly group = new THREE.Group();
  private shown: Shown[] = [];
  private mesh?: THREE.InstancedMesh;
  private readonly glow: THREE.Points;
  private readonly glowTexture = glowTexture();
  private readonly colour = new THREE.Color();
  private readonly m = new THREE.Matrix4();
  private readonly cell = new THREE.Matrix4();
  private time = 0;

  constructor() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(3), 3));
    geo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(3), 3));
    this.glow = new THREE.Points(geo, new THREE.PointsMaterial({ size: 22, sizeAttenuation: false, map: this.glowTexture, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.glow.frustumCulled = false;
    this.group.add(this.glow);
  }

  /** the letters around the homes in view; `own` are the viewer's (clickable, a golden glow) */
  set(homes: readonly DropHome[], own: ReadonlySet<number>, at: Lookup): void {
    const before = new Map(this.shown.map((s) => [s.id, s]));
    const next: Shown[] = [];
    for (const home of homes) for (const spot of dropSpots(home, at)) {
      const old = before.get(spot.id);
      next.push({ ...spot, own: own.has(spot.id), leaving: old?.leaving ?? -1, phase: old?.phase ?? (hash(spot.id) % 628) / 100 });
    }
    // a letter being picked up finishes its rise even when the read no longer has it
    for (const s of before.values()) if (s.leaving >= 0 && !next.some((n) => n.id === s.id)) next.push(s);
    this.shown = next;
    const voxels = next.reduce((a, s) => a + (voxelGlyph(s.letter)?.cells.length ?? 0), 0);
    if (!this.mesh || this.mesh.instanceMatrix.count < voxels) {
      if (this.mesh) {
        this.group.remove(this.mesh);
        this.mesh.geometry.dispose();
        (this.mesh.material as THREE.Material).dispose();
      }
      this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(V, V, V), new THREE.MeshLambertMaterial({ emissive: 0x2a2010 }), Math.max(64, Math.ceil(voxels * 1.5)));
      this.mesh.frustumCulled = false;
      this.mesh.castShadow = true;
      this.group.add(this.mesh);
    }
    const glowGeo = this.glow.geometry;
    if ((glowGeo.getAttribute("position") as THREE.BufferAttribute).count < next.length) {
      glowGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(Math.max(1, next.length) * 3), 3));
      glowGeo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(Math.max(1, next.length) * 3), 3));
    }
    this.paint();
    this.update(0);
  }

  /** an own letter under the ray (its id), or null */
  pick(ray: THREE.Ray, limit = Infinity): number | null {
    let best: Shown | null = null;
    let near = Infinity;
    const c = new THREE.Vector3();
    for (const s of this.shown) {
      if (!s.own || s.leaving >= 0) continue;
      c.set(s.x, s.y + 0.45, s.z);
      if (ray.distanceSqToPoint(c) > 0.12) continue;
      const d = ray.origin.distanceTo(c);
      if (d < near && d <= limit) {
        near = d;
        best = s;
      }
    }
    return best?.id ?? null;
  }

  /** starts the pick-up flight of a letter; true while some letter is still flying (the caller keeps drawing) */
  collect(id: number): void {
    const s = this.shown.find((x) => x.id === id);
    if (s && s.leaving < 0) s.leaving = 0;
  }
  get flying(): boolean {
    return this.shown.some((s) => s.leaving >= 0);
  }

  private paint(): void {
    const mesh = this.mesh!;
    let i = 0;
    for (const s of this.shown) {
      const n = voxelGlyph(s.letter)?.cells.length ?? 0;
      // one's own letters in colour; other people's are pale, so a busy street is not a heap of colours
      if (s.own) colourOf(s.lang, s.letter, this.colour);
      else this.colour.setHex(0xd7dbe2);
      for (let k = 0; k < n; k++) mesh.setColorAt(i++, this.colour);
    }
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    const col = this.glow.geometry.getAttribute("color") as THREE.BufferAttribute;
    this.shown.forEach((s, j) => {
      if (s.own) col.setXYZ(j, 1, 0.82, 0.35);
      else col.setXYZ(j, 0.32, 0.34, 0.38);
    });
    col.needsUpdate = true;
  }

  /** turns and bobs the letters; a picked one rises, grows thin and is gone after 0.7 s */
  update(dt: number): void {
    const mesh = this.mesh;
    if (!mesh) return;
    this.time += dt;
    let i = 0;
    const gone: number[] = [];
    const pos = this.glow.geometry.getAttribute("position") as THREE.BufferAttribute;
    const q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3();
    this.shown.forEach((s, j) => {
      const glyph = voxelGlyph(s.letter);
      if (s.leaving >= 0) {
        s.leaving += dt;
        if (s.leaving >= 0.7) gone.push(s.id);
      }
      const rise = s.leaving >= 0 ? s.leaving / 0.7 : 0;
      const y = s.y + 0.18 + Math.sin(this.time * 2 + s.phase) * 0.06 + rise * rise * 2.2;
      const size = 1 - rise * rise;
      q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, this.time * 1.3 + s.phase + rise * 9);
      this.m.compose(p.set(s.x, y, s.z), q, sc.setScalar(Math.max(0.001, size)));
      pos.setXYZ(j, s.x, y + 0.3, s.z);
      if (!glyph) return;
      for (const [c, r] of glyph.cells) {
        this.cell.makeTranslation((c - (glyph.width - 1) / 2) * V, (glyph.height - 1 - r) * V + V / 2, 0);
        mesh.setMatrixAt(i++, this.cell.premultiply(this.m));
      }
    });
    mesh.count = i;
    mesh.instanceMatrix.needsUpdate = true;
    this.glow.geometry.setDrawRange(0, this.shown.length);
    pos.needsUpdate = true;
    if (gone.length) {
      this.shown = this.shown.filter((s) => !gone.includes(s.id));
      this.paint();
    }
  }

  /** near, the glow is a fixed spot; from afar it shrinks with the ground (about a block) and fades out, or it reads as a lamp */
  scale(pxPerUnit: number): void {
    const m = this.glow.material as THREE.PointsMaterial;
    m.size = Math.min(22, pxPerUnit);
    m.opacity = Math.min(1, Math.max(0, (pxPerUnit - 6) / 14));
    this.glow.visible = m.opacity > 0;
  }

  dispose(): void {
    if (this.mesh) {
      this.mesh.geometry.dispose();
      (this.mesh.material as THREE.Material).dispose();
    }
    this.glow.geometry.dispose();
    (this.glow.material as THREE.Material).dispose();
    this.glowTexture.dispose();
  }
}
