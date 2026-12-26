/** Contracts: TypeWorld (D126). */
import { z } from "zod";
import type { TypingLanguage } from "./typingProfiles.js";

const Coord = z.number().int().min(-100_000).max(100_000);
const Level = z.number().int().min(0).max(63); // blocks above 25 (D129) are refused by the rules but older ones can still be destroyed
/** a random id the page makes per click; a retry sends the same one */
const RequestId = z.string().regex(/^[A-Za-z0-9_-]{8,64}$/);

export const WorldBuildRequestSchema = z.object({ requestId: RequestId, x: Coord, y: Level, z: Coord, type: z.string().regex(/^[a-z0-9_]{1,40}$/), rot: z.number().int().min(0).max(3), price: z.number().int().min(1).max(1_000_000), admin: z.boolean().optional() }).strict();
export type WorldBuildRequest = z.infer<typeof WorldBuildRequestSchema>;
export const WorldDestroyRequestSchema = z.object({ requestId: RequestId, blockId: z.number().int().min(-Number.MAX_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER), x: Coord, y: Level, z: Coord, price: z.number().int().min(1).max(1_000_000), admin: z.boolean().optional() }).strict();
export type WorldDestroyRequest = z.infer<typeof WorldDestroyRequestSchema>;
/** TG_013 stage 4: a home recipe as the page sends it (the Worker validates it against the family and material rules and rebuilds the plan itself) */
export const HomeRecipeSchema = z
  .object({
    v: z.number().int().min(1).max(100),
    family: z.enum(["cottage", "modern", "nordic", "townhouse", "mediterranean", "japanese", "castle", "beach"]),
    w: z.number().int().min(1).max(30),
    d: z.number().int().min(1).max(30),
    floors: z.number().int().min(1).max(10),
    roofKind: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
    porch: z.boolean(),
    wing: z.boolean(),
    chimney: z.boolean(),
    entry: z.union([z.literal(0), z.literal(1), z.literal(2)]),
    spacing: z.union([z.literal(2), z.literal(3)]),
    rot: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
    wall: z.string().regex(/^[a-z0-9_]{1,40}$/),
    trim: z.string().regex(/^[a-z0-9_]{1,40}$/),
    roof: z.string().regex(/^[a-z0-9_]{1,40}$/),
    window: z.string().regex(/^[a-z0-9_]{1,40}$/),
    door: z.string().regex(/^[a-z0-9_]{1,40}$/),
    chim: z.string().regex(/^[a-z0-9_]{1,40}$/),
    floor: z.string().regex(/^[a-z0-9_]{1,40}$/).optional(),
  })
  .strict();
export type HomeRecipeDto = z.infer<typeof HomeRecipeSchema>;
/** chooses a design and a place (x, z: the world cell of the plan's own corner); protection starts with the first paid build in its footprint, not here */
export const WorldHomeCancelSchema = z.object({ key: z.string().regex(/^[a-f0-9]{24}$/) }).strict();
export const WorldHomeStartSchema = z.object({ requestId: RequestId, recipe: HomeRecipeSchema, x: Coord, z: Coord }).strict();
export type WorldHomeStart = z.infer<typeof WorldHomeStartSchema>;
/** TG_013 stage 6: plant the personal tree (completes the home); the cell is a world cell inside the yard, the revision the one the client saw */
export const WorldHomePlantSchema = z
  .object({ requestId: RequestId, expectedKey: z.string().regex(/^[a-f0-9]{24}$/).optional(), species: z.enum(["oak", "cherry", "maple", "pine"]), x: Coord, z: Coord, expectedRevision: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER) })
  .strict();
