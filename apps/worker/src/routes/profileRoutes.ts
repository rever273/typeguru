import type { Hono } from "hono";
import { checkDisplayName, DeleteAccountRequestSchema, ProfileUpdateSchema } from "@typeguru/contracts";
import { z } from "zod";
import { deleteAccount } from "../accountDelete.js";
import { bodyOf } from "./appRequest.js";
import { providerAvatar } from "../avatar.js";
import { ApiError } from "../errors.js";
import { hit, LIMITS } from "../limits.js";
import { accountOf } from "../owner.js";
import type { AppEnv, Deps } from "../types.js";

/** The public side of an account (its name and picture, the administrators' badge) and its deletion. */
export function profileRoutes(app: Hono<AppEnv>, deps: Deps): void {
  // the display name of the signed-in account (the library's own update route is disabled): validated and cleaned by the shared rules
  app.put("/api/v1/profile", async (c) => {
    const body = await bodyOf(c, ProfileUpdateSchema);
    const account = await accountOf(c);
    if (!account) throw new ApiError(401, "UNAUTHENTICATED", "Log in to set a display name");
    const checked = checkDisplayName(body.name);
    if (!checked.ok) throw new ApiError(422, "NAME_INVALID", checked.message);
    const s = c.get("store");
    await s.batch([s.prepare("UPDATE \"user\" SET name = ?2, updatedAt = ?3 WHERE id = ?1", account.id, checked.name, deps.now().toISOString())]);
    return c.json({ name: checked.name });
  });

  // A chat page resolves up to 50 distinct authors in one indexed query, without fetching images for generated avatars.
  app.post("/api/v1/avatars/lookup", async (c) => {
    const { seeds } = await bodyOf(c, z.object({ seeds: z.array(z.string().regex(/^[0-9a-f]{24}$/)).max(50) }).strict());
    if (!seeds.length) return c.json({ seeds: [] });
    const result = await c.get("store").prepare(`SELECT p.avatar_seed FROM user_profile p JOIN "user" u ON u.id = p.user_id JOIN owners o ON o.id = u.id WHERE p.avatar_seed IN (SELECT value FROM json_each(?1)) AND u.image IS NOT NULL AND o.deleting_at IS NULL`, JSON.stringify(seeds)).all<{ avatar_seed: string }>();
    return c.json({ seeds: result.results.map((r) => r.avatar_seed) });
  });

  // The public seeds of the administrators, for the badge next to their names in Top and Chat. Seeds are the same opaque ids the boards already show.
  app.get("/api/v1/admins", async (c) => {
    const s = c.get("store");
    const ids = await s.prepare(`SELECT r.user_id FROM user_roles r JOIN owners o ON o.id = r.user_id WHERE r.role = 'admin' AND o.deleting_at IS NULL LIMIT 50`).all<{ user_id: string }>();
    const seeds = (await Promise.all(ids.results.map((r) => s.publicSeed(r.user_id)))).filter((x): x is string => x !== null);
    return c.json({ seeds }, 200, { "Cache-Control": "public, max-age=300" });
  });

  // Images are public profile content, addressed only by the same opaque seed as the leaderboard.
  app.get("/api/v1/avatars/:seed", async (c) => {
    const seed = c.req.param("seed");
    if (!/^[0-9a-f]{24}$/.test(seed)) return c.notFound();
    const row = await c.get("store").prepare('SELECT u.image FROM user_profile p JOIN "user" u ON u.id = p.user_id JOIN owners o ON o.id = u.id WHERE p.avatar_seed = ?1 AND o.deleting_at IS NULL', seed).first<{ image: string | null }>();
    const image = row?.image;
    const google = providerAvatar(image);
    // kept by the browser so a page of avatars is not asked for again (Workers Free counts every request); a removal shows to others within this time
    const cache = "public, max-age=600";
    if (google) { c.header("Cache-Control", cache); return c.redirect(google, 302); }
    if (!image?.startsWith("data:image/jpeg;base64,")) return c.notFound();
    const bytes = Uint8Array.from(atob(image.slice(23)), (ch) => ch.charCodeAt(0));
    return new Response(bytes, { headers: { "Content-Type": "image/jpeg", "X-Content-Type-Options": "nosniff", "Cache-Control": cache } });
  });

  app.put("/api/v1/profile/avatar", async (c) => {
    const account = await accountOf(c);
    if (!account) throw new ApiError(401, "UNAUTHENTICATED", "Log in to change your avatar");
    if (!(await hit(c.get("store"), LIMITS.avatarPerAccount, account.id, deps.now().getTime(), c.env.BETTER_AUTH_SECRET))) throw new ApiError(429, "RATE_LIMITED", "Too many avatar changes. Try again later.");
    const { image } = await bodyOf(c, z.object({ image: z.string().max(24000).nullable() }).strict());
    if (image !== null) {
      if (!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(image)) throw new ApiError(400, "VALIDATION_ERROR", "Choose a valid image");
      if (!(await import("../avatarJpeg.js")).validAvatarJpeg(image.slice(23))) throw new ApiError(400, "VALIDATION_ERROR", "Choose a valid image");
    }
    const s = c.get("store");
    const seed = await s.publicSeed(account.id);
    const now = deps.now().toISOString();
    const guard = "EXISTS (SELECT 1 FROM owners WHERE id = ?1 AND deleting_at IS NULL)";
    const results = await s.batch([
      s.prepare(`INSERT INTO user_profile(user_id, updated_at, avatar_seed, avatar_mode) SELECT ?1, ?2, ?3, ?4 WHERE ${guard} ON CONFLICT(user_id) DO UPDATE SET avatar_seed = excluded.avatar_seed, avatar_mode = excluded.avatar_mode, updated_at = excluded.updated_at`, account.id, now, seed, image ? "custom" : "default"),
      s.prepare(`UPDATE "user" SET image = ?2, updatedAt = ?3 WHERE id = ?1 AND ${guard}`, account.id, image, now),
    ]);
    if (!results[1]?.meta.changes) throw new ApiError(409, "ACCOUNT_DELETING", "This account is being deleted");
    return c.json({ hasAvatar: image !== null });
  });

  // delete the account and all its data: the confirmation word is checked here, the owner is the session's (never from the body)
  app.post("/api/v1/account/delete", async (c) => {
    await bodyOf(c, DeleteAccountRequestSchema);
    const account = await accountOf(c);
    if (!account) throw new ApiError(401, "UNAUTHENTICATED", "Log in to delete your account");
    const done = await deleteAccount(c, account, deps.now().toISOString(), deps.deletion);
    return c.json({ done });
  });
}
