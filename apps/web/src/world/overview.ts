import * as THREE from "three";
import { blockType, slotOf } from "@typeguru/core";
import { landShade } from "./ambient";
import { shapeGeometry } from "./shapes";
import { cloudShader } from "./sky";
import { faceTexture } from "./textures";

/**
 * The far view of TypeWorld: zoomed far out a block is a few pixels, so each mesh region (64×64 cells) is drawn as one mesh of coloured
 * columns instead of real blocks: every column (x, z) is drawn as its runs of filled cells, each in the average colour of its top
 * block's picture (land in its soft patches, as near). One draw call and a few thousand triangles per region, whatever stands on it; the real
 * blocks stay loaded (building and picking use them) and are drawn again when the view comes closer.
 */

/** cells per side of an overview region: the engine's mesh region */
export const OVERVIEW_REGION = 64;
/**
 * Below OVERVIEW_ZOOM_OUT the columns are drawn; the real blocks dissolve into them (a growing share of their pixels left out, textures.ts
 * worldFade) down to OVERVIEW_ZOOM, below which only the columns are drawn.
 */
export const OVERVIEW_ZOOM = 0.16;
export const OVERVIEW_ZOOM_OUT = 0.2;

/** Which views the zoom wants, and whether each has been complete since it became wanted (one per engine, kept between frames). */
export interface ViewSwitch {
  wanted: { real: boolean; overview: boolean };
  ready: { real: boolean; overview: boolean };
}

export const viewSwitch = (): ViewSwitch => ({ wanted: { real: true, overview: false }, ready: { real: true, overview: true } });

/**
 * One frame's views: a view leaves only once the other is complete (until then both are drawn; the columns sit a little lower), and the
 * real blocks dissolve (`fade`, the share of their pixels left out) across the band only once the columns beneath are complete.
 * `pending`: whether each view still has meshes to rebuild.
 */
export function chooseViews(
  zoom: number,
  state: ViewSwitch,
  pending: { real: boolean; overview: boolean },
): { real: boolean; columns: boolean; fade: number } {
  const wantOverview = zoom < OVERVIEW_ZOOM_OUT;
  const wantReal = zoom > OVERVIEW_ZOOM;
  if (wantOverview !== state.wanted.overview) state.ready.overview = false;
  if (wantReal !== state.wanted.real) state.ready.real = false;
  state.wanted = { real: wantReal, overview: wantOverview };
  if (wantOverview && !pending.overview) state.ready.overview = true;
  if (wantReal && !pending.real) state.ready.real = true;
  const fade =
    wantReal && wantOverview && state.ready.overview ? Math.min(1, (OVERVIEW_ZOOM_OUT - zoom) / (OVERVIEW_ZOOM_OUT - OVERVIEW_ZOOM)) : 0;
  return { real: wantReal || !state.ready.overview, columns: wantOverview || !state.ready.real, fade };
}
/** the columns stand this much lower than the blocks: while one view replaces the other, the real tops are drawn over them, not mixed */
const SINK = 0.03;

interface Style {
  height: number;
  rgb: readonly [number, number, number];
  /** the sides' picture against the top's, per channel (walls are drawn in the top colour times this) */
  side: readonly [number, number, number];
  land: boolean;
}
const styles = new Map<string, Style | null>();

/** how a block type looks from far away: its height and colour; null for small pieces not seen at that distance (lamps, benches, signs) */
function styleOf(type: string): Style | null {
  let s = styles.get(type);
  if (s !== undefined) return s;
  s = null;
  const t = blockType(type);
  if (t) {
    const g = shapeGeometry(t);
    if (!g.boundingBox) g.computeBoundingBox();
    const box = g.boundingBox!;
    const across = Math.max(box.max.x - box.min.x, box.max.z - box.min.z);
    if (across >= 0.5 && box.max.y >= 0.1) {
      // trees and bushes are seen by their leaves, everything else by its top
      const face = /^tree|^bush/.test(t.shape) ? (t.faces[1] ?? t.faces[0]) : t.faces[0];
      if (face) {
        const rgb = averageColour(faceTexture(face).image as HTMLCanvasElement);
        const sideFace = t.shape === "cube" ? t.faces[1] : undefined;
        const sideRgb = sideFace ? averageColour(faceTexture(sideFace).image as HTMLCanvasElement) : rgb;
        // vertex colours are linear, the averages sRGB: the ratio is brought over with the usual 2.2
        const side = [0, 1, 2].map((c) => Math.min(2, sideRgb[c]! / Math.max(1, rgb[c]!)) ** 2.2) as [number, number, number];
        s = { height: Math.min(1, box.max.y), rgb, side, land: t.cat === "terrain" };
      }
    }
  }
  styles.set(type, s);
  return s;
}

