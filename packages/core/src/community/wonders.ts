/**
 * D262, D263: the wonders live in the private folder (private/designs/queue: their list, cells and parts), so this code does not tell what is being
 * built. The site's build puts them into the Worker, never into the page. A checkout without the folder has no wonders: their places stay closed
 * (community_builds) and the campaign waits.
 */
import type { BuildingParts } from "../sharedBuildings.js";
import type { Monument, PackedCells } from "./index.js";

export interface Wonders {
  monuments: readonly Monument[];
  cells: Readonly<Record<string, PackedCells>>;
  parts: Readonly<Record<string, BuildingParts>>;
}

function find(): Wonders | undefined {
  try {
    // a glob, not an import: a checkout without the private folder simply finds nothing
    // @ts-ignore -- Vite writes the files in here; its types are not part of this package
    const found: Record<string, { WONDERS: Wonders }> = import.meta.glob("../../../../private/designs/queue/index.ts", { eager: true });
    return Object.values(found)[0]?.WONDERS;
  } catch {
    // run outside Vite (a script)
    return undefined;
  }
}

export const WONDERS: Wonders = find() ?? { monuments: [], cells: {}, parts: {} };
