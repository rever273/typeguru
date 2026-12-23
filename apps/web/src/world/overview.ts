import * as THREE from "three";
import { blockType, slotOf } from "@typeguru/core";
import { farLandShade } from "./ambient";
import { shapeGeometry } from "./shapes";
import { growColumns } from "./growth";
import { cloudShader } from "./sky";
import { faceTexture } from "./textures";

/**
 * The far view of TypeWorld: zoomed far out a block is a few pixels, so each mesh region (64×64 cells) is drawn as one mesh of coloured
 * columns instead of real blocks: every column (x, z) is drawn as its runs of filled cells, its top in the average colour of the top
 * block's picture and its walls in the colours of the blocks they are made of (land in its soft patches, as near). One draw call and a few thousand triangles per region, whatever stands on it; the real
 * blocks stay loaded (building and picking use them) and are drawn again when the view comes closer.
 */

/** cells per side of an overview region: the engine's mesh region */
const OVERVIEW_REGION = 64;
/**
 * Below OVERVIEW_ZOOM_OUT the columns are drawn; the real blocks dissolve into them (a growing share of their pixels left out, textures.ts
 * worldFade) down to OVERVIEW_ZOOM, below which only the columns are drawn.
 */
export const OVERVIEW_ZOOM = 0.16;
export const OVERVIEW_ZOOM_OUT = 0.2;

