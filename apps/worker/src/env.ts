/** Bindings and settings of the Worker (see wrangler.jsonc and .dev.vars.example; secrets are never in the repository) */
export interface Env {
  DB: D1Database;
  /** the global chat room (a SQLite-backed Durable Object, class ChatRoom); without it chat answers 503 and nothing else changes */
  CHAT?: DurableObjectNamespace;
  ASSETS?: Fetcher;
  /** "1" logs the D1 rows read and written by every route and adds an X-Db-Rows header (development and measurements only) */
  LOG_DB_META?: string;
  /** "development" or "test" turns on the mail sink; anything else (including unset) is production: real mail, no sink */
  APP_ENV?: string;
  /** the public origin of the app, e.g. https://typeguru.org: base of the auth callbacks and the only trusted origin */
  APP_URL?: string;
  /** signs the session cookies (32+ random bytes) */
  BETTER_AUTH_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  RESEND_API_KEY?: string;
  /** the From header of the sign-in mails, e.g. "TypeGuru <login@mail.typeguru.org>" */
  EMAIL_FROM?: string;
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
}

/** the mail sink and other development helpers exist only when the environment is explicitly a development one */
export const isDevEnv = (env: Env): boolean => env.APP_ENV === "development" || env.APP_ENV === "test";
