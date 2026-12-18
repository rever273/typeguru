import { isDevEnv, type Env } from "./env.js";
import { hmacHex } from "./guest.js";

/** a per-isolate random key for development and tests that run without a secret (never used in production) */
let devKey: string | null = null;

/**
 * The public avatar seed of an account (TG_006, D73): an HMAC of the user id under the server secret, 24 hex characters. It is what the Top
 * boards show instead of any id, so it neither reveals the id nor can be computed from it without the secret. Without a secret only development
 * and test get a seed; production gets null (no row is ever written under a guessable seed).
 */
export async function publicSeed(env: Pick<Env, "BETTER_AUTH_SECRET" | "APP_ENV"> | undefined, userId: string): Promise<string | null> {
  let key = env?.BETTER_AUTH_SECRET;
  if (!key) {
    if (!env || !isDevEnv(env as Env)) return null;
    devKey ??= Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => b.toString(16).padStart(2, "0")).join("");
    key = devKey;
  }
  return (await hmacHex(key, `top-seed|${userId}`)).slice(0, 24);
}

/** the name a guest goes by on the Top boards and in the world: its random public seed ("g" + hex), shortened */
export const guestDisplayName = (seed: string): string => `Guest-${seed.slice(1, 11).toUpperCase()}`;
