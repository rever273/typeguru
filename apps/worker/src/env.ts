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
  TRAINING_RECOMMENDATIONS?: string;
  /** Comma-separated training IDs whose new lessons and tests are suspended. */
  DISABLED_TYPING_LAYOUTS?: string;
  /** the public origin of the app, e.g. https://typeguru.org: base of the auth callbacks and the only trusted origin */
  APP_URL?: string;
  /** signs the session cookies (32+ random bytes) */
  BETTER_AUTH_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  /** the other sign-in providers (docs/deployment.md): each is offered only when both of its values are set */
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  DISCORD_CLIENT_ID?: string;
  DISCORD_CLIENT_SECRET?: string;
  FACEBOOK_CLIENT_ID?: string;
  FACEBOOK_CLIENT_SECRET?: string;
  TWITTER_CLIENT_ID?: string;
  TWITTER_CLIENT_SECRET?: string;
  RESEND_API_KEY?: string;
  /** the From header of the sign-in mails, e.g. "TypeGuru <login@mail.typeguru.org>" */
  EMAIL_FROM?: string;
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  /** Quora Conversion API (docs/quora-ads.md): a Workers secret, never sent to the browser or logged. Without it (or the account id) nothing is sent. */
  QUORA_CONVERSION_API_TOKEN?: string;
  /** the numeric Quora Ads account id (not secret, but kept out of the repository) */
  QUORA_ACCOUNT_ID?: string;
  /** "0" switches the Quora integration off without removing the secrets */
  QUORA_CONVERSIONS?: string;
}

/** the mail sink and other development helpers exist only when the environment is explicitly a development one */
export const isDevEnv = (env: Env): boolean => env.APP_ENV === "development" || env.APP_ENV === "test";
