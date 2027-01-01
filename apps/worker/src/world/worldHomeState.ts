import type { HomeRecipeDto, WorldHomePlaque, WorldHomeState, WorldHomeTree } from "@typeguru/contracts";
import { BLOCK_TYPES, chunkOf, isGround, mailboxOptions, planHome, PLAQUE_STYLES, plaqueOptions, satisfies, treeStage, type HomePlan, type HomeRecipe } from "@typeguru/core";
import { ApiError } from "../errors.js";
import { n, type Row } from "../routes/rows.js";
import type { Store } from "../store.js";
import { PROGRESS_SQL, progressOf as unlockOf } from "../worldProgress.js";
import { ruleError } from "./worldRules.js";

/** The stored row of a home plot, what its owner is told about it, and the first checks of every change of it. */

/** the blocks of bare ground: what a home and its tree stand on */
export const terrainTypes = new Set(BLOCK_TYPES.filter((t) => isGround(t.id)).map((t) => t.id));
export const TERRAIN_IDS = JSON.stringify([...terrainTypes]);

export interface HomeRow {
  id: number;
  home_key: string;
  owner_id: string;
  start_request_id: string;
  recipe_json: string;
  origin_x: number;
  origin_z: number;
  min_x: number;
  max_x: number;
  min_z: number;
  max_z: number;
  core_min_x: number;
  core_max_x: number;
  core_min_z: number;
  core_max_z: number;
  cx0: number;
  cx1: number;
  cz0: number;
  cz1: number;
  status: "pending" | "building" | "completed";
  expires_ms: number | null;
  revision: number;
  tree_species: string | null;
  tree_x: number | null;
  tree_z: number | null;
  tree_request_id: string | null;
  tree_chars_hw: number;
  plaque_x: number | null;
  plaque_y: number | null;
  plaque_z: number | null;
  plaque_rot: number | null;
  plaque_stats: number;
  plaque_style: WorldHomePlaque["style"];
  mailbox_finish: "plain" | "bronze" | "silver" | "gold" | "crystal";
  completed_ms: number | null;
}

export const treeOf = (r: Pick<HomeRow, "tree_species" | "tree_x" | "tree_z" | "tree_chars_hw">): WorldHomeTree | undefined =>
  r.tree_species && r.tree_x !== null && r.tree_z !== null ? { species: r.tree_species as WorldHomeTree["species"], x: n(r.tree_x), z: n(r.tree_z), stage: treeStage(n(r.tree_chars_hw)) } : undefined;
export const plaqueOf = (r: Pick<HomeRow, "plaque_x" | "plaque_y" | "plaque_z" | "plaque_rot">) =>
  r.plaque_x !== null && r.plaque_y !== null && r.plaque_z !== null ? { x: n(r.plaque_x), y: n(r.plaque_y), z: n(r.plaque_z), rot: n(r.plaque_rot) } : undefined;
export const styleOf = (v: unknown): WorldHomePlaque["style"] => ((PLAQUE_STYLES as readonly string[]).includes(String(v)) ? (v as WorldHomePlaque["style"]) : "starter");

