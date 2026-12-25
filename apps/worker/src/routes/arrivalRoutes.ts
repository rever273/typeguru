import type { Hono } from "hono";
import { ArrivalSchema } from "@typeguru/contracts";
import { bodyOf } from "./appRequest.js";
import { arrivalStatements, deliverAfter, eventsOn, goneStatements } from "../events.js";
import { readOwner } from "../owner.js";
import { writeOwner } from "./ownerWrites.js";
import { ensureOwnerStatement } from "../store.js";
import type { AppEnv, Deps } from "../types.js";

/** Arrivals (D204): how a person reached the site, only for those who allow statistics, and only with an events service. */
export function arrivalRoutes(app: Hono<AppEnv>, deps: Deps): void {
  // the page sends the first arrival (and the latest one through a link) once per browser; the owner is the session's, never a body field. A new guest is limited per IP like any other.
  app.post("/api/v1/arrival", async (c) => {
    const body = await bodyOf(c, ArrivalSchema);
    if (!eventsOn(c.env)) return c.json({ ok: true });
    const s = c.get("store");
    const owner = await writeOwner(c);
    const now = deps.now().toISOString();
    await s.batch([ensureOwnerStatement(s, owner.id, now, owner.kind), ...arrivalStatements(s, owner.id, body, new URL(c.req.url).host, now)]);
    await deliverAfter(c);
    return c.json({ ok: true });
  });

  // statistics turned off in the browser: the person is not tracked any more, and the events service is told to forget them
  app.delete("/api/v1/arrival", async (c) => {
    if (!eventsOn(c.env)) return c.json({ ok: true });
    const s = c.get("store");
    const owner = await readOwner(c);
    if (owner) {
      await s.batch(goneStatements(s, owner, "forget", deps.now().toISOString()));
      await deliverAfter(c);
    }
    return c.json({ ok: true });
  });
}