function averageColour(canvas: HTMLCanvasElement): [number, number, number] {
  const data = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data;
  let r = 0;
  let g = 0;
  let b = 0;
  for (let i = 0; i < data.length; i += 4) {
    r += data[i]!;
    g += data[i + 1]!;
    b += data[i + 2]!;
  }
  const n = data.length / 4;
  return [r / n, g / n, b / n];
}

/** the blocks the overview reads: place and type */
export interface Placed {
  x: number;
  y: number;
  z: number;
  type: string;
  rot: number;
}

/** a run of filled cells in one column: from its lowest block's bottom to its highest block's top, in that top block's colours */
interface Span {
  bottom: number;
  top: number;
  /** linear colours of its top and (times the side ratio) of its walls */
  rgb: [number, number, number];
  side: readonly [number, number, number];
}

/** an sRGB channel (0–255) as the linear value vertex colours take */
const linear = (c: number): number => {
  const v = c / 255;
  return v < 0.04045 ? v * 0.0773993808 : Math.pow(v * 0.9478672986 + 0.0521327014, 2.4);
};

/**
 * the overview mesh of region (rx, rz) from its blocks; null when nothing there is seen from far. A column is drawn as its runs of filled
 * cells (2026-12-14: a statue on two legs, an arch or a bridge keep their gaps; one box up to the highest block made them a mountain)
 */