/** the rows of the plan the owner's own blocks satisfy (any ground counts as land, as for the preview), counted without storing anything (one bounded read per call, never per placement) */
export async function progressOf(s: Store, row: HomeRow, plan: HomePlan, owner: string): Promise<NonNullable<WorldHomeState["progress"]>> {
  const ox = row.origin_x;
  const oz = row.origin_z;
  const blocks = await s
    .prepare(
      "SELECT x, y, z, type FROM world_blocks WHERE cx BETWEEN ?1 AND ?2 AND cz BETWEEN ?3 AND ?4 AND x BETWEEN ?5 AND ?6 AND z BETWEEN ?7 AND ?8 AND (creator_id = ?9 OR y = 0) LIMIT 4000",
      chunkOf(row.core_min_x),
      chunkOf(row.core_max_x),
      chunkOf(row.core_min_z),
      chunkOf(row.core_max_z),
      row.core_min_x,
      row.core_max_x,
      row.core_min_z,
      row.core_max_z,
      owner,
    )
    .all<Row>();
  const at = new Map(blocks.results.map((b) => [`${n(b.x)},${n(b.y)},${n(b.z)}`, String(b.type)]));
  const landDone = plan.land.filter(([x, z]) => terrainTypes.has(at.get(`${x + ox},0,${z + oz}`) ?? "")).length;
  const required = plan.elements.filter((e) => e.required);
  const structureDone = required.filter((e) => {
    const found = at.get(`${e.x + ox},${e.y},${e.z + oz}`);
    return found !== undefined && satisfies(e, found);
  }).length;
  return { land: { done: landDone, total: plan.land.length }, structure: { done: structureDone, total: required.length } };
}

export async function stateOf(s: Store, row: HomeRow | null, owner: string, nowMs: number): Promise<WorldHomeState> {
  if (!row) return { status: "none", expired: false };
  const recipe = JSON.parse(row.recipe_json) as HomeRecipeDto;
  const expired = row.expires_ms !== null && row.expires_ms <= nowMs;
  const state: WorldHomeState = {
    status: row.status,
    expired,
    key: row.home_key,
    recipe,
    plot: [row.min_x, row.min_z, row.max_x, row.max_z],
    core: [row.core_min_x, row.core_min_z, row.core_max_x, row.core_max_z],
    expiresAt: row.expires_ms === null ? null : new Date(row.expires_ms).toISOString(),
    revision: row.revision,
  };
  if (row.status === "completed") {
    // a completed home is never checked against its architecture again
    const tree = treeOf(row);
    if (tree) state.tree = tree;
    state.plaque = plaqueOf(row) ?? null;
    // the owner's saved cosmetic choices and what each asks for (one read of the owner's few state rows)
    const progress = unlockOf((await s.prepare(PROGRESS_SQL, owner).all<Row>()).results);
    state.settings = { showStats: row.plaque_stats === 1, plaqueStyle: styleOf(row.plaque_style), mailboxFinish: row.mailbox_finish, plaqueOptions: plaqueOptions(progress), mailboxOptions: mailboxOptions(progress) };
    return state;
  }
  try {
    state.progress = await progressOf(s, row, planHome(recipe as HomeRecipe), owner);
  } catch {
    // a recipe of a retired version cannot be rebuilt by this code: no progress, the plot and its protection still stand
  }
  return state;
}

export const homeRead = (s: Store, owner: string): D1PreparedStatement => s.prepare("SELECT * FROM world_homes WHERE owner_id = ?1", owner);
export const homeOf = (r: D1Result<Row> | undefined): HomeRow | null => (r!.results[0] as HomeRow | undefined) ?? null;
export const ownRow = (s: Store, owner: string): Promise<HomeRow | null> => homeRead(s, owner).first<HomeRow>();

/** the reads of a change of a home, first in its batch: may the owner edit the world (`checkMayEdit`), and the home there is */
export const editReads = (s: Store, owner: string): D1PreparedStatement[] => [
  s.prepare("SELECT mode FROM world_meta WHERE id = 1"),
  s.prepare("SELECT 1 AS b FROM world_blocked WHERE owner_id = ?1", owner),
  s.prepare("SELECT deleting_at FROM owners WHERE id = ?1", owner),
  homeRead(s, owner),
];
type Read = D1Result<Row> | undefined;
export function checkMayEdit(meta: Read, blocked: Read, deleting: Read): void {
  if (deleting!.results[0]?.deleting_at) throw new ApiError(409, "ACCOUNT_DELETING", "This account is being deleted");
  if (meta!.results[0]?.mode === "read_only") throw ruleError("WORLD_READ_ONLY");
  if (blocked!.results.length) throw ruleError("WORLD_BLOCKED");
}
