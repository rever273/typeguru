import { betterAuth } from "better-auth";
import { emailOTP } from "better-auth/plugins/email-otp";
import type { Env } from "./env.js";
import { MailBusyError, otpMail, sendMail } from "./mail.js";
import { googleAvatar } from "./avatar.js";
import { publicSeed } from "./seed.js";
import { rememberGooglePicture } from "./oauthPictures.js";

/**
 * Better Auth (D1 through its Kysely adapter), mounted at /api/auth/* on the same origin: Google sign-in and e-mail one-time codes.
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
/** "Typist-XXXX": a neutral default name, independent of the name Google or the e-mail address gives */
export function defaultDisplayName(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(4));
  return `Typist-${[...bytes].map((b) => NAME_ALPHABET[b % NAME_ALPHABET.length]).join("")}`;
}

export function createAuth(env: Env, fetchFn: typeof fetch) {
  const baseURL = env.APP_URL ?? "";
  // the library asks Google for openid, email and profile by default and nothing else (a test pins this); no refresh token (no offline access)
  const google = env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET ? { google: {
    clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET,
    mapProfileToUser: rememberGooglePicture,
  } } : {};
  return betterAuth({
    appName: "TypeGuru",
    baseURL,
    secret: env.BETTER_AUTH_SECRET,
    database: env.DB,
    trustedOrigins: baseURL ? [baseURL] : [],
    telemetry: { enabled: false },
    rateLimit: { enabled: false },
    disabledPaths: DISABLED_PATHS,
    // a failed or refused Google sign-in (state mismatch, unverified e-mail, denied consent) lands on the login page with a plain message
    onAPIError: { errorURL: `${baseURL}/login?error=google` },
    emailAndPassword: { enabled: false },
    socialProviders: google,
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
          // The display name remains ours; only a verified Google image host is accepted.
          before: async (user) => ({ data: { ...user, name: defaultDisplayName(), image: googleAvatar(user.image) } }),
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
  const key = [env.APP_URL, env.BETTER_AUTH_SECRET, env.GOOGLE_CLIENT_ID, env.GOOGLE_CLIENT_SECRET, env.APP_ENV, env.RESEND_API_KEY, env.EMAIL_FROM].join("\u0000");
  if (cached && cached.key === key && cached.db === env.DB && cached.fetchFn === fetchFn) return cached.auth;
  const auth = createAuth(env, fetchFn);
  cached = { key, db: env.DB, fetchFn, auth };
  return auth;
}