export function overviewMesh(rx: number, rz: number, blocks: Iterable<Placed>): THREE.Mesh | null {
  const R = OVERVIEW_REGION;
  const x0 = rx * R;
  const z0 = rz * R;
  const cells: Array<Array<{ y: number; s: Style; k: number }> | undefined> = new Array(R * R);
  let any = false;
  for (const b of blocks) {
    // wall decor hangs on a wall: not a column of its own
    if (slotOf(b.type, b.rot) !== 0) continue;
    const s = styleOf(b.type);
    if (!s) continue;
    const i = b.x - x0 + (b.z - z0) * R;
    if (i < 0 || i >= R * R) continue;
    (cells[i] ??= []).push({ y: b.y, s, k: s.land ? landShade(b.x, b.z) : 1 });
    any = true;
  }
  if (!any) return null;
  // the runs of each column, bottom up: cells next to each other (or in the same cell) join one run
  const spans: Array<Span[] | undefined> = new Array(R * R);
  const heights = new Float32Array(R * R);
  for (let i = 0; i < R * R; i++) {
    const list = cells[i];
    if (!list) continue;
    list.sort((a, b) => a.y - b.y);
    const out: Span[] = [];
    let last = -Infinity;
    for (const c of list) {
      const top = c.y + c.s.height;
      const run = out[out.length - 1];
      const colour = (): [number, number, number] => [linear(Math.min(255, c.s.rgb[0] * c.k)), linear(Math.min(255, c.s.rgb[1] * c.k)), linear(Math.min(255, c.s.rgb[2] * c.k))];
      if (run && c.y <= last + 1) {
        if (top >= run.top) {
          run.top = top;
          run.rgb = colour();
          run.side = c.s.side;
        }
      } else out.push({ bottom: c.y, top, rgb: colour(), side: c.s.side });
      last = Math.max(last, c.y);
    }
    spans[i] = out;
    heights[i] = out[out.length - 1]!.top;
  }
  // soft contact darkening as near (engine.ts lookOf): a top with higher columns around it gets less sky; a top under an overhang, less still
  for (let cz = 0; cz < R; cz++)
    for (let cx = 0; cx < R; cx++) {
      const list = spans[cx + cz * R];
      if (!list) continue;
      const top = heights[cx + cz * R]!;
      let near = 0;
      for (let dz = -1; dz <= 1; dz++)
        for (let dx = -1; dx <= 1; dx++) {
          const x = cx + dx;
          const z = cz + dz;
          if ((dx || dz) && x >= 0 && z >= 0 && x < R && z < R && heights[x + z * R]! > top + 0.5) near++;
        }
      const k = 1 - Math.min(0.32, near * 0.045);
      list.forEach((span, j) => {
        const shade = j === list.length - 1 ? k : 0.62;
        for (let c = 0; c < 3; c++) span.rgb[c] = span.rgb[c]! * shade;
      });
    }

  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  /** a quad a-b-c-d turned to face `n`, in one colour */
  const quad = (a: number[], b: number[], c: number[], d: number[], n: readonly [number, number, number], rgb: readonly number[]): void => {
    const e1 = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!];
    const e2 = [c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!];
    const cross = [e1[1]! * e2[2]! - e1[2]! * e2[1]!, e1[2]! * e2[0]! - e1[0]! * e2[2]!, e1[0]! * e2[1]! - e1[1]! * e2[0]!];
    const flip = cross[0]! * n[0] + cross[1]! * n[1] + cross[2]! * n[2] < 0;
    const order = flip ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3];
    const corners = [a, b, c, d];
    for (const j of order) {
      pos.push(...corners[j]!);
      nor.push(...n);
      col.push(rgb[0]!, rgb[1]!, rgb[2]!);
    }
  };
  const same = (a: Span | undefined, b: Span | undefined) => !!a && !!b && a.top === b.top && a.rgb.every((c, k) => c === b.rgb[k]);
  const topOf = (cx: number, cz: number) => {
    const list = spans[cx + cz * R];
    return list?.[list.length - 1];
  };
  for (let cz = 0; cz < R; cz++) {
    const za = z0 + cz - 0.5;
    const zb = za + 1;
    // the highest tops: one quad per run of equal height and colour along x
    for (let cx = 0; cx < R; ) {
      const span = topOf(cx, cz);
      let end = cx;
      while (span && end + 1 < R && same(topOf(end + 1, cz), span)) end++;
      if (span) {
        const xa = x0 + cx - 0.5;
        const xb = x0 + end + 0.5;
        const y = span.top - SINK;
        quad([xa, y, za], [xa, y, zb], [xb, y, zb], [xb, y, za], [0, 1, 0], span.rgb);
      }
      cx = end + 1;
    }
    for (let cx = 0; cx < R; cx++) {
      const list = spans[cx + cz * R];
      if (!list) continue;
      const x = x0 + cx;
      const z = z0 + cz;
      list.forEach((span, j) => {
        // a lower run: its own top (under an overhang) and its underside when it does not stand on the ground
        if (j < list.length - 1) {
          const y = span.top - SINK;
          quad([x - 0.5, y, z - 0.5], [x - 0.5, y, z + 0.5], [x + 0.5, y, z + 0.5], [x + 0.5, y, z - 0.5], [0, 1, 0], span.rgb);
        }
        if (span.bottom > 0) {
          const y = span.bottom - SINK;
          const dim = span.rgb.map((c) => c * 0.45);
          quad([x - 0.5, y, z - 0.5], [x - 0.5, y, z + 0.5], [x + 0.5, y, z + 0.5], [x + 0.5, y, z - 0.5], [0, -1, 0], dim);
        }
        // the walls: the parts of the run its neighbour's runs do not cover (outside the region: nothing covers it)
        const tint = span.rgb.map((c, k) => c * span.side[k]!);
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
          const inside = cx + dx >= 0 && cz + dz >= 0 && cx + dx < R && cz + dz < R;
          const cover = (inside ? spans[cx + dx + (cz + dz) * R] : undefined) ?? [];
          let parts: Array<[number, number]> = [[span.bottom, span.top]];
          for (const c of cover) {
            const next: Array<[number, number]> = [];
            for (const [a, b] of parts) {
              if (c.top <= a || c.bottom >= b) next.push([a, b]);
              else {
                if (c.bottom > a) next.push([a, c.bottom]);
                if (c.top < b) next.push([c.top, b]);
              }
            }
            parts = next;
          }
          for (const [a, b] of parts) {
            const y0 = Math.max(0, a - SINK);
            const y1 = b - SINK;
            if (y1 - y0 < 0.01) continue;
            if (dx !== 0) {
              const px = x + dx * 0.5;
              quad([px, y0, z - 0.5], [px, y1, z - 0.5], [px, y1, z + 0.5], [px, y0, z + 0.5], [dx, 0, 0], tint);
            } else {
              const pz = z + dz * 0.5;
              quad([x - 0.5, y0, pz], [x - 0.5, y1, pz], [x + 0.5, y1, pz], [x + 0.5, y0, pz], [0, 0, dz], tint);
            }
          }
        }
      });
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  geometry.computeBoundingSphere();
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  // the cloud shadows drift over the far view too (sky.ts); one shared function, so every region shares one program
  material.onBeforeCompile = cloudShader;
  material.shadowSide = THREE.FrontSide;
  return new THREE.Mesh(geometry, material);
}

/** frees an overview mesh with its own picture and material */
export function disposeOverview(mesh: THREE.Mesh): void {
  mesh.geometry.dispose();
  const material = mesh.material as THREE.MeshLambertMaterial;
  material.map?.dispose();
  material.dispose();
}
