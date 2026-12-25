import type { Context } from "hono";
import { WORLD } from "@typeguru/core";
import type { ZodType } from "zod";
import { isAdmin } from "../admin.js";
import { ApiError } from "../errors.js";
import { hit, type Limit } from "../limits.js";
import { accountOf } from "../owner.js";
import type { AppEnv } from "../types.js";
import { ruleError } from "./worldRules.js";

/** What the routes of TypeWorld share before their own work: the body, the limit per network, the keys of the grid, the administrator. */

const MAX_BODY_BYTES = 2048;

export async function smallBody<T>(c: Context<AppEnv>, schema: ZodType<T>, max = MAX_BODY_BYTES): Promise<T> {
  if (Number(c.req.header("Content-Length") ?? 0) > max) throw new ApiError(413, "PAYLOAD_TOO_LARGE", "The request is too large");
  const text = await c.req.text();
  if (text.length > max) throw new ApiError(413, "PAYLOAD_TOO_LARGE", "The request is too large");
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new ApiError(400, "VALIDATION_ERROR", "The request body is not valid JSON");
  }
  const r = schema.safeParse(json);
  if (!r.success) throw new ApiError(400, "VALIDATION_ERROR", "Request body is invalid");
  return r.data;
}

/** a public read limited per network: refused when the address of the request has used up `limit` */
export async function ipLimit(c: Context<AppEnv>, limit: Limit): Promise<void> {
  const ip = c.req.header("CF-Connecting-IP");
  if (ip && !(await hit(c.get("store"), limit, ip, c.get("deps").now().getTime(), c.env.BETTER_AUTH_SECRET))) throw ruleError("WORLD_RATE_LIMITED");
}

/** "x:z" of a grid (chunks, tiles) whose cells lie at most `limit` from the centre */
export function gridKey(key: string, limit: number, what: "chunk" | "tile"): readonly [number, number] {
  const m = /^(-?\d{1,6}):(-?\d{1,6})$/.exec(key);
  const x = Number(m?.[1]);
  const z = Number(m?.[2]);
  if (!m || Math.abs(x) > limit || Math.abs(z) > limit) throw new ApiError(400, "VALIDATION_ERROR", `A ${what} key is invalid`);
  return [x, z] as const;
}

/** chunks one request may ask for */
const CHUNKS_PER_REQUEST = 64;
/** the `keys` of a request for chunks, as written: from 1 to CHUNKS_PER_REQUEST */
export function askedChunks(c: Context<AppEnv>): string[] {
  const raw = (c.req.query("keys") ?? "").split(",").filter(Boolean);
  if (raw.length === 0 || raw.length > CHUNKS_PER_REQUEST) throw new ApiError(400, "VALIDATION_ERROR", "Ask for 1 to 64 chunks");
  return raw;
}
/** the asked chunks, each once */
export function chunkKeys(raw: string[]): Array<readonly [number, number]> {
  const limit = Math.ceil(WORLD.maxXZ / WORLD.chunk) + 1;
  return [...new Set(raw)].map((k) => gridKey(k, limit, "chunk"));
}

/** D151: the account of an administrator; everybody else gets the unknown-route answer */
export async function administrator(c: Context<AppEnv>): Promise<string> {
  const account = await accountOf(c);
  if (!account || !(await isAdmin(c.get("store"), account.id))) throw new ApiError(404, "NOT_FOUND", "Unknown API route");
  return account.id;
}
