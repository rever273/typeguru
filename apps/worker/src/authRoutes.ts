import type { Context, Hono } from "hono";
import { NO_EMAIL_DOMAIN, type AuthConfig } from "@typeguru/contracts";
import { configuredProviders, mailFailed } from "./auth.js";
import { ApiError } from "./errors.js";
import { guestCookieExpired, guestOfMergeCookie, guestOwner, mergeCookieExpired, mergeCookieSet } from "./guest.js";
import { chatRevoke } from "./chatRoutes.js";
import { accountOf } from "./owner.js";
import { hit, LIMITS, type Limit } from "./limits.js";
import { advanceMerges, beginMerge, defaultMerge } from "./merge.js";
import { saveCountryStatement } from "./store.js";
import { deliverAfter, eventsOn, signedInStatements } from "./events.js";
import { countryOf } from "./topRoutes.js";
import { verifyTurnstile } from "./turnstile.js";
import { takePicture } from "./oauthPictures.js";
import { publicSeed } from "./seed.js";
import type { AppEnv, Deps } from "./types.js";

const EMAIL_LIMIT = 254;

/** the address of a body, lower case; null when it is not a plausible address (the library then answers with its own validation error) */
async function emailOf(c: Context<AppEnv>): Promise<{ email: string | null; type: unknown }> {
  try {
    const body = (await c.req.raw.clone().json()) as { email?: unknown; type?: unknown };
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    return { email: email && email.length <= EMAIL_LIMIT ? email : null, type: body.type };
  } catch {
    return { email: null, type: undefined };
  }
}

/**
 * Better Auth at /api/auth/* with our guards in front of it (anti-abuse, SPEC 6.3 / D24):
 *   send a code   Turnstile (verified on the server), then one code per 60 s and five per hour for an address, twenty per hour per IP
 *   sign in       per IP and per address limits on guesses (the library allows five per code)
 *   providers     per IP limit on starting and finishing a sign-in (Google, GitHub, Discord, Facebook, X)
 * The IP is used only as a counter key (hashed), never as an identity. Practice never depends on any of this.
 */
