import type { Context, Hono } from "hono";
import type { ZodType } from "zod";
import { WorldHomeCancelSchema, WorldHomePlantSchema, WorldHomeSettingsSchema, WorldHomeStartSchema, WorldPresenceSchema, type HomeRecipeDto, type WorldHomeVisitResult, type WorldHomePlaque, type WorldHomePlots, type WorldHomeState, type WorldHomeTree } from "@typeguru/contracts";
import { overlapsIdea } from "./worldCommunityIdeas.js";
import { LETTER_SPOTS, LETTER_TTL_MS, isLetterLang, PLAQUE_STYLES, levelFromTotal, mailboxOptions, plaqueOptions, BLOCK_TYPES, HOME_RECIPE_VERSION, HOME_TUNING, WORLD, acceptedTypes, chunkOf, planHome, plaqueSupport, plotOf, recipeProblem, satisfies, treeStage, TREE_CLEAR_HEIGHT, type HomePlan, type HomeRecipe } from "@typeguru/core";
import { ApiError } from "./errors.js";
import { accountOf, readOwner } from "./owner.js";
import { hit, LIMITS } from "./limits.js";
import { PROGRESS_SQL, progressOf as unlockOf } from "./worldProgress.js";
import type { Store } from "./store.js";
import type { AppEnv, Deps } from "./types.js";

/**
 * TG_013 stage 4: protected home plots (migration 0036). The Worker rebuilds the plan from a validated recipe, checks the place against the
 * world (foreign structures at any height, monument land, reachable ground, other plots) and stores ONE pending row per account. Protection
 * starts by the trigger of world_actions with the first accepted paid build in the footprint, in the same transaction as that build, so a
 * preview, a refused build or an abandoned choice never reserves anything. Everything private is read from the session, never from a body id.
 */

const terrainTypes = new Set(BLOCK_TYPES.filter((t) => t.terrain).map((t) => t.id));
const TERRAIN_IDS = JSON.stringify([...terrainTypes]);
const n = (v: unknown): number => Number(v ?? 0);

