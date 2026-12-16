import { env } from "cloudflare:workers";
import { createApp } from "./app.js";
import { getAuth } from "./auth.js";
import { runCleanup } from "./cleanup.js";
import { runCommunity } from "./community.js";
import { runLetters } from "./worldLetters.js";
import type { Env } from "./env.js";
import { outsideFetch } from "./mail.js";
import { runQuoraRetries } from "./quora.js";
import { sweepAcquisition } from "./acquisition.js";
import { Store } from "./store.js";

// The Worker: /api/* is served here (the static assets and the SPA fallback are served by Workers Static Assets, see wrangler.jsonc)
const app = createApp();

// Build the auth instance while the isolate starts (CPU only, no I/O) instead of inside the first sign-in request: that CPU then counts
// against the start-up limit, not the 10 ms of a Free request. Best effort: a failure here only means it is built on first use.
try {
  const e = env as unknown as Env;
  if (e.BETTER_AUTH_SECRET && e.APP_URL) void getAuth(e, outsideFetch).$context.catch(() => undefined);
} catch {
  // built lazily on the first auth request
}

/** wrangler.jsonc triggers.crons: the minute run of the shared monuments */
const COMMUNITY_CRON = "* * * * *";

export default {
  fetch: app.fetch,
  // the daily Cron Trigger (wrangler.jsonc triggers.crons): the guest clean-up and the sweep of expired rows (cleanup.ts)
  async scheduled(controller: ScheduledController, e: Env): Promise<void> {
    // D168: every minute, the shared monument takes the queued lessons (the daily jobs below run only on their own schedule)
    if (controller.cron === COMMUNITY_CRON) {
      const now = new Date();
      await runCommunity(new Store(e.DB, e), now);
      // TG_014: every five minutes the new lessons of home owners become letters around their homes (a failure waits for the next run)
      if (now.getUTCMinutes() % 5 === 0) {
        try {
          await runLetters(new Store(e.DB, e), now);
        } catch {
          console.error(JSON.stringify({ letters: "run failed" }));
        }
      }
      return;
    }
    await runCleanup(e, new Date());
    // Quora conversions that could not be sent yet (D139); a failure here never affects the clean-up above
    try {
      await runQuoraRetries(e, outsideFetch, new Date());
      await sweepAcquisition(new Store(e.DB, e), new Date());
    } catch {
      console.error(JSON.stringify({ quora: "retry run failed" }));
    }
  },
} satisfies ExportedHandler<Env>;
// the Durable Object class of the chat room (wrangler.jsonc: durable_objects and migrations)
export { ChatRoom } from "./chat.js";
