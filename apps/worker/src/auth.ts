import { betterAuth } from "better-auth";
import { emailOTP } from "better-auth/plugins/email-otp";
import type { Env } from "./env.js";
import { MailBusyError, otpMail, sendMail } from "./mail.js";
import { checkDisplayName, NO_EMAIL_DOMAIN, type SocialProvider } from "@typeguru/contracts";
import { providerAvatar } from "./avatar.js";
import { publicSeed } from "./seed.js";
import { rememberGooglePicture, rememberPicture } from "./oauthPictures.js";

/**
 * Better Auth (D1 through its Kysely adapter), mounted at /api/auth/* on the same origin: Google, GitHub, Discord, Facebook and X sign-in
 * (each only when both of its keys are set) and e-mail one-time codes.
 * Sessions are server-side rows (table session) behind an HttpOnly cookie; accounts link only through a provider-verified e-mail.
 * The library's own rate limiter is off: its memory store is per isolate; the limits are ours (limits.ts, table rate_limits).
 */
export const SESSION_COOKIE_NAME = "session_token";
/** the callback the Google Console needs: {APP_URL}/api/auth/callback/google */
export const GOOGLE_CALLBACK_PATH = "/api/auth/callback/google";
export const OTP_EXPIRES_SECONDS = 600;
export const OTP_ATTEMPTS = 5;
/** addresses whose code could not be mailed (Resend refused or is out of quota) while the request is being answered */
export const mailFailed = new Set<string>();

/** routes of the library that TypeGuru does not use: unreachable, so no way around the display-name rules or the code limits */
const DISABLED_PATHS = [
  "/update-user",
  "/delete-user",
  "/delete-user/callback",
  "/change-email",
  "/change-password",
  "/set-password",
  "/reset-password",
  "/request-password-reset",
  "/link-social",
  "/unlink-account",
  "/list-accounts",
  "/account-info",
  "/get-access-token",
  "/refresh-token",
  "/list-sessions",
  "/revoke-session",
  "/revoke-sessions",
  "/revoke-other-sessions",
  "/update-session",
  "/send-verification-email",
  "/verify-email",
  "/email-otp/verify-email",
  "/email-otp/check-verification-otp",
  "/email-otp/request-password-reset",
  "/email-otp/reset-password",
  "/email-otp/request-email-change",
  "/email-otp/change-email",
  "/forget-password/email-otp",
  "/ok",
  "/error",
];

const NAME_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
/** "Typist-XXXX": the default name when the provider gives none that is valid (an e-mail sign-in never gives one) */
export function defaultDisplayName(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  return `Typist-${[...bytes].map((b) => NAME_ALPHABET[b % NAME_ALPHABET.length]).join("")}`;
}

/**
 * A stand-in address (see NO_EMAIL_DOMAIN). Random, so nobody can guess or take it in advance: a repeated sign-in finds its user by the
 * provider account, not by the address. The e-mail code routes refuse this domain (authRoutes.ts).
 */
const noEmail = (provider: SocialProvider): string => `${provider}-${crypto.randomUUID()}@${NO_EMAIL_DOMAIN}`;
const pair = (id?: string, secret?: string) => (id && secret ? { clientId: id, clientSecret: secret } : null);

/** the providers this deployment offers, in the login page's order: both keys of a provider must be set */
export function configuredProviders(env: Env): SocialProvider[] {
  const all: Array<[SocialProvider, string | undefined, string | undefined]> = [
    ["google", env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET],
    ["github", env.GITHUB_CLIENT_ID, env.GITHUB_CLIENT_SECRET],
    ["discord", env.DISCORD_CLIENT_ID, env.DISCORD_CLIENT_SECRET],
    ["facebook", env.FACEBOOK_CLIENT_ID, env.FACEBOOK_CLIENT_SECRET],
    ["twitter", env.TWITTER_CLIENT_ID, env.TWITTER_CLIENT_SECRET],
  ];
  return all.filter(([, id, secret]) => pair(id, secret)).map(([p]) => p);
}

