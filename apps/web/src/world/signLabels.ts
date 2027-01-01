import * as THREE from "three";

/**
 * D196: the writing on name boards. Each board with a text gets one small canvas texture, drawn on both faces of its board (shapes.ts
 * "nameBoard": faces at z = ±0.04, writing area 0.86 × 0.34 between y 0.37 and 0.71). Only boards that are loaded and have a text are drawn,
 * at most MAX_LABELS of them (a crowd of boards far apart is rare; the nearest to the view's centre win).
 */

interface BoardPlace {
  id: number;
  x: number;
  y: number;
  z: number;
  rot: number;
  /** how far the board stands below its cell (a board on a pavement rests on its top) */
  drop: number;
}

const MAX_LABELS = 120;
const W = 0.84;
const H = 0.32;
const Y = 0.54;
const FACE = 0.0415;
const INK = "#3a2414";

const plane = new THREE.PlaneGeometry(W, H);

/** the two lines of a text too long for one: split at the space that makes the longer line shortest, else (Chinese has none) in the middle */
export function signLines(text: string, width: (line: string) => number): string[] {
  const words = text.split(" ");
  if (words.length < 2) {
    const chars = [...text];
    const half = Math.ceil(chars.length / 2);
    return chars.length < 2 ? [text] : [chars.slice(0, half).join(""), chars.slice(half).join("")];
  }
  const longer = (k: number) => Math.max(width(words.slice(0, k).join(" ")), width(words.slice(k).join(" ")));
  let best = 1;
  for (let i = 2; i < words.length; i++) if (longer(i) < longer(best)) best = i;
  return [words.slice(0, best).join(" "), words.slice(best).join(" ")];
}

/** a canvas with the text, as large as the board allows (one or two lines) */
function paint(text: string): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 196;
  const g = canvas.getContext("2d")!;
  g.fillStyle = INK;
  g.textAlign = "center";
  g.textBaseline = "middle";
  const font = (px: number) => `600 ${px}px system-ui, "Segoe UI", "Noto Sans", "Noto Sans Devanagari", "Noto Sans SC", sans-serif`;
  const room = canvas.width - 24;
  // the largest size from `from` down to 24 px at which every line fits
  const fit = (lines: string[], from: number): number => {
    let px = from;
    g.font = font(px);
    while (px > 24 && Math.max(...lines.map((l) => g.measureText(l).width)) > room) g.font = font((px -= 4));
    return px;
  };
  let lines = [text];
  let px = fit(lines, 120);
  if (px < 64) {
    // too small on one line: two lines
    lines = signLines(text, (l) => g.measureText(l).width);
    px = fit(lines, 84);
  }
  const step = px * 1.05;
  lines.forEach((l, i) => g.fillText(l, canvas.width / 2, canvas.height / 2 + (i - (lines.length - 1) / 2) * step));
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

export class SignLabels {
  readonly group = new THREE.Group();
  private readonly drawn = new Map<number, { text: string; key: string; mesh: THREE.Group; material: THREE.MeshLambertMaterial }>();

  /** shows exactly the boards given that have a text; unchanged boards keep their texture */
  set(boards: readonly BoardPlace[], texts: ReadonlyMap<number, string>, centre: { x: number; z: number }): void {
    const wanted = boards
      .filter((b) => texts.has(b.id))
      .sort((a, b) => (a.x - centre.x) ** 2 + (a.z - centre.z) ** 2 - ((b.x - centre.x) ** 2 + (b.z - centre.z) ** 2))
      .slice(0, MAX_LABELS);
    const keep = new Set<number>();
    for (const b of wanted) {
      const text = texts.get(b.id)!;
      const key = `${b.x},${b.y},${b.z},${b.rot},${b.drop}`;
      const old = this.drawn.get(b.id);
      keep.add(b.id);
      if (old && old.text === text && old.key === key) continue;
      if (old) this.drop(b.id);
      const material = new THREE.MeshLambertMaterial({ map: paint(text), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      const mesh = new THREE.Group();
      for (const side of [1, -1]) {
        const m = new THREE.Mesh(plane, material);
        m.position.set(0, Y, side * FACE);
        if (side < 0) m.rotation.y = Math.PI;
        m.renderOrder = 1;
        mesh.add(m);
      }
      mesh.position.set(b.x, b.y + b.drop, b.z);
      mesh.rotation.y = (b.rot * Math.PI) / 2;
      this.group.add(mesh);
      this.drawn.set(b.id, { text, key, mesh, material });
    }
    for (const id of [...this.drawn.keys()]) if (!keep.has(id)) this.drop(id);
  }

  private drop(id: number): void {
    const d = this.drawn.get(id);
    if (!d) return;
    this.group.remove(d.mesh);
    d.material.map?.dispose();
    d.material.dispose();
    this.drawn.delete(id);
  }

  dispose(): void {
    for (const id of [...this.drawn.keys()]) this.drop(id);
  }
}