interface HomeRow {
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

const treeOf = (r: Pick<HomeRow, "tree_species" | "tree_x" | "tree_z" | "tree_chars_hw">): WorldHomeTree | undefined =>
  r.tree_species && r.tree_x !== null && r.tree_z !== null ? { species: r.tree_species as WorldHomeTree["species"], x: n(r.tree_x), z: n(r.tree_z), stage: treeStage(n(r.tree_chars_hw)) } : undefined;
const plaqueOf = (r: Pick<HomeRow, "plaque_x" | "plaque_y" | "plaque_z" | "plaque_rot">) =>
  r.plaque_x !== null && r.plaque_y !== null && r.plaque_z !== null ? { x: n(r.plaque_x), y: n(r.plaque_y), z: n(r.plaque_z), rot: n(r.plaque_rot) } : undefined;
const styleOf = (v: unknown): WorldHomePlaque["style"] => ((PLAQUE_STYLES as readonly string[]).includes(String(v)) ? (v as WorldHomePlaque["style"]) : "starter");

/** the owner's lifetime validated practice characters: the sum over the languages of the folded lesson state (never read per tree in public answers) */
const LIFETIME_CHARS = "(SELECT COALESCE(SUM(chars_total), 0) FROM owner_state WHERE owner_id = ?1)";

interface HomeHelpers {
  actor(c: Context<AppEnv>): Promise<string>;
  limited(c: Context<AppEnv>, route: () => Promise<Response>): Promise<Response>;
  smallBody<T>(c: Context<AppEnv>, schema: ZodType<T>, max?: number): Promise<T>;
  ruleError(code: string, details?: unknown): ApiError;
  gate(c: Context<AppEnv>): Promise<void>;
}

/** TG_013 stage 9: how many pages of the owner are open (people at home) and how long ago a lesson was finished (warm windows, smoke); nothing else */
/** TG_013 stage 10: an earned mailbox finish other than plain, drawn on the mailboxes of a finished home for everybody */
const FINISHES = new Set(["bronze", "silver", "gold", "crystal"]);
/** a page counts as open for this long after its last heartbeat (the same window as the online count) */
const PRESENCE_ONLINE_MS = 150_000;
const PRACTICE_RECENT_MS = 15 * 60_000;
/** the UTC day number of a time (guests count per UTC day) */
const utcDay = (ms: number): number => Math.floor(ms / 86_400_000);
function lifeOf(r: Record<string, unknown>, nowMs: number): { residents?: number; practisedAgo?: number } {
  const out: { residents?: number; practisedAgo?: number } = {};
  if (n(r.pages) > 0) out.residents = Math.min(n(r.pages), 9);
  const at = typeof r.practised === "string" ? Date.parse(r.practised) : NaN;
  if (Number.isFinite(at) && nowMs - at >= -60_000 && nowMs - at <= PRACTICE_RECENT_MS) out.practisedAgo = Math.max(0, Math.round((nowMs - at) / 1000));
  return out;
}
/** TG_014: the letters lying around a home, from the read's JSON array (only valid rows, at most LETTER_SPOTS) */
function lettersOf(v: unknown): { letters?: NonNullable<WorldHomePlots["plots"][number]["letters"]> } {
  if (typeof v !== "string") return {};
  let rows: unknown;
  try {
    rows = JSON.parse(v);
  } catch {
    return {};
  }
  if (!Array.isArray(rows)) return {};
  const letters = rows
    .filter((x): x is [number, "en" | "ru" | "es", string] => Array.isArray(x) && Number.isSafeInteger(x[0]) && isLetterLang(x[1]) && typeof x[2] === "string")
    .slice(0, LETTER_SPOTS);
  return letters.length ? { letters } : {};
}
const conflict = (kind: string, text: string, details: Record<string, unknown> = {}): ApiError => new ApiError(409, "PLOT_CONFLICT", text, { kind, ...details });

/** the rows of the plan the owner's own blocks satisfy (any ground counts as land, as for the preview), counted without storing anything (one bounded read per call, never per placement) */
async function progressOf(s: Store, row: HomeRow, plan: HomePlan, owner: string): Promise<NonNullable<WorldHomeState["progress"]>> {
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
    .all<Record<string, unknown>>();
  const at = new Map(blocks.results.map((b) => [`${n(b.x)},${n(b.y)},${n(b.z)}`, String(b.type)]));
  const landDone = plan.land.filter(([x, z]) => terrainTypes.has(at.get(`${x + ox},0,${z + oz}`) ?? "")).length;
  const required = plan.elements.filter((e) => e.required);
  const structureDone = required.filter((e) => {
    const found = at.get(`${e.x + ox},${e.y},${e.z + oz}`);
    return found !== undefined && satisfies(e, found);
  }).length;
  return { land: { done: landDone, total: plan.land.length }, structure: { done: structureDone, total: required.length } };
}

async function stateOf(s: Store, row: HomeRow | null, owner: string, nowMs: number): Promise<WorldHomeState> {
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
    const progress = unlockOf((await s.prepare(PROGRESS_SQL, owner).all<Record<string, unknown>>()).results);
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

export function homeRoutes(app: Hono<AppEnv>, deps: Deps, h: HomeHelpers): void {
  const ownRow = (s: Store, owner: string) => s.prepare("SELECT * FROM world_homes WHERE owner_id = ?1", owner).first<HomeRow>();

  // the caller's own home; a visitor without an account has none
  app.get("/api/v1/world/home", async (c) => {
    const account = await accountOf(c);
    if (!account) return c.json({ status: "none", expired: false } satisfies WorldHomeState);
    const s = c.get("store");
    const nowMs = deps.now().getTime();
    let row = await ownRow(s, account.id);
    // growth only ever goes up: lift the tree's mark to the owner's lifetime characters now (merged or rebuilt progress included)
    if (row?.tree_species) {
      await s.prepare(`UPDATE world_homes SET tree_chars_hw = ${LIFETIME_CHARS} WHERE owner_id = ?1 AND tree_chars_hw < ${LIFETIME_CHARS}`, account.id).run();
      row = await ownRow(s, account.id);
    }
    // a choice that lost the race for its ground can never start: drop it so the owner may choose again (nothing was built or paid for it)
    if (row?.status === "pending") {
      const taken = await s
        .prepare(
          `SELECT 1 AS t FROM world_home_chunks c JOIN world_homes h ON h.id = c.home_id
           WHERE c.cx BETWEEN ?1 AND ?2 AND c.cz BETWEEN ?3 AND ?4 AND h.id <> ?5 AND h.status IN ('building', 'completed')
             AND (h.expires_ms IS NULL OR h.expires_ms > ?6)
             AND h.min_x <= ?7 AND h.max_x >= ?8 AND h.min_z <= ?9 AND h.max_z >= ?10 LIMIT 1`,
          row.cx0, row.cx1, row.cz0, row.cz1, row.id, nowMs, row.max_x, row.min_x, row.max_z, row.min_z,
        )
        .first();
      if (taken) {
        await s.batch([
          s.prepare("DELETE FROM world_home_chunks WHERE home_id = ?1 AND EXISTS (SELECT 1 FROM world_homes WHERE id = ?1 AND status = 'pending')", row.id),
          s.prepare("DELETE FROM world_homes WHERE id = ?1 AND status = 'pending'", row.id),
        ]);
        row = null;
      }
    }
    return c.json(await stateOf(s, row, account.id, nowMs));
  });

  // the protecting plots of the asked chunks: a key and a rectangle each, no owner and nothing private
  // the public reads are throttled per address like the block info route
  const ipLimit = async (c: Context<AppEnv>) => {
    const ip = c.req.header("CF-Connecting-IP");
    if (ip && !(await hit(c.get("store"), LIMITS.worldInfoPerIp, ip, deps.now().getTime(), c.env.BETTER_AUTH_SECRET))) throw h.ruleError("WORLD_RATE_LIMITED");
  };

  app.get("/api/v1/world/homes", async (c) => {
    await ipLimit(c);
    const raw = (c.req.query("keys") ?? "").split(",").filter(Boolean);
    if (raw.length === 0 || raw.length > 64) throw new ApiError(400, "VALIDATION_ERROR", "Ask for 1 to 64 chunks");
    const limit = Math.ceil(WORLD.maxXZ / WORLD.chunk) + 1;
    const keys = [...new Set(raw)].map((k) => {
      const m = /^(-?\d{1,6}):(-?\d{1,6})$/.exec(k);
      const cx = Number(m?.[1]);
      const cz = Number(m?.[2]);
      if (!m || Math.abs(cx) > limit || Math.abs(cz) > limit) throw new ApiError(400, "VALIDATION_ERROR", "A chunk key is invalid");
      return [cx, cz] as const;
    });
    const rows = await c
      .get("store")
      .prepare(
        `SELECT DISTINCT h.home_key, h.min_x, h.min_z, h.max_x, h.max_z, h.status, h.revision, h.tree_species, h.tree_x, h.tree_z, h.tree_chars_hw, h.plaque_x, h.plaque_y, h.plaque_z, h.plaque_rot, h.plaque_style,
           CASE WHEN h.status = 'completed' AND l.hidden = 0 AND o.deleting_at IS NULL THEN h.mailbox_finish END AS mailbox_finish,
           -- TG_013 stage 9: only for a finished home whose owner is on the board and not hidden (anything unknown counts as hidden)
           CASE WHEN h.status = 'completed' AND l.hidden = 0 AND o.deleting_at IS NULL THEN
             (SELECT COUNT(*) FROM world_presence p WHERE p.home_key = h.home_key AND p.seen_ms >= ?3) END AS pages,
           CASE WHEN h.status = 'completed' AND l.hidden = 0 AND o.deleting_at IS NULL THEN
             (SELECT MAX(s.last_ended_at) FROM owner_state s WHERE s.owner_id = h.owner_id) END AS practised,
           -- TG_014: the letters lying around the home, under the same visibility rule (the letter and place only)
           CASE WHEN h.status = 'completed' AND l.hidden = 0 AND o.deleting_at IS NULL THEN
             (SELECT json_group_array(json_array(d.id, d.lang, d.letter)) FROM world_letter_drops d WHERE d.home_id = h.id AND d.created_ms >= ?4) END AS letters
         FROM json_each(?1) k
         JOIN world_home_chunks c ON c.cx = json_extract(k.value, '$[0]') AND c.cz = json_extract(k.value, '$[1]')
         JOIN world_homes h ON h.id = c.home_id JOIN owners o ON o.id = h.owner_id LEFT JOIN leaderboard l ON l.user_id = h.owner_id
         WHERE h.status IN ('building', 'completed') AND (h.expires_ms IS NULL OR h.expires_ms > ?2) LIMIT 500`,
        JSON.stringify(keys),
        deps.now().getTime(),
        deps.now().getTime() - PRESENCE_ONLINE_MS,
        deps.now().getTime() - LETTER_TTL_MS,
      )
      .all<Record<string, unknown>>();
    const out: WorldHomePlots = {
      plots: rows.results.map((r) => {
        const row = r as unknown as HomeRow;
        return { key: String(r.home_key), plot: [n(r.min_x), n(r.min_z), n(r.max_x), n(r.max_z)], status: r.status === "completed" ? "completed" : "building", ...(r.status === "building" && n(r.revision) > 9 ? { hideOutline: true as const } : {}), tree: treeOf(row), ...(plaqueOf(row) ? { plaque: { ...plaqueOf(row)!, style: styleOf(r.plaque_style) } } : {}), ...lifeOf(r, deps.now().getTime()), ...(r.status === "completed" && FINISHES.has(String(r.mailbox_finish)) ? { mailbox: String(r.mailbox_finish) as "bronze" } : {}), ...lettersOf(r.letters) };
      }),
    };
    return c.json(out);
  });

  // The opaque key protects a newer choice in another tab. The owner comes from the session.
  app.post("/api/v1/world/home/cancel", (c) =>
    h.limited(c, async () => {
      const { key } = await h.smallBody(c, WorldHomeCancelSchema, 256);
      const owner = await h.actor(c);
      const s = c.get("store");
      // Chunk references cascade. A concurrent first build makes the deletion a no-op.
      await s.prepare("DELETE FROM world_homes WHERE owner_id = ?1 AND home_key = ?2 AND status = 'pending'", owner, key).run();
      const current = await ownRow(s, owner);
      return c.json(current ? await stateOf(s, current, owner, deps.now().getTime()) : { status: "none", expired: false });
    }),
  );

  app.post("/api/v1/world/home/start", (c) =>
    h.limited(c, async () => {
      const body = await h.smallBody(c, WorldHomeStartSchema, 4096);
      const owner = await h.actor(c);
      await h.gate(c);
      const s = c.get("store");
      const nowMs = deps.now().getTime();
      const recipe = body.recipe as HomeRecipe;
      let plan: HomePlan;
      try {
        if (recipe.v !== HOME_RECIPE_VERSION || recipeProblem(recipe)) throw new Error("recipe");
        plan = planHome(recipe);
      } catch {
        throw new ApiError(422, "HOME_RECIPE_INVALID", "This home design cannot be built");
      }
      const { plot, core } = plotOf(plan, body.x, body.z);
      if (Math.max(Math.abs(plot[0]), Math.abs(plot[1]), Math.abs(plot[2]), Math.abs(plot[3])) > WORLD.maxXZ - 64) throw new ApiError(422, "HOME_OUT_OF_WORLD", "This place is outside the world");
      const [px0, pz0, px1, pz1] = plot;
      const cr = { cx0: chunkOf(px0), cx1: chunkOf(px1), cz0: chunkOf(pz0), cz1: chunkOf(pz1) };
      // every check in one round trip
      const [meta, blocked, deleting, existing, overlap, reserved, rectangle, structures, offTerrain, shore, towerRow, ideaRows] = await s.batch([
        s.prepare("SELECT mode FROM world_meta WHERE id = 1"),
        s.prepare("SELECT 1 AS b FROM world_blocked WHERE owner_id = ?1", owner),
        s.prepare("SELECT deleting_at FROM owners WHERE id = ?1", owner),
        s.prepare("SELECT * FROM world_homes WHERE owner_id = ?1", owner),
        s.prepare(
          `SELECT h.home_key, h.min_x, h.min_z, h.max_x, h.max_z FROM world_home_chunks c JOIN world_homes h ON h.id = c.home_id
           WHERE c.cx BETWEEN ?1 AND ?2 AND c.cz BETWEEN ?3 AND ?4 AND h.owner_id <> ?5 AND h.status IN ('building', 'completed') AND (h.expires_ms IS NULL OR h.expires_ms > ?6)
             AND h.min_x <= ?8 AND h.max_x >= ?7 AND h.min_z <= ?10 AND h.max_z >= ?9 LIMIT 1`,
          cr.cx0, cr.cx1, cr.cz0, cr.cz1, owner, nowMs, px0, px1, pz0, pz1,
        ),
        s.prepare("SELECT x, z, slug FROM community_reserved WHERE x BETWEEN ?1 AND ?2 AND z BETWEEN ?3 AND ?4 LIMIT 1", px0, px1, pz0, pz1),
        s.prepare("SELECT slug FROM community_builds WHERE reserved_at IS NULL AND x0 <= ?2 AND x1 >= ?1 AND z0 <= ?4 AND z1 >= ?3 LIMIT 1", px0, px1, pz0, pz1),
        // anything standing above the ground that is not this account's own, at any height, in the whole plot
        s.prepare(
          `SELECT x, y, z, type FROM world_blocks WHERE cx BETWEEN ?1 AND ?2 AND cz BETWEEN ?3 AND ?4 AND x BETWEEN ?5 AND ?6 AND z BETWEEN ?7 AND ?8 AND y >= 1 AND (creator_id IS NULL OR creator_id <> ?9) LIMIT 1`,
          cr.cx0, cr.cx1, cr.cz0, cr.cz1, px0, px1, pz0, pz1, owner,
        ),
        // sea-level pieces that are not bare ground (bridges, boats, buoys) of somebody else
        s.prepare(
          `SELECT x, y, z, type FROM world_blocks WHERE cx BETWEEN ?1 AND ?2 AND cz BETWEEN ?3 AND ?4 AND x BETWEEN ?5 AND ?6 AND z BETWEEN ?7 AND ?8 AND y = 0 AND (creator_id IS NULL OR creator_id <> ?9) AND type NOT IN (SELECT value FROM json_each(?10)) LIMIT 1`,
          cr.cx0, cr.cx1, cr.cz0, cr.cz1, px0, px1, pz0, pz1, owner, TERRAIN_IDS,
        ),
        // Check only the required footprint. The yard can extend over water.
        s.prepare(
          `SELECT 1 AS missing FROM json_each(?1) cell
           WHERE NOT EXISTS (SELECT 1 FROM world_blocks b
             WHERE b.x = ?2 + json_extract(cell.value, '$[0]') AND b.z = ?3 + json_extract(cell.value, '$[1]')
               AND b.y = 0 AND b.type IN (SELECT value FROM json_each(?4))) LIMIT 1`,
          JSON.stringify(plan.land), body.x, body.z, TERRAIN_IDS,
        ),
        // the statistics tower's footprint and its one-cell ring are kept clear
        s.prepare("SELECT 1 AS t FROM world_tower WHERE id = 1 AND status = 'active' AND x0 - 1 <= ?2 AND x1 + 1 >= ?1 AND z0 - 1 <= ?4 AND z1 + 1 >= ?3", px0, px1, pz0, pz1),
        s.prepare("SELECT id, x, z FROM community_ideas WHERE status = 'active'"),
      ]);
      if (deleting!.results[0]?.deleting_at) throw new ApiError(409, "ACCOUNT_DELETING", "This account is being deleted");
      if (meta!.results[0]?.mode === "read_only") throw h.ruleError("WORLD_READ_ONLY");
      if (blocked!.results.length) throw h.ruleError("WORLD_BLOCKED");

      const row = (existing!.results[0] as HomeRow | undefined) ?? null;
      // the same start again (a retry, a second tab) is answered with what it made
      if (row && row.start_request_id === body.requestId) return c.json(await stateOf(s, row, owner, nowMs));
      if (row?.status === "completed") throw new ApiError(409, "HOME_EXISTS", "This account already has a home");
      if (row?.status === "building" && row.expires_ms !== null && row.expires_ms > nowMs) throw new ApiError(409, "HOME_ACTIVE", "This account is already building a home");

      const other = overlap!.results[0];
      if (other) throw conflict("plot", "Another home is protected here", { plot: [n(other.min_x), n(other.min_z), n(other.max_x), n(other.max_z)] });
      if (reserved!.results[0] || rectangle!.results[0] || towerRow!.results[0]) throw conflict("monument", "This place is kept for a shared monument");
      // D211: the area of a community build is kept for it (a home here would lock the idea: nobody could build in the plot)
      if (ideaRows!.results.some((r) => overlapsIdea(String(r.id), n(r.x), n(r.z), px0, pz0, px1, pz1))) throw conflict("monument", "This place is kept for a shared monument");
      const structure = structures!.results[0];
      if (structure) throw conflict("structure", "Somebody else's building stands in this plot", { x: n(structure.x), y: n(structure.y), z: n(structure.z), type: String(structure.type) });
      const piece = offTerrain!.results[0];
      if (piece) throw conflict("structure", "Somebody else's building stands in this plot", { x: n(piece.x), y: n(piece.y), z: n(piece.z), type: String(piece.type) });
      if (shore!.results.length) throw conflict("ocean", "Extend the shore under the full footprint first");

      const key = crypto.randomUUID().replace(/-/g, "").slice(0, 24);
      const ttl = HOME_TUNING.inactivityDays * 86_400_000;
      const statements = [
        // an expired or unclaimed earlier choice goes (its chunk rows with it); built blocks stay
        ...(row
          ? [
              s.prepare("DELETE FROM world_home_chunks WHERE home_id = ?1 AND EXISTS (SELECT 1 FROM world_homes WHERE id = ?1 AND (status = 'pending' OR expires_ms <= ?2))", row.id, nowMs),
              s.prepare("DELETE FROM world_homes WHERE id = ?1 AND (status = 'pending' OR expires_ms <= ?2)", row.id, nowMs),
            ]
          : []),
        s.prepare(
          `INSERT INTO world_homes(home_key, owner_id, start_request_id, recipe_version, recipe_json, origin_x, origin_z, min_x, max_x, min_z, max_z,
             core_min_x, core_max_x, core_min_z, core_max_z, cx0, cx1, cz0, cz1, status, ttl_ms, created_ms, last_progress_ms, expires_ms)
           VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, 'pending', ?20, ?21, ?21, ?22)`,
          key, owner, body.requestId, HOME_RECIPE_VERSION, JSON.stringify(recipe), body.x, body.z, px0, px1, pz0, pz1, core[0], core[2], core[1], core[3], cr.cx0, cr.cx1, cr.cz0, cr.cz1, ttl, nowMs, nowMs + HOME_TUNING.pendingMinutes * 60_000,
        ),
      ];
      for (let cx = cr.cx0; cx <= cr.cx1; cx++) for (let cz = cr.cz0; cz <= cr.cz1; cz++) statements.push(s.prepare("INSERT INTO world_home_chunks(cx, cz, home_id) SELECT ?1, ?2, id FROM world_homes WHERE owner_id = ?3", cx, cz, owner));
      statements.push(s.prepare("SELECT * FROM world_homes WHERE owner_id = ?1", owner));
      try {
        const results = await s.batch(statements);
        return c.json(await stateOf(s, results[results.length - 1]!.results[0] as unknown as HomeRow, owner, nowMs), 201);
      } catch (e) {
        // a parallel start of this account committed first (UNIQUE owner): its outcome, or "already building"
        const again = await ownRow(s, owner);
        if (again && again.start_request_id === body.requestId) return c.json(await stateOf(s, again, owner, nowMs));
        if (again && /UNIQUE/i.test(String(e))) throw new ApiError(409, "HOME_ACTIVE", "This account is already building a home");
        throw e;
      }
    }),
  );

  // TG_013 stage 6: plant the personal tree. One UPDATE turns the plot into a completed home only if, in that same transaction, the revision
  // is the one the owner saw, the plot is unexpired, every required land cell and structure block stands (the owner's own, a compatible
  // type), and the tree's cell has ground and an empty column: no half-completed state, whatever is edited concurrently.
  app.post("/api/v1/world/home/plant", (c) =>
    h.limited(c, async () => {
      const body = await h.smallBody(c, WorldHomePlantSchema, 2048);
      const owner = await h.actor(c);
      await h.gate(c);
      const s = c.get("store");
      const nowMs = deps.now().getTime();
      const [meta, blocked, deleting, existing] = await s.batch([
        s.prepare("SELECT mode FROM world_meta WHERE id = 1"),
        s.prepare("SELECT 1 AS b FROM world_blocked WHERE owner_id = ?1", owner),
        s.prepare("SELECT deleting_at FROM owners WHERE id = ?1", owner),
        s.prepare("SELECT * FROM world_homes WHERE owner_id = ?1", owner),
      ]);
      const row = (existing!.results[0] as HomeRow | undefined) ?? null;
      if (!row) throw new ApiError(409, "HOME_NOT_ACTIVE", "Start a home and build it first");
      if ((row.status === "pending" || body.expectedKey !== undefined) && row.home_key !== body.expectedKey)
        throw new ApiError(409, "HOME_CHANGED", "The selected home changed");
      // the same planting again (a retry, a second tab) answers with what it made
      if (row.status === "completed") {
        if (row.tree_request_id === body.requestId) return c.json(await stateOf(s, row, owner, nowMs));
        throw new ApiError(409, "HOME_COMPLETE", "This home already has its tree");
      }
      if (deleting!.results[0]?.deleting_at) throw new ApiError(409, "ACCOUNT_DELETING", "This account is being deleted");
      if (meta!.results[0]?.mode === "read_only") throw h.ruleError("WORLD_READ_ONLY");
      if (blocked!.results.length) throw h.ruleError("WORLD_BLOCKED");
      const adminFinish = row.status === "pending" && !!(await s.prepare("SELECT 1 FROM user_roles WHERE user_id = ?1 AND role = 'admin'", owner).first());
      if ((!adminFinish && row.status !== "building") || row.expires_ms === null || row.expires_ms <= nowMs) throw new ApiError(409, "HOME_NOT_ACTIVE", "This home's protection has lapsed or not started");
      if (row.revision !== body.expectedRevision) throw new ApiError(409, "HOME_CHANGED", "The home changed since you looked: check it again", { revision: row.revision });
      let plan: HomePlan;
      try {
        plan = planHome(JSON.parse(row.recipe_json) as HomeRecipe);
      } catch {
        throw new ApiError(422, "HOME_RECIPE_INVALID", "This home design can no longer be built by this version");
      }
      const ox = row.origin_x;
      const oz = row.origin_z;
      if (!plan.treeCells.some(([x, z]) => x + ox === body.x && z + oz === body.z)) throw new ApiError(422, "TREE_POSITION", "The tree must stand in a marked cell of the yard");

      const sets: string[][] = [];
      const setOf = new Map<string, number>();
      const cells: number[][] = [];
      for (const e of plan.elements) {
        if (!e.required) continue;
        const types = acceptedTypes(e);
        const key = types.join(",");
        let i = setOf.get(key);
        if (i === undefined) {
          i = sets.length;
          setOf.set(key, i);
          sets.push(types);
        }
        cells.push([e.x + ox, e.y, e.z + oz, i]);
      }
      for (const [x, z] of plan.land) cells.push([x + ox, 0, z + oz, -1]);
      const req = JSON.stringify({ s: sets, e: cells });
      const support = plan.plaque ? plaqueSupport(plan.plaque) : null;
      const plaque = plan.plaque;
      const results = await s.batch([
        s.prepare(
          `UPDATE world_homes SET status = 'completed', expires_ms = NULL, completed_ms = ?3, last_progress_ms = ?3, revision = revision + 1,
             tree_species = ?4, tree_x = ?5, tree_z = ?6, tree_request_id = ?7,
             tree_chars_hw = (SELECT COALESCE(SUM(chars_total), 0) FROM owner_state WHERE owner_id = ?2),
             plaque_x = ?10, plaque_y = ?11, plaque_z = ?12, plaque_rot = ?13, plaque_wx = ?14, plaque_wz = ?15
           WHERE id = ?1 AND owner_id = ?2 AND home_key = ?18 AND expires_ms > ?3 AND revision = ?8
             AND (status = 'building' OR (status = 'pending'
               AND EXISTS (SELECT 1 FROM user_roles WHERE user_id = ?2 AND role = 'admin')
               AND NOT EXISTS (
                 SELECT 1 FROM world_home_chunks mine JOIN world_home_chunks other ON mine.cx = other.cx AND mine.cz = other.cz
                 JOIN world_homes h ON other.home_id = h.id
                 WHERE mine.home_id = ?1 AND h.id <> ?1 AND h.status IN ('building', 'completed')
                   AND (h.expires_ms IS NULL OR h.expires_ms > ?3)
                   AND h.min_x <= world_homes.max_x AND h.max_x >= world_homes.min_x
                   AND h.min_z <= world_homes.max_z AND h.max_z >= world_homes.min_z)
               AND NOT EXISTS (
                 SELECT 1 FROM world_blocks f WHERE f.x BETWEEN world_homes.min_x AND world_homes.max_x
                   AND f.z BETWEEN world_homes.min_z AND world_homes.max_z AND f.creator_id IS NOT ?2
                   AND (f.y > 0 OR f.type NOT IN (SELECT value FROM json_each(?17))))
               AND NOT EXISTS (SELECT 1 FROM world_tower t WHERE t.status = 'active'
                 AND t.x0 - 1 <= world_homes.max_x AND t.x1 + 1 >= world_homes.min_x
                 AND t.z0 - 1 <= world_homes.max_z AND t.z1 + 1 >= world_homes.min_z)))

             AND NOT EXISTS (SELECT 1 FROM world_blocked WHERE owner_id = ?2) AND (SELECT mode FROM world_meta WHERE id = 1) <> 'read_only'
             AND EXISTS (SELECT 1 FROM world_blocks WHERE x = ?5 AND z = ?6 AND y = 0 AND type IN (SELECT value FROM json_each(?17)))
             AND (?10 IS NULL OR NOT EXISTS (SELECT 1 FROM world_blocks WHERE x = ?10 AND y = ?11 AND z = ?12))
             AND (?14 IS NULL OR EXISTS (SELECT 1 FROM world_blocks WHERE x = ?14 AND y = ?11 AND z = ?15))
             AND NOT EXISTS (SELECT 1 FROM world_blocks WHERE x = ?5 AND z = ?6 AND y BETWEEN 1 AND ?16)
             AND (SELECT COUNT(*) FROM json_each(?9, '$.e') j WHERE EXISTS (
                   SELECT 1 FROM world_blocks b
                   WHERE b.x = json_extract(j.value, '$[0]') AND b.y = json_extract(j.value, '$[1]') AND b.z = json_extract(j.value, '$[2]')
                     AND ((json_extract(j.value, '$[3]') < 0 AND b.type IN (SELECT value FROM json_each(?17))) OR (b.creator_id = ?2 AND b.type IN (SELECT value FROM json_each(?9, '$.s[' || json_extract(j.value, '$[3]') || ']')))))
                 ) = json_array_length(?9, '$.e')`,
          row.id, owner, nowMs, body.species, body.x, body.z, body.requestId, body.expectedRevision, req,
          plaque ? plaque.x + ox : null, plaque ? plaque.y : null, plaque ? plaque.z + oz : null, plaque ? plaque.rot : null,
          support ? support.x + ox : null, support ? support.z + oz : null, TREE_CLEAR_HEIGHT, TERRAIN_IDS, row.home_key,
        ),
        s.prepare("SELECT * FROM world_homes WHERE owner_id = ?1", owner),
      ]);
      const after = results[1]!.results[0] as unknown as HomeRow | undefined;
      if (after?.status === "completed" && after.tree_request_id === body.requestId) return c.json(await stateOf(s, after, owner, nowMs), 201);
      if (after?.status === "completed") throw new ApiError(409, "HOME_COMPLETE", "This home already has its tree");

      // refused: say why (a second read, only on this path)
      if (!after || after.revision !== body.expectedRevision) throw new ApiError(409, "HOME_CHANGED", "The home changed since you looked: check it again", { revision: after?.revision });
      if ((!adminFinish && after.status !== "building") || after.expires_ms === null || after.expires_ms <= nowMs) throw new ApiError(409, "HOME_NOT_ACTIVE", "This home's protection has lapsed");
      const progress = await progressOf(s, after, plan, owner);
      const left = progress.structure.total - progress.structure.done + (progress.land.total - progress.land.done);
      if (left > 0) throw new ApiError(409, "STRUCTURE_INCOMPLETE", "The home is not finished yet", { left });
      if (plaque) {
        const taken = await s.prepare("SELECT type FROM world_blocks WHERE x = ?1 AND y = ?2 AND z = ?3 LIMIT 1", plaque.x + ox, plaque.y, plaque.z + oz).first<Record<string, unknown>>();
        if (taken) throw new ApiError(409, "TREE_BLOCKED", "The name plaque's place is taken: clear it first", { kind: "plaque", type: String(taken.type) });
      }
      const column = await s.prepare("SELECT y, type FROM world_blocks WHERE x = ?1 AND z = ?2 AND y BETWEEN 0 AND ?3 ORDER BY y LIMIT 8", body.x, body.z, TREE_CLEAR_HEIGHT).all<Record<string, unknown>>();
      const ground = column.results.some((r) => n(r.y) === 0 && terrainTypes.has(String(r.type)));
      const above = column.results.find((r) => n(r.y) >= 1);
      if (!ground) throw new ApiError(409, "TREE_BLOCKED", "The tree needs ground", { kind: "ground" });
      if (above) throw new ApiError(409, "TREE_BLOCKED", "Something stands where the tree would grow", { kind: "obstruction", y: n(above.y), type: String(above.type) });
      throw new ApiError(409, "HOME_CHANGED", "The home changed since you looked: check it again", { revision: after.revision });
    }),
  );

  // TG_013 stage 7: the public plaque of a completed home (read-only navigation). A display name appears only where the leaderboard would show
  // it (not hidden); the typing highlights only with the owner's explicit consent and the board's own metrics; no id, e-mail or label ever.
  app.get("/api/v1/world/home/:key/plaque", async (c) => {
    const key = c.req.param("key");
    if (!/^[0-9a-f]{24}$/.test(key)) throw new ApiError(404, "NOT_FOUND", "There is no such home");
    await ipLimit(c);
    const r = await c
      .get("store")
      .prepare(
        `SELECT h.home_key, h.completed_ms, h.min_x, h.min_z, h.max_x, h.max_z, h.tree_species, h.tree_x, h.tree_z, h.tree_chars_hw, h.plaque_style, h.plaque_stats,
           u.name, l.hidden AS board_hidden, l.xp_total, l.speed_wpm, l.speed_acc,
           (SELECT COALESCE(SUM(chars_total), 0) FROM owner_state WHERE owner_id = h.owner_id) AS chars,
           (SELECT COALESCE(SUM(errors_total), 0) FROM owner_state WHERE owner_id = h.owner_id) AS errors,
           h.guests_total, (SELECT COUNT(*) FROM world_home_visits v WHERE v.home_id = h.id AND v.day = ?2) AS guests_today,
           (SELECT COALESCE(SUM(count), 0) FROM world_letter_album a WHERE a.owner_id = h.owner_id)
             + (SELECT COALESCE(SUM(j.value), 0) FROM world_letter_spends p, json_each(p.paid_json) j WHERE p.owner_id = h.owner_id) AS letters
         FROM world_homes h JOIN owners o ON o.id = h.owner_id LEFT JOIN "user" u ON u.id = h.owner_id LEFT JOIN leaderboard l ON l.user_id = h.owner_id
         WHERE h.home_key = ?1 AND h.status = 'completed' AND o.deleting_at IS NULL AND o.merged_into IS NULL`,
        key,
        utcDay(deps.now().getTime()),
      )
      .first<Record<string, unknown>>();
    if (!r) throw new ApiError(404, "NOT_FOUND", "There is no such home");
    const hidden = n(r.board_hidden) === 1;
    const out: WorldHomePlaque = {
      key,
      name: hidden || r.name == null || String(r.name).trim() === "" ? null : String(r.name),
      completedAt: new Date(n(r.completed_ms)).toISOString(),
      style: styleOf(r.plaque_style),
      plot: [n(r.min_x), n(r.min_z), n(r.max_x), n(r.max_z)],
      guests: { today: n(r.guests_today), total: n(r.guests_total) },
      letters: n(r.letters),
    };
    const tree = treeOf(r as unknown as HomeRow);
    if (tree) out.tree = tree;
    if (n(r.plaque_stats) === 1 && r.board_hidden !== null && !hidden) {
      out.stats = { chars: n(r.chars), wpm: r.speed_wpm == null ? null : Math.round(n(r.speed_wpm)), accuracy: n(r.chars) > 0 ? Math.round(((n(r.chars) - n(r.errors)) / n(r.chars)) * 1000) / 10 : null, level: n(r.xp_total) > 0 ? levelFromTotal(n(r.xp_total)).level : null };
    }
    return c.json(out, 200, { "Cache-Control": "no-store" });
  });

  // Guests (migration 0046): a page reports that ITS OWN walker went into a finished home it happened to pass. The visitor is the session owner
  // (an account or a guest who has finished a lesson), never an id from the body; the body's viewer must be an open world page (a heartbeat
  // in the online window), so a visit needs a live page. One counts per visitor, home and UTC day (the primary key); the owner's own home,
  // a blocked or deleting visitor and an unfinished home never count. The answer says only whether it counted.
  app.post("/api/v1/world/home/:key/visit", async (c) => {
    const key = c.req.param("key");
    if (!/^[0-9a-f]{24}$/.test(key)) throw new ApiError(404, "NOT_FOUND", "There is no such home");
    const { viewer } = await h.smallBody(c, WorldPresenceSchema, 256);
    const visitor = await readOwner(c);
    if (!visitor) return c.json({ counted: false } satisfies WorldHomeVisitResult);
    const s = c.get("store");
    const nowMs = deps.now().getTime();
    if (!(await hit(s, LIMITS.worldVisitPerOwner, visitor, nowMs, c.env.BETTER_AUTH_SECRET))) throw h.ruleError("WORLD_RATE_LIMITED");
    const day = utcDay(nowMs);
    const [, saved] = await s.batch([
      // only the last two days are ever needed (today's dedup and count); older rows go a bounded chunk at a time
      s.prepare(
        "DELETE FROM world_home_visits WHERE (home_id, day, visitor) IN (SELECT home_id, day, visitor FROM world_home_visits WHERE day < ?1 LIMIT 200)",
        day - 1,
      ),
      s.prepare(
        `INSERT OR IGNORE INTO world_home_visits(home_id, visitor, day)
         SELECT h.id, ?2, ?3 FROM world_homes h JOIN owners o ON o.id = h.owner_id
         WHERE h.home_key = ?1 AND h.status = 'completed' AND h.owner_id <> ?2 AND o.deleting_at IS NULL AND o.merged_into IS NULL
           AND EXISTS (SELECT 1 FROM world_presence p WHERE p.viewer = ?4 AND p.seen_ms >= ?5)
           AND EXISTS (SELECT 1 FROM owners me WHERE me.id = ?2 AND me.deleting_at IS NULL AND me.merged_into IS NULL)
           AND NOT EXISTS (SELECT 1 FROM world_blocked b WHERE b.owner_id = ?2)`,
        key,
        visitor,
        day,
        viewer,
        nowMs - PRESENCE_ONLINE_MS,
      ),
    ]);
    return c.json({ counted: (saved!.meta.changes ?? 0) > 0 } satisfies WorldHomeVisitResult);
  });

  // TG_013 stage 7: the owner's home settings: consent to show highlights, the plaque ornament and the mailbox finish; a cosmetic must be earned
  app.put("/api/v1/world/home/settings", (c) =>
    h.limited(c, async () => {
      const body = await h.smallBody(c, WorldHomeSettingsSchema, 512);
      const owner = await h.actor(c);
      await h.gate(c);
      const s = c.get("store");
      const [rowRes, progressRes, blockedRes, deletingRes] = await s.batch([
        s.prepare("SELECT * FROM world_homes WHERE owner_id = ?1", owner),
        s.prepare(PROGRESS_SQL, owner),
        s.prepare("SELECT 1 AS b FROM world_blocked WHERE owner_id = ?1", owner),
        s.prepare("SELECT deleting_at FROM owners WHERE id = ?1", owner),
      ]);
      if (deletingRes!.results[0]?.deleting_at) throw new ApiError(409, "ACCOUNT_DELETING", "This account is being deleted");
      if (blockedRes!.results.length) throw h.ruleError("WORLD_BLOCKED");
      const row = (rowRes!.results[0] as HomeRow | undefined) ?? null;
      if (!row || row.status !== "completed") throw new ApiError(409, "HOME_NOT_COMPLETE", "Finish your home first");
      const progress = unlockOf(progressRes!.results);
      if (body.plaqueStyle && !plaqueOptions(progress).find((o) => o.id === body.plaqueStyle)?.earned) throw new ApiError(403, "COSMETIC_LOCKED", "This ornament is not earned yet");
      if (body.mailboxFinish && !mailboxOptions(progress).find((o) => o.id === body.mailboxFinish)?.earned) throw new ApiError(403, "COSMETIC_LOCKED", "This finish is not earned yet");
      await s
        .prepare(
          "UPDATE world_homes SET plaque_stats = COALESCE(?2, plaque_stats), plaque_style = COALESCE(?3, plaque_style), mailbox_finish = COALESCE(?4, mailbox_finish), revision = revision + 1 WHERE owner_id = ?1 AND status = 'completed'",
          owner, body.showStats === undefined ? null : body.showStats ? 1 : 0, body.plaqueStyle ?? null, body.mailboxFinish ?? null,
        )
        .run();
      return c.json(await stateOf(s, await ownRow(s, owner), owner, deps.now().getTime()));
    }),
  );
}