export type WorldHomePlant = z.infer<typeof WorldHomePlantSchema>;
/** TG_013 stage 7: the owner's home settings (each field optional, at least one); cosmetics are validated against the owner's progress */
export const WorldHomeSettingsSchema = z
  .object({
    showStats: z.boolean().optional(),
    plaqueStyle: z.enum(["starter", "keyboard", "speed", "accuracy"]).optional(),
    mailboxFinish: z.enum(["plain", "bronze", "silver", "gold", "crystal"]).optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, "Nothing to change");
export type WorldHomeSettings = z.infer<typeof WorldHomeSettingsSchema>;
export interface WorldHomeCosmeticOption {
  id: string;
  earned: boolean;
  have: number;
  need: number;
}
/** the owner's saved choices and what each cosmetic asks for */
export interface WorldHomeOwnSettings {
  showStats: boolean;
  plaqueStyle: "starter" | "keyboard" | "speed" | "accuracy";
  mailboxFinish: "plain" | "bronze" | "silver" | "gold" | "crystal";
  plaqueOptions: WorldHomeCosmeticOption[];
  mailboxOptions: WorldHomeCosmeticOption[];
}
/** a home's public plaque: a display name only when the leaderboard would show it, never an id or e-mail; highlights only with the owner's consent */
export interface WorldHomePlaque {
  key: string;
  /** null = anonymous or unavailable: the page shows a generic plaque */
  name: string | null;
  completedAt: string;
  style: "starter" | "keyboard" | "speed" | "accuracy";
  plot: [number, number, number, number];
  tree?: WorldHomeTree;
  stats?: { chars: number; wpm: number | null; accuracy: number | null; level: number | null };
  /** walkers of open pages who knocked and went in: distinct visitors today (UTC) and all visits so far (one per visitor and day) */
  guests: { today: number; total: number };
  /** TG_014: letters the owner has picked up so far (those in the album plus those spent on rare pieces) */
  letters: number;
}
/** TG_014: the caller's letter album. A guest or an account without a finished home has an empty album and no letters around */
export interface WorldLetters {
  home: "none" | "building" | "completed";
  /** every typing language: its lifetime practised characters (pages open at the most practised one) and the picked-up count per letter */
  pages: Array<{ lang: TypingLanguage; practised: number; letters: Record<string, number> }>;
  total: number;
  /** the caller's own letters lying around their home: [id, language, letter] */
  waiting: Array<[number, TypingLanguage, string]>;
}
/** TG_014: a letter picked up (or null when it is gone: already picked up or expired) and the album total */
export interface WorldLetterCollect {
  picked: { lang: TypingLanguage; letter: string; count: number } | null;
  total: number;
}
/** the answer to a page's report that its own walker went into a home: whether it counted (false: already today, own home, or not allowed) */
export interface WorldHomeVisitResult {
  counted: boolean;
}
/** TG_013 stage 11: the typing tower: its fixed footprint (null = not shown) and the site-wide practice figures (UTC day), both public */
/** TG_013 stage 8: "While you were away": surviving hand builds of other people since a revision, as at most five stops */
export interface WorldRecap {
  revision: number;
  stops: Array<{ x: number; z: number; box: [number, number, number, number]; land: number; builds: number; home: boolean; cells: Array<[number, number, number]> }>;
  /** the read was cut short at the newest builds (a long absence) */
  sampled: boolean;
}
export interface WorldTower {
  site: { x0: number; z0: number; x1: number; z1: number } | null;
  summary: { day: string; charsToday: number; charsTotal: number; lessonsToday: number; asOf: string } | null;
}
/** a planted tree as everybody sees it: species, cell and growth stage 0..4, nothing about its owner */
export interface WorldHomeTree {
  species: "oak" | "cherry" | "maple" | "pine";
  x: number;
  z: number;
  stage: 0 | 1 | 2 | 3 | 4;
}
/** the caller's own home: state, plot and progress derived by the server from the blocks that stand */
export interface WorldHomeState {
  status: "none" | "pending" | "building" | "completed";
  /** the choice or the protection has lapsed (the row stays; a new start may resume the same place after a recheck) */
  expired: boolean;
  key?: string;
  recipe?: HomeRecipeDto;
  /** the protected rectangle [x0, z0, x1, z1] and the footprint inside it */
  plot?: [number, number, number, number];
  core?: [number, number, number, number];
  expiresAt?: string | null;
  revision?: number;
  /** columns of land and blocks of the structure that stand, of what the design needs (only the owner's own blocks count) */
  progress?: { land: { done: number; total: number }; structure: { done: number; total: number } };
  /** the planted tree (a completed home has exactly one) */
  tree?: WorldHomeTree;
  /** the name plaque's cell and turn (a completed home) */
  plaque?: { x: number; y: number; z: number; rot: number } | null;
  /** a completed home: the saved choices and what each cosmetic asks for */
  settings?: WorldHomeOwnSettings;
}
/** a plot as everybody sees it: a key and a rectangle, nothing about its owner */
export interface WorldHomePlot {
  hideOutline?: true;
  key: string;
  plot: [number, number, number, number];
  status: "building" | "completed";
  tree?: WorldHomeTree;
  plaque?: { x: number; y: number; z: number; rot: number; style: "starter" | "keyboard" | "speed" | "accuracy" };
  /** TG_013 stage 9, only for a finished home whose owner is visible: open pages of the owner (people at home) */
  residents?: number;
  /** seconds since the owner's last finished lesson, only when it was within 15 minutes (warm windows, chimney smoke, plaque glow) */
  practisedAgo?: number;
  /** TG_013 stage 10: the finish of the home's mailboxes, when the owner chose an earned one */
  mailbox?: "bronze" | "silver" | "gold" | "crystal";
  /** TG_014, only for a finished home whose owner is visible: letters lying around it as [id, language, letter] (never who practised) */
  letters?: Array<[number, TypingLanguage, string]>;
}
export interface WorldHomePlots {
  plots: WorldHomePlot[];
}
/** takes back one's own build of the last seconds (D127), refunded; actionId is the build's revision (= its block id) */
export const WorldUndoRequestSchema = z.object({ requestId: RequestId, actionId: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER) }).strict();
export type WorldUndoRequest = z.infer<typeof WorldUndoRequestSchema>;
/** the changes a closing page still had to send, in their order: the server applies them one by one, each as its own route would */
export const WORLD_LEAVE_MAX = 40;
export const WorldChangeRequestSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("build"), body: WorldBuildRequestSchema }).strict(),
  z.object({ kind: z.literal("destroy"), body: WorldDestroyRequestSchema }).strict(),
  z.object({ kind: z.literal("undo"), body: WorldUndoRequestSchema }).strict(),
  // a build whose answer the page has not seen is named by its request
  z.object({ kind: z.literal("undo-of"), body: z.object({ requestId: RequestId, build: RequestId }).strict() }).strict(),
]);
export type WorldChangeRequest = z.infer<typeof WorldChangeRequestSchema>;
export const WorldLeaveRequestSchema = z.object({ changes: z.array(WorldChangeRequestSchema).min(1).max(WORLD_LEAVE_MAX) }).strict();
export type WorldLeaveRequest = z.infer<typeof WorldLeaveRequestSchema>;
/** D151: an administrator stops (or lets again) an account's edits of the world */
/**
 * D196: the text of a name board. `text` is what the board says (null: nobody has written on it), `author` the writer's public display name
 * (null when there is no text or the account has none), `mine` whether the session's account wrote it, `canWrite` whether the session may
 * write (or change) it now, `canErase` whether it may erase it (its author, or an administrator).
 */
