/**
 * Contracts: plain values the browser uses. They stay out of the modules with schemas: a page that imports one of those carries the whole Zod
 * library (about 25 kB compressed) although only the server validates. scripts/check-dist.mjs fails the build when Zod gets into the page again.
 */
import type { TypingSettings } from "./settings.js";
import type { TypingLanguage } from "./typingProfiles.js";

// ---------- settings ----------

export const DEFAULT_DAILY_GOAL_MINUTES = 15;
/** Goal speed used when no value has been saved. */
export const DEFAULT_GOAL_WPM = 75;
export const MIN_UNLOCK_WPM = 10;
export const MAX_TRAINING_WPM = 150;

/** Illustrative ranges shared by Settings help and the recommendation policy. */
export const TRAINING_SPEED_GUIDE = [
  { label: "starting", speed: [10, 20], unlock: [MIN_UNLOCK_WPM, 23], goal: [20, 35] },
  { label: "learning", speed: [20, 35], unlock: [23, 40], goal: [35, 55] },
  { label: "intermediate", speed: [35, 55], unlock: [40, 63], goal: [55, 80] },
  { label: "experienced", speed: [55, 80], unlock: [63, 92], goal: [80, 110] },
  { label: "advanced", speed: [80, MAX_TRAINING_WPM], unlock: [90, MAX_TRAINING_WPM], goal: [105, MAX_TRAINING_WPM] },
] as const;
export const TRAINING_TARGET_FIELDS = ["typingKeysTargetWpm", "typingKeysGoalWpm", "typingKeysMinAccuracy"] as const;
/** Legacy targets remain the fallback for layouts that have not saved a separate value. */
export function settingsForLayout(settings: TypingSettings, lang: TypingLanguage): TypingSettings {
  return { ...settings, ...settings.trainingTargets?.[lang] };
}

// ---------- Test and Top ----------

/**
 * A test of about 1, 2 or 3 minutes at the person's usual speed: every letter allowed; nothing of it touches the practice progress. A start gives all of its
 * texts, common real words and passages of a book (D236, D245), so that the person switches between them without a request; only one of them is typed.
 */
export const TEST_MINUTES = [1, 2, 3] as const;
/** the Test board (D135) and the personal best (D236): a test counts only at this accuracy or more (percent) */
export const TEST_TOP_MIN_ACCURACY = 85;
/** rows of a board in each of its orders */
export const TOP_ROWS = 100;
/** the Practice board lists people from this many completed lessons (of the layout asked for) */
export const TOP_MIN_LESSONS = 4;
export const TEST_KINDS = ["words", "books"] as const;
/** which tests count: any, small letters alone, or texts with capitals, marks or numbers */
export const TEST_FILTERS = ["all", "plain", "extra"] as const;

// ---------- chat ----------

/** the limits of the one global chat room; the server enforces them, the page only shows them */
export const CHAT_MAX_CHARS = 300;
/** a faster "typing speed" of a message is not believed */
export const CHAT_MAX_WPM = 300;
/** shorter messages have no meaningful speed */
export const CHAT_WPM_MIN_CHARS = 10;

// ---------- accounts ----------

/**
 * The address of an account whose provider gave no verified e-mail: a stand-in under a reserved domain (RFC 2606), so it can never meet a
 * real address (no linking, no e-mail code into it) and is never mailed or shown.
 */
export const NO_EMAIL_DOMAIN = "no-email.invalid";
/** The display name: Unicode letters, digits, spaces and basic punctuation, 2-24 characters after trim and NFC. Not unique. */
export const DISPLAY_NAME_MIN = 2;
export const DISPLAY_NAME_MAX = 24;
const RESERVED_NAMES = new Set(["admin", "administrator", "moderator", "mod", "typeguru", "system", "support", "staff", "root", "owner", "official", "guest", "anonymous", "deleted"]);
/** a letter or digit with the vowel signs and accents written on it (Hindi, Thai, Tamil ...); never a pile of them */
const NAME_CHAR = "[\\p{L}\\p{N}][\\p{Mn}\\p{Mc}]{0,4}";
const NAME_PATTERN = new RegExp(`^${NAME_CHAR}(?:(?:${NAME_CHAR}|[ ._'’-])*(?:${NAME_CHAR}|[.]))?$`, "u");

/** the cleaned name, or the reason it was refused (the same function runs in the browser for the hint and on the server for the truth) */
export function checkDisplayName(raw: string): { ok: true; name: string } | { ok: false; reason: "control" | "length" | "chars" | "reserved"; message: string } {
  // zero-width and other invisible characters (Cf, default ignorable) and control characters are removed from the check by refusing them
  if (/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{DI}]/u.test(raw)) return { ok: false, reason: "control", message: "The name contains invisible or control characters." };
  const name = raw.normalize("NFC").trim().replace(/ {2,}/g, " ");
  const length = [...name].length;
  if (length < DISPLAY_NAME_MIN || length > DISPLAY_NAME_MAX) return { ok: false, reason: "length", message: `The name must be ${DISPLAY_NAME_MIN} to ${DISPLAY_NAME_MAX} characters.` };
  if (!NAME_PATTERN.test(name)) return { ok: false, reason: "chars", message: "Use letters, digits, spaces and . _ ' - only." };
  if (RESERVED_NAMES.has(name.normalize("NFKD").toLowerCase().replace(/[\p{M} ._'’-]/gu, ""))) return { ok: false, reason: "reserved", message: "This name is reserved." };
  return { ok: true, name };
}

// ---------- TypeWorld ----------

/** the changes a closing page still had to send, in their order: the server applies them one by one, each as its own route would */
export const WORLD_LEAVE_MAX = 40;
export const WORLD_PERF_ROUTES = ["state", "chunks", "changes", "tiles", "tile", "build", "destroy", "undo", "block"] as const;
export const WORLD_LESSON_FIREWORK_COOLDOWN_MS = 15_000;
/**
 * 2026-12-07: the cacheable way to read the map. A tile is TILE_CHUNKS × TILE_CHUNKS chunks; its key changes with every change inside it,
 * so a tile answer under its key never changes and is cached by the browser and the edge (typeworld-performance-plan.md, Phase 2).
 */
export const WORLD_TILE_CHUNKS = 4;
