import type { Env } from "./env.js";
import { isDevEnv } from "./env.js";

/**
 * Verifies a Cloudflare Turnstile token on the server (the widget alone proves nothing). Fails closed: without a secret the check passes
 * only in development. Tests use Cloudflare's official test secrets through an injected fetch; no real call is made in automated tests.
 */
export async function verifyTurnstile(env: Env, fetchFn: typeof fetch, token: string | undefined, ip: string | null): Promise<boolean> {
  if (!env.TURNSTILE_SECRET_KEY) return isDevEnv(env);
  if (!token || token.length > 2048) return false;
  const form = new URLSearchParams({ secret: env.TURNSTILE_SECRET_KEY, response: token });
  if (ip) form.set("remoteip", ip);
  try {
    const res = await fetchFn("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: form });
    const json = (await res.json()) as { success?: boolean };
    return json.success === true;
  } catch {
    return false;
  }
}