export interface WorldSign {
  id: number;
  text: string | null;
  author: string | null;
  mine: boolean;
  canWrite: boolean;
  canErase: boolean;
  /** D261: the board of a finished wonder: its official name, by nobody in particular */
  shared?: true;
  /** why the session cannot write: a guest, an unconfirmed address, stopped by an administrator, or somebody else wrote it */
  reason?: "SIGN_IN_REQUIRED" | "EMAIL_NOT_VERIFIED" | "WORLD_BLOCKED" | "SIGN_TAKEN";
}
/** D196: the texts of the boards in view, for drawing: [block id, text] for the boards that have one */
export interface WorldSignTexts {
  signs: Array<[number, string]>;
}
/** D196: write (or change) a board's text; an empty text erases it */
export const WorldSignRequestSchema = z.object({ id: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER), text: z.string().max(200) }).strict();
export type WorldSignRequest = z.infer<typeof WorldSignRequestSchema>;
export const WorldBanRequestSchema = z.object({ userId: z.string().min(1).max(64), banned: z.boolean() }).strict();
export type WorldBanRequest = z.infer<typeof WorldBanRequestSchema>;
/** D151: an account as an administrator sees it in the ban window */
export interface WorldAdminUser {
  id: string;
  name: string;
  /** blocks built (0 when the account never built) */
  built: number;
  banned: boolean;
  /** banned since (ISO), when banned */
  since?: string;
  /** a guest (named "Guest-" and the first ten characters of its public seed) rather than an account */
  guest?: boolean;
  /** D226: authors put their buildings back after this person: it may not remove other people's blocks until an administrator allows it */
  paused?: boolean;
  /** an administrator: cannot be banned, nor have all blocks deleted */
  admin?: boolean;
}
/** D226: somebody who removed other people's blocks near a place, as an administrator sees it (id null: the account is deleted) */
export interface WorldAdminRemover {
  id: string | null;
  name: string;
  built: number;
  banned: boolean;
  paused: boolean;
  /** an administrator: cannot be banned */
  admin?: boolean;
  /** blocks of others removed near the place, and how many of them are still missing */
  removed: number;
  holes: number;
  first: string;
  last: string;
}
/** what one person removed of others' blocks is put back: everywhere, or near `at` ([x, z]); `before`: where the last step ended */
export const WorldPlaceRestoreRequestSchema = z
  .object({
    userId: z.string().min(1).max(64).nullable(),
    at: z.tuple([z.number().int().min(-1_000_000).max(1_000_000), z.number().int().min(-1_000_000).max(1_000_000)]).optional(),
    before: z.number().int().positive().optional(),
  })
  .strict();