export function authRoutes(app: Hono<AppEnv>, deps: Deps): void {
  app.get("/api/v1/auth/config", (c) => {
    const e = c.env;
    const providers = configuredProviders(e);
    const body: AuthConfig = { google: providers.includes("google"), providers, email: true, turnstileSiteKey: e.TURNSTILE_SITE_KEY ?? null };
    return c.json(body);
  });

  app.use("/api/auth/*", async (c, next) => {
    if (!c.env.BETTER_AUTH_SECRET || c.env.BETTER_AUTH_SECRET.length < 32 || !c.env.APP_URL) throw new ApiError(503, "AUTH_NOT_CONFIGURED", "Sign-in is not available right now");
    const path = new URL(c.req.url).pathname;
    const store = c.get("store");
    const nowMs = deps.now().getTime();
    const ip = c.req.header("CF-Connecting-IP") ?? null;
    const tooMany = (message = "Too many attempts. Try again later.") => new ApiError(429, "RATE_LIMITED", message);
    const allow = async (limit: Limit, value: string | null, message?: string): Promise<void> => {
      if (value && !(await hit(store, limit, value, nowMs, c.env.BETTER_AUTH_SECRET))) throw tooMany(message);
    };

    // a stand-in address of a provider account (NO_EMAIL_DOMAIN) never gets or takes an e-mail code
    const standIn = (email: string | null) => email?.endsWith(`@${NO_EMAIL_DOMAIN}`) === true;
    if (c.req.method === "POST" && path === "/api/auth/email-otp/send-verification-otp") {
      const { email, type } = await emailOf(c);
      if (type !== "sign-in" || standIn(email)) throw new ApiError(400, "VALIDATION_ERROR", "Request body is invalid");
      if (!(await verifyTurnstile(c.env, deps.fetch, c.req.header("X-Turnstile-Token"), ip))) throw new ApiError(403, "TURNSTILE_FAILED", "The security check did not pass. Reload the page and try again.");
      await allow(LIMITS.otpPerIp, ip);
      await allow(LIMITS.otpResend, email, "Wait a minute before asking for another code.");
      await allow(LIMITS.otpPerEmail, email, "Too many codes requested for this address. Try again later.");
    } else if (c.req.method === "POST" && path === "/api/auth/sign-in/email-otp") {
      const { email } = await emailOf(c);
      if (standIn(email)) throw new ApiError(400, "VALIDATION_ERROR", "Request body is invalid");
      await allow(LIMITS.signInPerIp, ip);
      await allow(LIMITS.verifyPerEmail, email);
    } else if ((c.req.method === "POST" && path === "/api/auth/sign-in/social") || path.startsWith("/api/auth/callback/")) {
      await allow(LIMITS.signInPerIp, ip);
    }
    await next();
  });

  app.on(["GET", "POST"], "/api/auth/*", async (c) => {
    const sending = c.req.method === "POST" && new URL(c.req.url).pathname === "/api/auth/email-otp/send-verification-otp";
    const sentTo = sending ? (await emailOf(c)).email : null;
    // who is signing out (known before the session ends): the chat room closes this person's sockets afterwards
    const leaving = c.req.method === "POST" && new URL(c.req.url).pathname === "/api/auth/sign-out" ? await accountOf(c).catch(() => null) : null;
    const res = await c.var.auth().handler(c.req.raw);
    // the code could not be mailed (quota or provider trouble): say so plainly; Google and practice are unaffected
    if (sentTo && mailFailed.delete(sentTo)) throw new ApiError(503, "EMAIL_BUSY", "Email sign-in is busy, try Google or later");
    // the library's Response may have immutable headers (a redirect): copy it so the shared headers can be added
    const out = new Response(res.body, res);
    // logging out also forgets the guest of this browser, so the next person on a shared computer starts clean (a new guest is made lazily)
    const path = new URL(c.req.url).pathname;
    if (c.req.method === "POST" && path === "/api/auth/sign-out" && res.ok) {
      out.headers.append("Set-Cookie", guestCookieExpired(c));
      if (leaving) await chatRevoke(c.env, await c.get("store").publicSeed(leaving.id));
    }
    // a provider sign-in leaves the site: remember which guest it started from (signed, 10 minutes, readable by the callback only)
    if (c.req.method === "POST" && path === "/api/auth/sign-in/social" && res.ok) {
      const guest = await guestOwner(c);
      if (guest) out.headers.append("Set-Cookie", await mergeCookieSet(c, c.env.BETTER_AUTH_SECRET!, guest, deps.now().getTime()));
    }
    // a successful sign-in (e-mail code, or a provider's callback) from a browser that has a guest: merge the guest into the account
    const callback = c.req.method === "GET" && path.startsWith("/api/auth/callback/");
    if (callback || (c.req.method === "POST" && path === "/api/auth/sign-in/email-otp")) {
      const session = sessionCookieOf(res);
      // the provider's current picture (it may have changed since the last sign-in), stashed by mapProfileToUser on this very request
      const picture = callback ? takePicture(c.req.raw) : undefined;
      if (session) {
        // avatar_mode 'google' (its name predates the other providers) means "the picture of the provider signed in with"
        if (picture && path === `/api/auth/callback/${picture.provider}`) {
          try {
          const signedIn = await c.var.auth().api.getSession({ headers: new Headers({ cookie: session }) });
          const id = signedIn?.user?.id;
          if (id) {
            const s = c.get("store");
            const linked = await s.prepare("SELECT 1 AS yes FROM account WHERE userId = ?1 AND providerId = ?2 AND accountId = ?3", id, picture.provider, picture.sub).first();
            if (linked) await s.batch([
              s.prepare("INSERT INTO user_profile(user_id, updated_at, avatar_seed) SELECT ?1, ?2, ?3 WHERE EXISTS (SELECT 1 FROM owners WHERE id = ?1 AND deleting_at IS NULL) ON CONFLICT(user_id) DO UPDATE SET avatar_seed = excluded.avatar_seed WHERE EXISTS (SELECT 1 FROM owners WHERE id = ?1 AND deleting_at IS NULL)", id, deps.now().toISOString(), await publicSeed(c.env, id)),
              s.prepare(`UPDATE "user" SET image = ?2 WHERE id = ?1 AND EXISTS (SELECT 1 FROM owners WHERE id = ?1 AND deleting_at IS NULL) AND EXISTS (SELECT 1 FROM user_profile WHERE user_id = ?1 AND avatar_mode = 'google')`, id, picture.image),
            ]);
          }
          } catch { console.error(JSON.stringify({ avatar: "provider-sync-failed" })); }
        }
        await recordCountry(c, deps, session);
        await mergeGuestOnSignIn(c, deps, session, callback, out);
      }
    }
    return out;
  });
}

