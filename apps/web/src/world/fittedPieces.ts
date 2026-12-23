import { blockType, onSlope, wallBehind, type BlockShape, type BlockType } from "@typeguru/core";
import type { Placed } from "./corners";

/**
 * D225: pieces that fit themselves to the block they stand or hang on. Only how they are drawn: the block and its type stay as built.
 * - `slope`: a chimney on a sloping roof piece: its shaft goes on down into the slope, so it stands in the roof and not in the air above it.
 * - `door:<window>`: a balcony on a window: a glazed balcony door in the window's own colours covers one half of it, the other half keeps its
 *   two panes.
 */
type At = (x: number, y: number, z: number) => Placed | undefined;

export function fitOf(b: Placed, at: At): string {
  const shape = blockType(b.type)?.shape;
  if (shape === "chimney") return onSlope(b.type, at(b.x, b.y - 1, b.z)?.type) ? "slope" : "";
  if (shape !== "balcony") return "";
  const [dx, dz] = wallBehind(b.rot);
  const wall = at(b.x + dx, b.y, b.z + dz)?.type;
  return blockType(wall ?? "")?.faces.some((f) => f.p === "window") ? `door:${wall}` : "";
}

export const isFitted = (form: string): boolean => form === "slope" || form.startsWith("door:");

const made = new Map<string, BlockType>();
/** the piece as it is drawn in that form: the type with the fitted shape and the surfaces it adds */
export function fittedType(t: BlockType, form: string): BlockType {
  const key = `${t.id}|${form}`;
  let own = made.get(key);
  if (!own) {
    const window = blockType(form.slice(form.indexOf(":") + 1))?.faces.find((f) => f.p === "window");
    own = form === "slope" || !window
      ? { ...t, shape: (form === "slope" ? "chimneySlope" : t.shape) as BlockShape }
      : { ...t, shape: "balconyDoor" as BlockShape, faces: [...t.faces, { p: "plain", c: window.c }, { p: "plain", c: window.a ?? "#8fcbe6" }] };
    made.set(key, own);
  }
  return own;
}