export type WorldPlaceRestoreRequest = z.infer<typeof WorldPlaceRestoreRequestSchema>;
export const WorldLostRestoreRequestSchema = z.object({ before: z.number().int().positive().optional() }).strict();
export const WorldAllowRequestSchema = z.object({ userId: z.string().min(1).max(64) }).strict();
/** `left`: blocks of this step that cannot stand now (the cell is taken, nothing holds them); `next`: there may be more, ask again with it */
export interface WorldRestoreResult {
  restored: number;
  left: number;
  next?: number;
}
/** D226: blocks of the signed-in person that others removed in the last 30 days and nothing replaced (at most 100 counted); the newest one's place */
export interface WorldLost {
  count: number;
  last?: number;
  x?: number;
  z?: number;
}
/** D209: an administrator removes every block a person (an account or a guest) placed, only on an explicit confirmation */
export const WorldClearBlocksRequestSchema = z.object({ userId: z.string().min(1).max(64), count: z.boolean().optional(), after: z.object({ y: z.number().int(), id: z.number().int() }).strict().optional() }).strict();
export type WorldClearBlocksRequest = z.infer<typeof WorldClearBlocksRequestSchema>;
/** `blocks`: what the person still has standing; `removed` and `kept` of this step (kept: something of others rests on it) */
export interface WorldClearBlocksResult {
  blocks: number;
  removed: number;
  kept: number;
  /** where the next step goes on (the blocks are taken from the highest down); null: the last step */
  next: { y: number; id: number } | null;
}

/** D210: a community build everybody sees as a shared idea (a blueprint at a fixed place, built by anybody, exact blocks only) */
export interface CommunityIdeaState {
  id: string;
  /** the centre column of the blueprint */
  x: number;
  z: number;
  total: number;
  /** blocks of the blueprint standing now, counted by the server from the world */
  placed: number;
  /** this person declined it: no ghosts and no hint, but the Ideas window still offers it back */
  optedOut: boolean;
}
export const CommunityOptOutRequestSchema = z.object({ id: z.string().regex(/^[a-z0-9_-]{1,40}$/) }).strict();
export type CommunityOptOutRequest = z.infer<typeof CommunityOptOutRequestSchema>;

