import { Hono } from "hono";
import { adminRoutes } from "./routes/adminRoutes.js";
import { arrivalRoutes } from "./routes/arrivalRoutes.js";
import { authRoutes } from "./authRoutes.js";
import { assetBooks } from "./books.js";
import { chatRoutes } from "./chatRoutes.js";
import { chatSurveyRoutes } from "./chatSurvey.js";
import { communityRoutes } from "./community.js";
import { isDevEnv } from "./env.js";
import { completeRoute } from "./routes/lessonComplete.js";
import { lessonRoutes } from "./routes/lessonRoutes.js";
import { mailSink, outsideFetch } from "./mail.js";
import { meRoutes } from "./routes/meRoutes.js";
import { middleware } from "./routes/middleware.js";
import { defaultRebuild } from "./ownerState.js";
import { profileRoutes } from "./routes/profileRoutes.js";
import { settingsRoutes } from "./routes/settingsRoutes.js";
import { statsRoutes } from "./routes/statsRoutes.js";
import { testRoutes } from "./routes/testRoutes.js";
import { topRoutes } from "./topRoutes.js";
import type { AppEnv, Deps } from "./types.js";
import { worldRoutes } from "./world.js";

export { slowPath } from "./routes/middleware.js";
export type { Deps } from "./types.js";

/** 64 random bits as 16 hex characters (a UUID is 36): the id sits in two tables and four indexes, so every character is paid several times per lesson (D99) */
const compactId = (): string => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, "0")).join("");

const defaultDeps: Deps = { now: () => new Date(), newId: () => compactId(), random: Math.random, rebuild: defaultRebuild, fetch: outsideFetch, pause: (ms) => new Promise((ok) => setTimeout(ok, ms)), books: assetBooks };

/** The API of the site: the middleware, then the routes by subject. */
export function createApp(overrides: Partial<Deps> = {}): Hono<AppEnv> {
  const deps: Deps = { ...defaultDeps, ...overrides };
  const app = new Hono<AppEnv>();

  middleware(app, deps);

  // identity
  meRoutes(app, deps);
  arrivalRoutes(app, deps);
  adminRoutes(app, deps);

  // practice
  settingsRoutes(app, deps);
  lessonRoutes(app, deps);
  completeRoute(app, deps);
  testRoutes(app, deps);

  // accounts, boards, chat, the world
  authRoutes(app, deps);
  topRoutes(app, deps);
  chatRoutes(app, deps);
  chatSurveyRoutes(app);
  worldRoutes(app, deps);
  communityRoutes(app);
  profileRoutes(app, deps);

  // the development mail sink: a 404 unless APP_ENV is "development" or "test" (never in production)
  app.get("/api/dev/mail", (c) => {
    if (!isDevEnv(c.env)) return c.notFound();
    return c.json({ mails: mailSink.to(c.req.query("to") ?? "") });
  });

  statsRoutes(app, deps);

  return app;
}
