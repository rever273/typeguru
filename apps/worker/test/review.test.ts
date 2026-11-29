import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { hmacHex, sha256Hex } from "../src/guest.js";
import { hit, LIMITS } from "../src/limits.js";
import { mailSink } from "../src/mail.js";
import { ensureOwnerStatement, Store } from "../src/store.js";
import { raw, signInByEmail } from "./authHelpers.js";
import { count, makeApp, type Clock } from "./helpers.js";

const start = (): Clock => ({ ms: Date.parse("2026-03-02T12:00:00Z") });
beforeEach(() => mailSink.clear());

describe("review fixes", () => {
  it("deleting an account removes only its own code rows: another address's pending code and an OAuth state survive", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await signInByEmail(app, clock, "a@example.test");
    const later = new Date(Date.now() + 3_600_000).toISOString();
    const now = new Date().toISOString();
    const row = (id: string, identifier: string) => env.DB.prepare("INSERT INTO verification(id, identifier, value, expiresAt, createdAt, updatedAt) VALUES (?1, ?2, 'v', ?3, ?4, ?4)").bind(id, identifier, later, now);
    await env.DB.batch([
      row("v-own", "sign-in-otp-a@example.test"),
      row("v-other", "sign-in-otp-ba@example.test"),
      row("v-other2", "sign-in-otp-b@example.test"),
      row("v-state", "oauth-state-abcdef"),
    ]);
    const r = await raw(app, "POST", "/api/v1/account/delete", { jar: a, body: { confirm: "DELETE" } });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ done: true });
    const left = (await env.DB.prepare("SELECT id FROM verification ORDER BY id").all<{ id: string }>()).results.map((v) => v.id);
    expect(left).toEqual(["v-other", "v-other2", "v-state"]);
    expect(await count('"user"')).toBe(0);
  });

  it("an account that is being deleted takes no more writes (409), and a write cannot bring a deleted owner back", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await signInByEmail(app, clock, "a@example.test");
    const id = (await env.DB.prepare('SELECT id FROM "user"').first<{ id: string }>())!.id;
    await env.DB.prepare("UPDATE owners SET deleting_at = ?2 WHERE id = ?1").bind(id, new Date().toISOString()).run();
    expect((await raw(app, "POST", "/api/v1/keys/start", { jar: a, body: {} })).status).toBe(409);
    expect((await raw(app, "PUT", "/api/v1/settings", { jar: a, body: { typingKeysTargetWpm: 50 } })).body.error.code).toBe("ACCOUNT_DELETING");
    expect(await count("key_lessons")).toBe(0);
    // the interleaving: the write was resolved before the final delete batch and runs after it; the user row is gone, so no owner row appears
    await env.DB.batch([env.DB.prepare("DELETE FROM session WHERE userId = ?1").bind(id), env.DB.prepare('DELETE FROM "user" WHERE id = ?1').bind(id), env.DB.prepare("DELETE FROM owners WHERE id = ?1").bind(id)]);
    const s = new Store(env.DB);
    await s.batch([ensureOwnerStatement(s, id, new Date().toISOString(), "user")]);
    expect(await count("owners", `id = '${id}'`)).toBe(0);
    // a guest is still created as before, and an existing account owner row is still touched
    await s.batch([ensureOwnerStatement(s, "g".repeat(64), new Date().toISOString())]);
    expect(await count("owners", "kind = 'guest'")).toBe(1);
  });

  it("a session cookie whose lookup fails is a 503, never a silent fall back to the guest", async () => {
    const clock = start();
    const app = makeApp(clock);
    const a = await signInByEmail(app, clock, "a@example.test");
    a.set("tg_guest", "c".repeat(64));
    await env.DB.prepare("DROP TABLE session").run();
    for (const [method, path] of [["GET", "/api/v1/me"], ["GET", "/api/v1/stats"], ["POST", "/api/v1/keys/start"], ["PUT", "/api/v1/settings"]] as const) {
      const r = await raw(app, method, path, { jar: a, body: method === "GET" ? undefined : {} });
      expect(r.status, path).toBe(503);
      expect(r.body.error.code).toBe("AUTH_UNAVAILABLE");
    }
    expect(await count("owners", "kind = 'guest'")).toBe(0);
  });

  it("rate-limit keys are keyed hashes, not the plain SHA-256 of the address", async () => {
    const app = makeApp(start());
    await raw(app, "POST", "/api/auth/email-otp/send-verification-otp", { body: { email: "ada@example.test", type: "sign-in" } });
    const keys = (await env.DB.prepare("SELECT key FROM rate_limits").all<{ key: string }>()).results.map((k) => k.key);
    expect(keys.length).toBeGreaterThan(0);
    expect(keys).not.toContain(await sha256Hex("otp-email|ada@example.test"));
    expect(keys).toContain(await hmacHex(String(env.BETTER_AUTH_SECRET), "otp-email|ada@example.test"));
  });

  it("expired counters and expired library rows are swept in bounded batches by ordinary traffic", async () => {
    const past = new Date(Date.now() - 86_400_000).toISOString();
    const statements: D1PreparedStatement[] = [];
    for (let i = 0; i < 250; i++) {
      statements.push(env.DB.prepare("INSERT INTO rate_limits(key, window_end, count) VALUES (?1, 1000, 1)").bind(`old-${i}`));
      statements.push(env.DB.prepare("INSERT INTO verification(id, identifier, value, expiresAt, createdAt, updatedAt) VALUES (?1, ?2, 'v', ?3, ?3, ?3)").bind(`o-${i}`, `x-${i}`, past));
    }
    await env.DB.batch(statements);
    const live = new Date(Date.now() + 86_400_000).toISOString();
    await env.DB.prepare("INSERT INTO verification(id, identifier, value, expiresAt, createdAt, updatedAt) VALUES ('keep', 'k', 'v', ?1, ?1, ?1)").bind(live).run();
    const s = new Store(env.DB);
    const nowMs = Date.now();
    let before = 250;
    for (let i = 0; i < 80; i++) {
      await hit(s, LIMITS.signInPerIp, `ip-${i}`, nowMs, "test-secret-test-secret-test-secret-0123456789");
      const now = await count("rate_limits", "key LIKE 'old-%'");
      // never more than 100 per sweep
      expect(before - now).toBeLessThanOrEqual(100);
      before = now;
    }
    expect(before).toBe(0);
    expect(await count("verification", "id LIKE 'o-%'")).toBe(0);
    expect(await count("verification", "id = 'keep'")).toBe(1);
  });
});