/**
 * D157: a lag report, sent only when a person presses "Lag report" in TypeWorld. Numbers the browser measured, plus the graphics card
 * name and the browser's user agent (printable ASCII, cut short); nothing typed by the person. Times are milliseconds.
 */
const PerfMs = z.number().finite().min(0).max(600_000);
const PerfCount = z.number().int().min(0).max(1_000_000_000);
const PerfText = (max: number) => z.string().max(max).regex(/^[\x20-\x7e]*$/);
export const WORLD_PERF_ROUTES = ["state", "chunks", "changes", "tiles", "tile", "build", "destroy", "undo", "block"] as const;
export const WorldPerfRequestSchema = z
  .object({ route: z.enum(WORLD_PERF_ROUTES), ms: PerfMs, app: PerfMs.optional(), db: PerfMs.optional(), cached: z.boolean(), ago: PerfMs })
  .strict();
export type WorldPerfRequest = z.infer<typeof WorldPerfRequestSchema>;
/** the heartbeat of an open world page: a random id made by the page, counted while fresh */
export const WorldPresenceSchema = z.object({ viewer: z.string().regex(/^[0-9a-f]{16,32}$/) }).strict();
export type WorldPresence = z.infer<typeof WorldPresenceSchema>;

export const WORLD_LESSON_FIREWORKS = ["small", "medium", "colorful"] as const;
export const WORLD_LESSON_FIREWORK_COOLDOWN_MS = 15_000;
export type WorldLessonFirework = (typeof WORLD_LESSON_FIREWORKS)[number];
export interface WorldLessonFireworkEvent {
  kind: WorldLessonFirework;
  at: number;
  x: number;
  y: number;
  z: number;
}

export const WorldBuildCelebrationSchema = z.object({
  actionId: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  x: Coord,
  y: Level,
  z: Coord,
}).strict();
export type WorldBuildCelebrationInput = z.infer<typeof WorldBuildCelebrationSchema>;
export interface WorldBuildCelebration {
  id: string;
  x: number;
  y: number;
  z: number;
}

export const WorldPerfReportSchema = z
  .object({
    v: z.literal(1),
    /** seconds the world page has been open */
    seconds: PerfCount,
    /** gaps between frames while the view moved (the last few hundred): median, 90th percentile, worst; and how many */
    frameP50: PerfMs,
    frameP90: PerfMs,
    frameMax: PerfMs,
    movingFrames: PerfCount,
    /** the browser's own time to issue one frame (median, 90th percentile) */
    renderP50: PerfMs,
    renderP90: PerfMs,
    /** map rebuilds after new blocks: how many, the last and the worst */
    rebuilds: PerfCount,
    rebuildLast: PerfMs,
    rebuildMax: PerfMs,
    /** times the page lowered the resolution or switched to the simple look because it was slow */
    slowSteps: PerfCount,
    drawCalls: PerfCount,
    triangles: PerfCount,
    meshes: PerfCount,
    blocks: PerfCount,
    drawn: PerfCount,
    quality: z.enum(["beautiful", "simple"]),
    shadows: z.boolean(),
    pixelRatio: z.number().finite().min(0).max(16),
    devicePixelRatio: z.number().finite().min(0).max(16),
    width: PerfCount,
    height: PerfCount,
    gpu: PerfText(160),
    software: z.boolean(),
    cores: PerfCount.optional(),
    memoryGb: z.number().finite().min(0).max(4096).optional(),
    netType: PerfText(16).optional(),
    netRtt: PerfMs.optional(),
    chunks: PerfCount,
    chunkRequests: PerfCount,
    /** the latest world requests (newest last) */
    requests: z.array(WorldPerfRequestSchema).max(24),
    ua: PerfText(240),
  })
  .strict();