/**
 * Every provider is asked only for the profile and the e-mail (no posting, no offline access). The name it gives becomes the display
 * name when valid (initialDisplayName), the picture is kept only from the provider's own image host, and a provider that gives no e-mail gets a stand-in address.
 */
function socialProviders(env: Env) {
  const out: Record<string, unknown> = {};
  // the library asks Google for openid, email and profile by default and nothing else (a test pins this); no refresh token (no offline access)
  const google = pair(env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET);
  if (google) out.google = { ...google, mapProfileToUser: rememberGooglePicture };
  const github = pair(env.GITHUB_CLIENT_ID, env.GITHUB_CLIENT_SECRET);
  // GitHub: the e-mail list only (the public profile needs no scope); not read:user, which also reads private profile fields
  if (github) out.github = { ...github, disableDefaultScope: true, scope: ["user:email"], mapProfileToUser: (p: { id: number; email?: string | null; avatar_url?: string }) =>
    ({ email: p.email || noEmail("github"), image: rememberPicture("github", p.id, p.avatar_url) }) };
  const discord = pair(env.DISCORD_CLIENT_ID, env.DISCORD_CLIENT_SECRET);
  if (discord) out.discord = { ...discord, mapProfileToUser: (p: { id: string; email?: string | null; image_url?: string }) =>
    ({ email: p.email || noEmail("discord"), image: rememberPicture("discord", p.id, p.image_url) }) };
  const facebook = pair(env.FACEBOOK_CLIENT_ID, env.FACEBOOK_CLIENT_SECRET);
  if (facebook) out.facebook = { ...facebook, mapProfileToUser: (p: { id: string; sub?: string; email?: string | null; picture?: { data?: { url?: string } } | string }) =>
    ({ email: p.email || noEmail("facebook"), image: rememberPicture("facebook", p.id ?? p.sub, typeof p.picture === "string" ? p.picture : p.picture?.data?.url) }) };
  const twitter = pair(env.TWITTER_CLIENT_ID, env.TWITTER_CLIENT_SECRET);
  // X: the profile and the confirmed e-mail only (users/me needs tweet.read); no offline.access
  if (twitter) out.twitter = { ...twitter, disableDefaultScope: true, scope: ["users.read", "tweet.read", "users.email"],
    mapProfileToUser: (p: { data: { id: string; email?: string; profile_image_url?: string } }) =>
      ({ email: p.data.email || noEmail("twitter"), image: rememberPicture("twitter", p.data.id, p.data.profile_image_url) }) };
  return out;
}

/**
 * A new account's name (D170, owner; replaces the neutral-only rule of D49): the provider's name when it passes the display-name rules,
 * else its first word (a long full name), else "Typist-XXXX". The person can change it in Settings like any name.
 */
export function initialDisplayName(fromProvider: unknown): string {
  if (typeof fromProvider === "string") {
    const full = fromProvider.slice(0, 200);
    for (const candidate of [full, full.trim().split(/\s+/)[0] ?? ""]) {
      const checked = checkDisplayName(candidate);
      if (checked.ok) return checked.name;
    }
  }
  return defaultDisplayName();
}