/** Which views the zoom wants, and whether each has been complete since it became wanted (one per engine, kept between frames). */
interface ViewSwitch {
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

/** how a block type looks from far away: its height and colour; null for small or thin pieces not seen at that distance (lamps, benches, signs, fences) */
function styleOf(type: string): Style | null {
  let s = styles.get(type);
  if (s !== undefined) return s;
  s = null;
  const t = blockType(type);
  // a fence is thin rails: as a column it would be a solid wall a block thick
  if (t && t.shape !== "fence") {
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
interface Placed {
  x: number;
  y: number;
  z: number;
  type: string;
  rot: number;
}

/** a stretch of a run's walls in one colour (linear) */
interface Band {
  bottom: number;
  top: number;
  rgb: [number, number, number];
}
/** a run of filled cells in one column: from its lowest block's bottom to its highest block's top */
interface Span {
  bottom: number;
  top: number;
  /** linear colour of its top: the highest block's */
  rgb: [number, number, number];
  /**
   * its walls, bottom up: blocks of one colour share a band. (One colour for the whole run, the top block's, painted a limestone tower
   * black for the iron railing on its edge.)
   */
  bands: Band[];
}

/** an sRGB channel (0–255) as the linear value vertex colours take */
const linear = (c: number): number => {
  const v = c / 255;
  return v < 0.04045 ? v * 0.0773993808 : Math.pow(v * 0.9478672986 + 0.0521327014, 2.4);
};

/** the runs of one column's blocks, bottom up: cells next to each other (or in the same cell) join one run (`k`: the shade of its land) */
export function columnRuns(list: Array<{ y: number; s: Pick<Style, "height" | "rgb" | "side">; k: number }>): Span[] {
  list.sort((a, b) => a.y - b.y);
  const out: Span[] = [];
  let last = -Infinity;
  for (const c of list) {
    const top = c.y + c.s.height;
    const run = out[out.length - 1];
    const rgb: [number, number, number] = [linear(Math.min(255, c.s.rgb[0] * c.k)), linear(Math.min(255, c.s.rgb[1] * c.k)), linear(Math.min(255, c.s.rgb[2] * c.k))];
    const wall: [number, number, number] = [rgb[0] * c.s.side[0], rgb[1] * c.s.side[1], rgb[2] * c.s.side[2]];
    if (run && c.y <= last + 1) {
      if (top >= run.top) {
        run.top = top;
        run.rgb = rgb;
        const under = run.bands[run.bands.length - 1]!;
        if (under.rgb.every((v, k) => v === wall[k])) under.top = top;
        else {
          // a low block (a slab) reaches up to the next one, as the run does
          under.top = c.y;
          if (under.top <= under.bottom) run.bands.pop();
          run.bands.push({ bottom: c.y, top, rgb: wall });
        }
      }
    } else out.push({ bottom: c.y, top, rgb, bands: [{ bottom: c.y, top, rgb: wall }] });
    last = Math.max(last, c.y);
  }
  return out;
}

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
    (cells[i] ??= []).push({ y: b.y, s, k: s.land ? farLandShade(b.x, b.z) : 1 });
    any = true;
  }
  if (!any) return null;
  const spans: Array<Span[] | undefined> = new Array(R * R);
  const heights = new Float32Array(R * R);
  for (let i = 0; i < R * R; i++) {
    const list = cells[i];
    if (!list) continue;
    const out = columnRuns(list);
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
        for (let c = 0; c < 3; c++) {
          span.rgb[c] = span.rgb[c]! * shade;
          // the walls of the open run keep one shade: long walls stay long quads
          if (shade === 0.62) for (const band of span.bands) band.rgb[c] = band.rgb[c]! * shade;
        }
      });
    }

  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const index: number[] = [];
  /** a quad a-b-c-d turned to face `n`, in one colour */
  const quad = (a: number[], b: number[], c: number[], d: number[], n: readonly [number, number, number], rgb: readonly number[]): void => {
    const e1 = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!];
    const e2 = [c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!];
    const cross = [e1[1]! * e2[2]! - e1[2]! * e2[1]!, e1[2]! * e2[0]! - e1[0]! * e2[2]!, e1[0]! * e2[1]! - e1[1]! * e2[0]!];
    const flip = cross[0]! * n[0] + cross[1]! * n[1] + cross[2]! * n[2] < 0;
    const order = flip ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3];
    const first = pos.length / 3;
    for (const j of order) index.push(first + j);
    for (const corner of [a, b, c, d]) {
      pos.push(...corner);
      nor.push(...n);
      col.push(rgb[0]!, rgb[1]!, rgb[2]!);
    }
  };
  const same = (a: Span | undefined, b: Span | undefined) => !!a && !!b && a.top === b.top && a.rgb.every((c, k) => c === b.rgb[k]);
  const topOf = (cx: number, cz: number) => {
    const list = spans[cx + cz * R];
    return list?.[list.length - 1];
  };
  /**
   * the walls of one side of the columns, by cell: a wall like the one of the column before it (same heights, same colour) makes that one longer,
   * so a plain wall of a building is one quad however long it is
   */
  interface Wall { cx: number; cz: number; length: number; y0: number; y1: number; rgb: readonly number[] }
  const sides = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).map(([dx, dz]) => ({ dx, dz, back: dx !== 0 ? R : 1, made: new Array<Wall[] | undefined>(R * R), walls: [] as Wall[] }));
  /** the tops, by their row: a run of equal tops along x, longer along z while the next row has the same one */
  interface Top { cx: number; cz: number; width: number; depth: number; span: Span }
  const tops: Top[] = [];
  let before: Top[] = [];
  for (let cz = 0; cz < R; cz++) {
    const row: Top[] = [];
    for (let cx = 0; cx < R; ) {
      const span = topOf(cx, cz);
      let end = cx + 1;
      while (span && end < R && same(topOf(end, cz), span)) end++;
      if (span) {
        const above = before.find((t) => t.cx === cx && t.width === end - cx && same(t.span, span));
        if (above) above.depth++;
        else tops.push({ cx, cz, width: end - cx, depth: 1, span });
        row.push(above ?? tops[tops.length - 1]!);
      }
      cx = end;
    }
    before = row;
    for (let cx = 0; cx < R; cx++) {
      const list = spans[cx + cz * R];
      if (!list) continue;
      const x = x0 + cx;
      const z = z0 + cz;
      list.forEach((span, j) => {
        // a lower run has its own top, under an overhang; an underside is never seen (the camera stays above the horizon)
        if (j < list.length - 1) {
          const y = span.top - SINK;
          quad([x - 0.5, y, z - 0.5], [x - 0.5, y, z + 0.5], [x + 0.5, y, z + 0.5], [x + 0.5, y, z - 0.5], [0, 1, 0], span.rgb);
        }
        // the walls: the parts of the run its neighbour's runs do not cover (outside the region: nothing covers it)
        for (const { dx, dz, back, made, walls } of sides) {
          const i = cx + cz * R;
          const before = (dx !== 0 ? cz : cx) > 0 ? made[i - back] : undefined;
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
          for (const [a, b] of parts)
            for (const band of span.bands) {
              const y0 = Math.max(0, Math.max(a, band.bottom) - SINK);
              const y1 = Math.min(b, band.top) - SINK;
              if (y1 - y0 < 0.01) continue;
              const same = before?.find((w) => w.y0 === y0 && w.y1 === y1 && w.rgb.every((c, k) => c === band.rgb[k]));
              if (same) same.length++;
              else walls.push({ cx, cz, length: 1, y0, y1, rgb: band.rgb });
              (made[i] ??= []).push(same ?? walls[walls.length - 1]!);
            }
        }
      });
    }
  }
  for (const { cx, cz, width, depth, span } of tops) {
    const xa = x0 + cx - 0.5;
    const za = z0 + cz - 0.5;
    const y = span.top - SINK;
    quad([xa, y, za], [xa, y, za + depth], [xa + width, y, za + depth], [xa + width, y, za], [0, 1, 0], span.rgb);
  }
  for (const { dx, dz, walls } of sides)
    for (const { cx, cz, length, y0, y1, rgb } of walls) {
      const xa = x0 + cx - 0.5;
      const za = z0 + cz - 0.5;
      if (dx !== 0) {
        const px = xa + (dx + 1) / 2;
        quad([px, y0, za], [px, y1, za], [px, y1, za + length], [px, y0, za + length], [dx, 0, 0], rgb);
      } else {
        const pz = za + (dz + 1) / 2;
        quad([xa, y0, pz], [xa, y1, pz], [xa + length, y1, pz], [xa + length, y0, pz], [0, 0, dz], rgb);
      }
    }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  geometry.setIndex(index);
  geometry.computeBoundingSphere();
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  // the cloud shadows drift over the far view too (sky.ts); one shared function, so every region shares one program
  material.onBeforeCompile = farShader;
  material.shadowSide = THREE.FrontSide;
  return new THREE.Mesh(geometry, material);
}

/** the drifting clouds, and a chunk just loaded that builds itself (growth.ts) */
const farShader = (shader: THREE.WebGLProgramParametersWithUniforms): void => {
  cloudShader(shader);
  growColumns(shader);
};

/** frees an overview mesh with its own picture and material */
export function disposeOverview(mesh: THREE.Mesh): void {
  mesh.geometry.dispose();
  const material = mesh.material as THREE.MeshLambertMaterial;
  material.map?.dispose();
  material.dispose();
}
