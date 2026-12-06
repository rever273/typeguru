import { describe, expect, it } from "vitest";
import { blockType, cellKey, isWallDecor, placementError, type MapView } from "@typeguru/core";
import { LANGUAGES, resources } from "../src/i18n";
import { IDEAS, ideaSize, type IdeaBlock } from "../src/world/ideas";

/** builds a plan level by level (on land under every column), as a person would: each block must pass the page's own rules */
function buildable(blocks: IdeaBlock[]): string[] {
  const whole = new Map<string, IdeaBlock>();
  const decor = new Map<string, IdeaBlock[]>();
  const map: MapView = {
    has: (x, y, z) => y === 0 ? columns.has(`${x},${z}`) : whole.has(cellKey(x, y, z)) || decor.has(cellKey(x, y, z)),
    typeAt: (x, y, z) => (y === 0 ? (columns.has(`${x},${z}`) ? "grass" : undefined) : (whole.get(cellKey(x, y, z)) ?? decor.get(cellKey(x, y, z))?.[0])?.type),
    rotAt: (x, y, z) => (whole.get(cellKey(x, y, z)) ?? decor.get(cellKey(x, y, z))?.[0])?.rot,
    decorRots: (x, y, z) => decor.get(cellKey(x, y, z))?.map((b) => b.rot) ?? [],
    land: 1,
  };
  const columns = new Set(blocks.map((b) => `${b.x},${b.z}`));
  const errors: string[] = [];
  const levels = [...new Set(blocks.map((b) => b.y))].sort((a, b) => a - b);
  for (const y of levels) {
    // whole blocks first, then the decor that hangs on them; passes until nothing more fits (a block may need its neighbour first)
    let left = blocks.filter((b) => b.y === y).sort((a, b) => Number(isWallDecor(a.type)) - Number(isWallDecor(b.type)));
    for (let moved = true; moved && left.length; ) {
      moved = false;
      const next: IdeaBlock[] = [];
      for (const b of left) {
        const why = blockType(b.type) ? placementError(map, b.type, b.x, b.y, b.z, b.rot) : "UNKNOWN_TYPE";
        if (why === "NO_SUPPORT" || why === "NO_WALL") {
          next.push(b);
          continue;
        }
        if (why) errors.push(`${b.type}@${b.x},${b.y},${b.z}: ${why}`);
        moved = true;
        if (isWallDecor(b.type)) decor.set(cellKey(b.x, b.y, b.z), [...(decor.get(cellKey(b.x, b.y, b.z)) ?? []), b]);
        else whole.set(cellKey(b.x, b.y, b.z), b);
      }
      left = next;
    }
    for (const b of left) errors.push(`${b.type}@${b.x},${b.y},${b.z}: ${placementError(map, b.type, b.x, b.y, b.z, b.rot)}`);
  }
  return errors;
}

describe("D155: building ideas", () => {
  it.each(IDEAS.map((i) => [i.id, i] as const))("%s can be built by the world's rules", (_id, idea) => {
    expect(buildable(idea.blocks)).toEqual([]);
    const { height } = ideaSize(idea);
    expect(height).toBeLessThanOrEqual(25);
  });
  it.each(LANGUAGES.map((l) => l.code))("%s names and describes every idea", (code) => {
    const items = (resources[code].translation as unknown as { world: { ideas: { items: Record<string, { name: string; desc: string }> } } }).world.ideas.items;
    expect(Object.keys(items).sort()).toEqual(IDEAS.map((i) => i.id).sort());
    for (const i of IDEAS) expect(items[i.id]!.name && items[i.id]!.desc).toBeTruthy();
  });
});