export type WorldPerfReport = z.infer<typeof WorldPerfReportSchema>;
/** D157: a stored lag report as an administrator sees it */
export interface WorldPerfReportRow {
  id: string;
  at: string;
  /** account name, or "" for a guest or a visitor without a cookie */
  name: string;
  kind: "user" | "guest" | "none";
  country: string | null;
  colo: string | null;
  report: WorldPerfReport | null;
}

/** a block as the page draws it: [id, x, y, z, type, rot] */
export type WorldBlockTuple = [number, number, number, number, string, number];
/** one change after a revision: [revision (= action id), kind, x, y, z, type, rot, block id] (a build's block id is its revision) */
export type WorldChangeTuple = [number, "build" | "destroy", number, number, number, string, number, number];

export interface WorldWallet {
  balance: number;
  earned: number;
  buildSpent: number;
  destroySpent: number;
  built: number;
  destroyed: number;
}
export interface WorldFigures {
  land: number;
  blocks: number;
  typed: number;
  builders: number;
  builtTotal: number;
  destroyedTotal: number;
}
export type WorldMode = "open" | "no_destroy" | "read_only";
export interface WorldState {
  revision: number;
  figures: WorldFigures;
  wallet: WorldWallet;
  /** Opaque account key for the one-time album hint, present before any saved typing or world edits. */
  albumHintKey?: string;
  /** a signed-in account (guests see the world and earn points; building needs an account) */
  signedIn: boolean;
  /** the account may edit now (signed in, not blocked, world not read-only) */
  canEdit: boolean;
  /** D151: an administrator stopped this account's edits; it still sees the world */
  blocked: boolean;
  /** D151: an administrator (user_roles 'admin'): may build and remove without points, anywhere */
  admin: boolean;
  /** D167: the most Key Builder letters open in any layout and the completed practice lessons: which special pieces are open */
  progress: {
    letters: number;
    lessons: number;
    /** D172: the achievements' measures (best speed, accuracy and run of one practice lesson, practice characters, a whole alphabet = 1) */
    bestWpm?: number;
    bestAccuracy?: number;
    bestStreak?: number;
    chars?: number;
    alphabet?: number;
  };
  /** D151, with ?coast=1 for an account: the cell of its newest standing block, where the first view opens */
  home?: [number, number];
  mode: WorldMode;
  catalogVersion: string;
  foreignDestroyLimit: number;
  /** D226: the same for blocks that are part of somebody's building (counted apart) */
  solidDestroyLimit: number;
  /** with ?coast=1: chunks that have land, as [cx, cz, land] (capped) */
  landChunks?: Array<[number, number, number]>;
}
export interface WorldChunk {
  cx: number;
  cz: number;
  /** the world revision this snapshot is complete up to */
  revision: number;
  /** the chunk's block types (a palette) */
  types: string[];
  /** 5 numbers per block, by id: id step, x and z inside the chunk, y, palette index × 4 + turn (see packChunk in core) */
  data: number[];
}
export interface WorldChunks {
  revision: number;
  chunks: WorldChunk[];
  /** D151: ids of the blocks in these chunks that the signed-in person built (for the prices that depend on it) */
  mine?: number[];
}
/**
 * 2026-12-07: the cacheable way to read the map. A tile is TILE_CHUNKS × TILE_CHUNKS chunks; its key changes with every change inside it,
 * so a tile answer under its key never changes and is cached by the browser and the edge (typeworld-performance-plan.md, Phase 2).
 */
