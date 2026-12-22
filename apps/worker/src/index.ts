import { env } from "cloudflare:workers";
import { createApp } from "./app.js";
import { getAuth } from "./auth.js";
import { runCleanup } from "./cleanup.js";
import { runCommunity } from "./community.js";
import { advanceIdeas } from "./worldCommunityIdeas.js";
import { runLetters } from "./worldLetters.js";
import type { Env } from "./env.js";
import { outsideFetch } from "./mail.js";
import { deliverEvents, dropStaleEvents } from "./events.js";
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
      // each job on its own: one that fails waits for its next run and holds up none of the others
      try {
        await runCommunity(new Store(e.DB, e), now);
      } catch (error) {
        console.error(JSON.stringify({ community: "run failed", error: String(error).slice(0, 200) }));
      }
      // D215: the queue of community buildings goes on if it stands still
      try {
        await advanceIdeas(new Store(e.DB, e), now.toISOString());
      } catch (error) {
        console.error(JSON.stringify({ communityIdeas: "run failed", error: String(error).slice(0, 200) }));
      }
      // TG_014: every five minutes the new lessons of home owners become letters around their homes (a failure waits for the next run)
      if (now.getUTCMinutes() % 5 === 0) {
        try {
          await runLetters(new Store(e.DB, e), now);
        } catch {
          console.error(JSON.stringify({ letters: "run failed" }));
        }
      }
      // D204: events that could not be delivered at once (an index lookup when there are none)
      try {
        if (e.EVENTS) {
          const store = new Store(e.DB, e);
          await dropStaleEvents(store, now);
          await deliverEvents(e, store, now);
        }
      } catch {
        console.error(JSON.stringify({ events: "delivery run failed" }));
      }
      return;
    }
    await runCleanup(e, new Date());
  },
} satisfies ExportedHandler<Env>;
// the Durable Object class of the chat room (wrangler.jsonc: durable_objects and migrations)
export { ChatRoom } from "./chat.js";
