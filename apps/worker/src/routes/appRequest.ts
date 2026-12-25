import type { Context } from "hono";
import type { TypingLanguage } from "@typeguru/contracts";
import { isValidTimeZone, LessonRuleError } from "@typeguru/core";
import type { ZodType } from "zod";
import { ApiError } from "../errors.js";
import type { AppEnv } from "../types.js";

/** What the routes check in a request before their own work: the body, the time zone, the rules of a lesson, the layout. */

/** the largest request body the API reads */
const MAX_BODY_BYTES = 64 * 1024;

export async function bodyOf<T>(c: Context<AppEnv>, schema: ZodType<T>, optional = false): Promise<T> {
  // a declared size is refused before anything is read; the check after reading covers chunked bodies
  if (Number(c.req.header("Content-Length") ?? 0) > MAX_BODY_BYTES) throw new ApiError(413, "PAYLOAD_TOO_LARGE", "The request is too large");
  const text = await c.req.text();
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) throw new ApiError(413, "PAYLOAD_TOO_LARGE", "The request is too large");
  let json: unknown = {};
  if (text.trim() !== "" || !optional) {
    try {
      json = JSON.parse(text);
    } catch {
      throw new ApiError(400, "VALIDATION_ERROR", "The request body is not valid JSON");
    }
  }
  const r = schema.safeParse(json);
  if (!r.success) throw new ApiError(400, "VALIDATION_ERROR", "Request body is invalid", r.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })));
  return r.data;
}

export function zone(name: string | undefined): string {
  const tz = name ?? "UTC";
  if (!isValidTimeZone(tz)) throw new ApiError(422, "TIMEZONE_INVALID", `Unknown time zone ${tz}`);
  return tz;
}

/** the refusals of core's lesson rules as answers of the API */
export function rules<T>(fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    if (e instanceof LessonRuleError) throw new ApiError(400, e.code, e.message);
    throw e;
  }
}

/** a layout the operator switched off (DISABLED_TYPING_LAYOUTS) starts neither a lesson nor a test */
export function checkLayoutOn(c: Context<AppEnv>, lang: TypingLanguage): void {
  if (c.env.DISABLED_TYPING_LAYOUTS?.split(",").map((id) => id.trim()).includes(lang)) {
    throw new ApiError(503, "SERVICE_UNAVAILABLE", "This typing layout is temporarily unavailable");
  }
}
