import type { Hono } from "hono";
import { WorldLeaveRequestSchema } from "@typeguru/contracts";
import { n } from "../routes/rows.js";
import type { AppEnv, Deps } from "../types.js";
import { actor, gate } from "./worldEdits.js";
import { smallBody } from "./worldRequest.js";

/** the changes of a closing page: up to WORLD_LEAVE_MAX of them, and the pause between two (the trigger takes 8 in 2 s) */
const LEAVE_BODY_BYTES = 24 * 1024;
const LEAVE_GAP_MS = 260;
const LEAVE_RETRY_MS = 2100;

export function leaveRoute(app: Hono<AppEnv>, deps: Deps): void {
  /**
   * D243: what a closing page still had to send, in one request. Each change goes through its own route, in order (a refused one does not stop the
   * rest), at the pace the rate rule allows; the request ids make a change that also came the usual way count once. The page is not there to read answers.
   */
  app.post("/api/v1/world/leave", async (c) => {
    const { changes } = await smallBody(c, WorldLeaveRequestSchema, LEAVE_BODY_BYTES);
    const owner = await actor(c, true);
    await gate(c);
    const s = c.get("store");
    const headers = new Headers(c.req.raw.headers);
    headers.delete("Content-Length");
    let ctx: ExecutionContext | undefined;
    try {
      ctx = c.executionCtx as ExecutionContext;
    } catch {
      /* no execution context (tests) */
    }
    const all = (async () => {
      /**
       * sends one change; true: it came too fast and may go in later. Any other refusal is that change's own and those after it still go: the daily
       * limit of removals (DESTROY_LIMIT) is a 429 too
       */
      const tooFast = async (kind: string, body: unknown): Promise<boolean> => {
        const res = await app.fetch(new Request(new URL(`/api/v1/world/${kind}`, c.req.url), { method: "POST", headers, body: JSON.stringify(body) }), c.env, ctx);
        if (res.status === 429) return !(await res.text()).includes('"DESTROY_LIMIT"');
        await res.body?.cancel();
        return false;
      };
      for (const change of changes) {
        await deps.pause(LEAVE_GAP_MS);
        let { kind, body }: { kind: string; body: unknown } = change;
        if (change.kind === "undo-of") {
          const build = await s.prepare("SELECT id FROM world_actions WHERE owner_id = ?1 AND request_id = ?2 AND kind = 'build'", owner, change.body.build).first<{ id: number }>();
          if (!build) continue;
          kind = "undo";
          body = { requestId: change.body.requestId, actionId: n(build.id) };
        }
        if (!(await tooFast(kind, body))) continue;
        // changes of another tab beside these: once more after the 2 s of the rate rule; still refused, the request limit is reached
        await deps.pause(LEAVE_RETRY_MS);
        if (await tooFast(kind, body)) break;
      }
    })().catch((e: unknown) => console.error(JSON.stringify({ world: "leave", error: String(e).slice(0, 200) })));
    if (ctx) ctx.waitUntil(all);
    else await all;
    return c.json({ accepted: changes.length }, 202);
  });
}
