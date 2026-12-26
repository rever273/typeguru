/** The compact form a monument's cells are kept in (written by `npm run community:land`), and the way to it and back. */
import type { Monument, MonumentCell } from "./index.js";

/**
 * A list of cells as it is kept: how many there are on each level (the list goes level by level from 0), then for every cell its
 * place in the zone (two bytes) and its type and turn (one byte), both in base64.
 */
export interface PackedCells {
  types: readonly string[];
  levels: readonly number[];
  places: string;
  kinds: string;
}
type Zone = Monument["zone"];

export function packCells(zone: Zone, cells: readonly MonumentCell[]): PackedCells {
  const width = zone.x1 - zone.x0 + 1;
  const types = [...new Set(cells.map((c) => c.type))];
  const levels: number[] = [];
  const places = new Uint8Array(cells.length * 2);
  const kinds = new Uint8Array(cells.length);
  if (width * (zone.z1 - zone.z0 + 1) > 65_536 || types.length > 64) throw new Error("a monument too large for the packed form");
  let level = 0;
  cells.forEach((c, i) => {
    if (c.y < level) throw new Error("the cells must go level by level");
    level = c.y;
    while (levels.length <= level) levels.push(0);
    levels[level]!++;
    const place = (c.z - zone.z0) * width + (c.x - zone.x0);
    places[i * 2] = place & 255;
    places[i * 2 + 1] = place >> 8;
    kinds[i] = types.indexOf(c.type) * 4 + c.rot;
  });
  const text = (bytes: Uint8Array) => btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(""));
  return { types, levels, places: text(places), kinds: text(kinds) };
}

/** the type of one cell of the list, read without unpacking the rest (four base64 characters hold three cells) */
export function packedTypeAt(packed: PackedCells, i: number): string | undefined {
  if (!Number.isInteger(i) || i < 0) return undefined;
  const at = Math.floor(i / 3) * 4;
  const kind = atob(packed.kinds.slice(at, at + 4)).charCodeAt(i % 3);
  // past the end there is no character, and NaN >> 2 would be the first type
  return Number.isNaN(kind) ? undefined : packed.types[kind >> 2];
}

export function unpackCells(zone: Zone, packed: PackedCells): MonumentCell[] {
  const width = zone.x1 - zone.x0 + 1;
  const places = atob(packed.places);
  const kinds = atob(packed.kinds);
  const out: MonumentCell[] = [];
  packed.levels.forEach((count, y) => {
    for (const end = out.length + count; out.length < end; ) {
      const i = out.length;
      const place = places.charCodeAt(i * 2) + places.charCodeAt(i * 2 + 1) * 256;
      const kind = kinds.charCodeAt(i);
      out.push({ x: zone.x0 + (place % width), y, z: zone.z0 + Math.floor(place / width), type: packed.types[kind >> 2]!, rot: kind & 3 });
    }
  });
  return out;
}