export function createAuth(env: Env, fetchFn: typeof fetch) {
  const baseURL = env.APP_URL ?? "";
  return betterAuth({
    appName: "TypeGuru",
    baseURL,
    secret: env.BETTER_AUTH_SECRET,
    database: env.DB,
    trustedOrigins: baseURL ? [baseURL] : [],
    telemetry: { enabled: false },
    rateLimit: { enabled: false },
    disabledPaths: DISABLED_PATHS,
    // a failed or refused sign-in (state mismatch, an address that belongs to another account, denied consent) lands on the login page,
    // which says it plainly (the library adds ?error=<code>)
    onAPIError: { errorURL: `${baseURL}/login` },
    emailAndPassword: { enabled: false },
    socialProviders: socialProviders(env) as Parameters<typeof betterAuth>[0]["socialProviders"],
    session: { expiresIn: 60 * 60 * 24 * 60, updateAge: 60 * 60 * 24 },
    account: {
      // no auto-linking beyond the library's rule (the provider must report the e-mail as verified); no provider is trusted blindly
      accountLinking: { enabled: true, trustedProviders: [] },
      // nothing calls a Google API after sign-in, so the tokens are not kept (also see the hooks)
      updateAccountOnSignIn: false,
    },
    advanced: {
      cookiePrefix: "tg",
      useSecureCookies: baseURL.startsWith("https://"),
      defaultCookieAttributes: { httpOnly: true, sameSite: "lax", path: "/" },
      ipAddress: { disableIpTracking: true },
      // the tables are made by migration 0003 and checked by the tests; the library's own check would run PRAGMA queries on every cold start
      // joins: the session and its user are read in ONE query (without it two queries in a row: one more round trip to the database
      // on every signed-in request)
      database: { validateSchema: false, joins: true },
    },
    databaseHooks: {
      user: {
        create: {
          // The name is the provider's when it is a valid display name (D170); only a provider's own image host is accepted. An address the provider did not verify is
          // not kept: an e-mail code sent to it later would otherwise open an account that somebody else made with that address.
          before: async (user) => ({ data: { ...user, name: initialDisplayName(user.name), image: providerAvatar(user.image),
            // a stand-in is only ever made here or by noEmail: an address on that domain that some provider passed through is replaced too
            ...(user.emailVerified && !user.email.toLowerCase().endsWith(`@${NO_EMAIL_DOMAIN}`) ? {} : { email: `unverified-${crypto.randomUUID()}@${NO_EMAIL_DOMAIN}` }) } }),
          // the owner of the account's practice data has the id of the user
          after: async (user) => {
            const now = new Date().toISOString();
            await env.DB.prepare("INSERT INTO owners(id, kind, created_at, last_seen_at) VALUES (?1, 'user', ?2, ?2) ON CONFLICT(id) DO NOTHING").bind(user.id, now).run();
            if (user.image) await env.DB.prepare("INSERT INTO user_profile(user_id, updated_at, avatar_seed) VALUES (?1, ?2, ?3) ON CONFLICT(user_id) DO UPDATE SET avatar_seed = excluded.avatar_seed").bind(user.id, now, await publicSeed(env, user.id)).run();
          },
        },
      },
      account: {
        create: { before: async (account) => ({ data: { ...account, accessToken: null, refreshToken: null, idToken: null, accessTokenExpiresAt: null, refreshTokenExpiresAt: null } }) },
      },
    },
    plugins: [
      emailOTP({
        otpLength: 6,
        expiresIn: OTP_EXPIRES_SECONDS,
        allowedAttempts: OTP_ATTEMPTS,
        // only a hash of the code is stored
        storeOTP: "hashed",
        async sendVerificationOTP({ email, otp, type }) {
          if (type !== "sign-in") return;
          try {
            await sendMail(env, fetchFn, otpMail(email, otp));
          } catch (e) {
            // the library logs and swallows an error thrown here, so the failure is passed on to the route (authRoutes.ts) by address
            if (!(e instanceof MailBusyError)) console.error(JSON.stringify({ mail: "failed" }));
            mailFailed.add(email.toLowerCase());
          }
        },
      }),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;

let cached: { key: string; db: D1Database; fetchFn: typeof fetch; auth: Auth } | null = null;

/** one instance per isolate and configuration (building it on every request would cost CPU for nothing) */
export function getAuth(env: Env, fetchFn: typeof fetch): Auth {
  const key = [env.APP_URL, env.BETTER_AUTH_SECRET, env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET, env.GITHUB_CLIENT_ID, env.GITHUB_CLIENT_SECRET,
    env.DISCORD_CLIENT_ID, env.DISCORD_CLIENT_SECRET, env.FACEBOOK_CLIENT_ID, env.FACEBOOK_CLIENT_SECRET, env.TWITTER_CLIENT_ID, env.TWITTER_CLIENT_SECRET,
    env.APP_ENV, env.RESEND_API_KEY, env.EMAIL_FROM].join("\u0000");
  if (cached && cached.key === key && cached.db === env.DB && cached.fetchFn === fetchFn) return cached.auth;
  const auth = createAuth(env, fetchFn);
  cached = { key, db: env.DB, fetchFn, auth };
  return auth;
}