export const WORLD_TILE_CHUNKS = 4;
export interface WorldTileIndex {
  /** the world revision the keys were read at */
  revision: number;
  /** the asked tiles that hold anything, as [tx, tz, key]; a tile not listed is empty sea up to `revision` */
  tiles: Array<[number, number, string]>;
  /** the signed-in person's own blocks in the asked tiles (for the prices that depend on it) */
  mine?: number[];
}
export interface WorldTile {
  tx: number;
  tz: number;
  key: string;
  /** the world revision when this answer was made (every chunk is complete up to it) */
  revision: number;
  /** all chunks of the tile, empty ones included */
  chunks: WorldChunk[];
}
export interface WorldChanges {
  revision: number;
  changes: WorldChangeTuple[];
  /** more changes than one answer carries: reload the chunks in view */
  more: boolean;
  figures: WorldFigures;
  wallet: WorldWallet;
  /**
   * builds by other people in `changes`, for a short highlight with their name: [revision, display name] (null for an administrator's
   * build). Left out when there are none; the caller's own and the community build's blocks are never in it.
   */
  who?: Array<[number, string | null]>;
}
/**
 * The newest block a person placed that still stands among others placed by people (`GET /world/last-build`): where the page's "Last build"
 * button goes. null: there is none yet.
 */
export type WorldLastBuild = { x: number; z: number } | null;

/** who put a block there and when (shown when pointing at it; the display name is public like the leaderboard's) */
export interface WorldBlockInfo {
  id: number;
  type: string;
  createdAt: string;
  /** null: a block of the starting island, a guest without a Top-board name, or its author deleted the account */
  creatorName: string | null;
  /** built by a guest (no account): creatorName is then its Top-board guest name, when it has one */
  guest?: boolean;
  island: boolean;
  /** D151: built by an administrator in admin mode: shown as "admin", without the account's name */
  admin?: boolean;
  /** the signed-in person built it: removing it costs half its price (D140) */
  mine: boolean;
  /** D226: its author left it, so anybody may finish the building: the plain price to remove a block or to add one on top */
  open?: boolean;
  /** D168: a block of a shared monument, paid by a lesson (by its author's, or by a guest's when there is no name) */
  community?: boolean;
}
/** D168: the shared monument being built now, or null (the campaign is over or has not started) */
/** columns as runs along x: [z, x0, x1], inclusive */
export type ColumnRuns = Array<[number, number, number]>;
/** the buildings everybody shares and what the page needs for the one rule about them (core sharedBuildings.ts, D237) */
export interface CommunityLand {
  /** the outline drawn in the world: the wonders, the buildings kept by hand, the waiting community buildings */
  runs: ColumnRuns;
  /** the wonders and the buildings kept by hand; `done`: the island is open, only the walls and the row round them stay closed */
  wonders: Array<{ id: string; done: boolean; island: ColumnRuns; walls: ColumnRuns; ring: ColumnRuns }>;
  /** the community buildings: their parts are in core, by id */
  ideas: Array<{ id: string; x: number; z: number; status: "waiting" | "active" | "done" }>;
}

export interface CommunityStatus {
  active: {
    slug: string;
    /** its place in the campaign (1-based) and how many monuments the campaign has */
    ord: number;
    count: number;
    placed: number;
    total: number;
    /** the blocks this person's lessons placed in it */
    mine: number;
    /** 0: the next block is paid for and waits for the server's run (once a minute) */
    charsToNext: number;
    /** the characters one block costs now */
    price: number;
    /** this person's characters not turned into blocks yet: the remainder and the lessons that wait for the server's run */
    paid: number;
    /**
     * the blocks that are placed next (type and the colour of its name), in their order (a few, for the blocks a lesson may pay for); a forecast: somebody
     * else's characters may pay for them first. Empty when none is left
     */
    next: Array<{ type: string; color: string }>;
    /** the points of a person who has built nothing by hand yet; null for nobody, and for somebody who knows the way already */
    unspent: number | null;
    /** the cell at the middle of its zone, where "Look" opens the world for someone with no block in it yet */
    centre: [number, number];
    /** the bounds of its zone, inclusive: the building machines work there only (absent from an older server) */
    zone?: { x0: number; z0: number; x1: number; z1: number };
    /** the newest block placed with this person's characters [x, y, z], or null */
    last: [number, number, number] | null;
  } | null;
}
export interface WorldActionResult {
  /** the stored outcome of an earlier identical request */
  replayed: boolean;
  change: WorldChangeTuple;
  wallet: WorldWallet;
  figures: WorldFigures;
}
