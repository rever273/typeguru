import { describe, expect, it } from "vitest";
import { blockType, cellKey, isWallDecor, placementError, type MapView } from "@typeguru/core";
import { LANGUAGES } from "../src/i18n";
import { resources } from "../src/i18n/allResources";
import { IDEAS, ideaSize, ideasOfTab, type IdeaBlock } from "../src/world/ideas";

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

describe("TG_013 stage 1: Ideas tabs", () => {
  it("every plan has an explicit effort and the simple ones are smaller than every complex one", () => {
    const sizes = (e: string) => IDEAS.filter((i) => i.effort === e).map((i) => i.blocks.length);
    expect(IDEAS.every((i) => i.effort === "simple" || i.effort === "complex")).toBe(true);
    expect(Math.max(...sizes("simple"))).toBeLessThan(Math.min(...sizes("complex")));
  });
  it("tabs list every plan by effort; My Home lists the home candidates and ordinary plans stay discoverable", () => {
    expect(ideasOfTab("simple").length + ideasOfTab("complex").length).toBe(IDEAS.length);
    expect(ideasOfTab("home").length).toBeGreaterThan(0);
    const simple = ideasOfTab("simple");
    for (const tab of ["simple", "complex"] as const) {
      const counts = ideasOfTab(tab).map((i) => i.blocks.length);
      expect(counts).toEqual([...counts].sort((a, b) => a - b));
    }
    expect(simple.slice(0, 3).every((i) => ideaSize(i).width < 5 && ideaSize(i).depth < 5)).toBe(true);
    for (const h of ideasOfTab("home")) expect(ideasOfTab(h.effort)).toContain(h);
  });
});

/** a short fingerprint of a plan's geometry: ids of the originals must never drift (TG_013 keeps the gallery pictures) */
const fingerprint = (blocks: IdeaBlock[]): string => {
  let h = 2166136261;
  for (const b of [...blocks].sort((a, c) => a.y - c.y || a.x - c.x || a.z - c.z || a.rot - c.rot || a.type.localeCompare(c.type)))
    for (const ch of `${b.x},${b.y},${b.z},${b.type},${b.rot};`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return h.toString(36);
};
describe("TG_013: the original ideas keep their geometry", () => {
  it("matches the recorded fingerprints", () => {
    expect(Object.fromEntries(IDEAS.filter((i) => !["gardenSeat", "flowerCross", "miniShelter"].includes(i.id)).map((i) => [i.id, `${i.blocks.length}:${fingerprint(i.blocks)}`]))).toMatchInlineSnapshot(`
      {
        "aquarium": "267:b2t49y",
        "arcade": "183:1g90ww8",
        "castleTower": "315:7uqf9h",
        "cottage": "150:lpt46f",
        "driveIn": "219:clgqkl",
        "fountain": "98:1rtlmud",
        "greenhouse": "184:1q9cov4",
        "helipad": "277:1gt2bez",
        "launchPad": "206:1c53t6c",
        "lighthouse": "266:1hs83ua",
        "modernHouse": "266:19z5qm1",
        "noodleKiosk": "90:e40zme",
        "observatory": "250:1oabeld",
        "pagoda": "410:gocni1",
        "park": "68:1eki8yn",
        "pyramid": "459:1ppimfb",
        "robot": "220:1scqtzr",
        "shop": "106:wkdv0k",
        "skatePark": "154:4z7c7i",
        "skyscraper": "580:tqjs3o",
        "stadium": "615:v3uhev",
        "temple": "631:bghl4v",
        "windmill": "147:1qm14qy",
      }
    `);
  });
});