/** the session cookie (name and value) a library answer sets, if it signed someone in */
function sessionCookieOf(res: Response): string | null {
  for (const line of res.headers.getSetCookie()) {
    const m = /^((?:__Secure-)?tg[.]session_token)=([^;]+)/.exec(line);
    if (m && !/Max-Age=0/i.test(line)) return `${m[1]}=${m[2]}`;
  }
  return null;
}

/**
 * The merge trigger (TG_005, D56-D57): proof of ownership is the guest cookie of THIS request (or, after the Google redirect, the signed merge
 * cookie the start of that sign-in set), never an id from the body or the URL. Takes the lock, moves the first pages, and ends the guest cookie
 * as soon as the guest is bound to a merge (the rest continues on the account's next requests). A failure never breaks the sign-in.
 */
async function mergeGuestOnSignIn(c: Context<AppEnv>, deps: Deps, sessionCookie: string, callback: boolean, out: Response): Promise<void> {
  try {
    const nowMs = deps.now().getTime();
    const guest = (await guestOwner(c)) ?? (callback ? await guestOfMergeCookie(c, c.env.BETTER_AUTH_SECRET!, nowMs) : null);
    if (callback) out.headers.append("Set-Cookie", mergeCookieExpired(c));
    const session = await c.var.auth().api.getSession({ headers: new Headers({ cookie: sessionCookie }) });
    const userId = session?.user?.id;
    if (!userId) return;
    const s = c.get("store");
    const now = new Date(nowMs).toISOString();
    // a tracked guest's tracking follows them to the account, and the event says whether the account is new (D204); a failure never breaks the sign-in or the merge
    if (eventsOn(c.env)) {
      try {
        await s.batch(signedInStatements(s, guest, userId, now, new Date(nowMs - 10 * 60_000).toISOString()));
        await deliverAfter(c);
      } catch {
        console.error(JSON.stringify({ events: "sign-in failed" }));
      }
    }
    if (!guest) return;
    if (!(await beginMerge(s, guest, userId, now))) return;
    out.headers.append("Set-Cookie", guestCookieExpired(c));
    await advanceMerges(s, userId, now, deps.merge ?? defaultMerge, deps.rebuild);
  } catch {
    console.error(JSON.stringify({ merge: "failed" }));
  }
}

/**
 * The country of this sign-in (Cloudflare's own answer for the request, TG_006): kept on the profile for the flag of the Top boards, replaced on every
 * sign-in ("XX", "T1" or no answer clears it). It is never taken from the request body. A failure never breaks the sign-in.
 */
async function recordCountry(c: Context<AppEnv>, deps: Deps, sessionCookie: string): Promise<void> {
  try {
    const session = await c.var.auth().api.getSession({ headers: new Headers({ cookie: sessionCookie }) });
    const userId = session?.user?.id;
    if (!userId) return;
    const s = c.get("store");
    await s.batch([saveCountryStatement(s, userId, countryOf(c.req.raw), deps.now().toISOString())]);
  } catch {
    console.error(JSON.stringify({ country: "failed" }));
  }
}
