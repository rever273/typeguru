import type { Hono } from "hono";
import { TYPING_KEYS_STATE_RULES_VERSION, type TypingLanguage } from "@typeguru/contracts";
import { levelFromTotal, STATE_FORMAT_VERSION } from "@typeguru/core";
import { ownerTag } from "../merge.js";
import { accountOf, readBatch } from "../owner.js";
import { loadState } from "../ownerState.js";
import { ledgerXpStatement, profileStatement, xpStatement } from "../store.js";
import type { AppEnv, Deps } from "../types.js";

/** Who the session is: the guest or the account, its XP and level, and the guests an account has absorbed. */
export function meRoutes(app: Hono<AppEnv>, deps: Deps): void {
  app.get("/api/v1/me", async (c) => {
    const s = c.get("store");
    const account = await accountOf(c);
    // one round trip: the XP total and, for an account, the guests it has absorbed and its profile
    const { owner, results } = await readBatch(c, (o) => (account ? [xpStatement(s, o), s.prepare("SELECT guest_id FROM merges WHERE user_id = ?1 LIMIT 20", o), profileStatement(s, o)] : [xpStatement(s, o)]));
    let total = 0;
    if (owner) {
      const rows = results[0]!.results;
      // the XP of all languages together. No state at all: only English can have lessons (a language gets its row with its first lesson)
      // at most one rebuild step per request, whatever the number of languages (the CPU limit)
      let rebuilt = false;
      for (const lang of rows.length ? rows.map((r) => r.lang as TypingLanguage) : (["en"] as const)) {
        const row = rows.find((r) => r.lang === lang);
        if (row && Number(row.state_version) === STATE_FORMAT_VERSION && row.rules_version === TYPING_KEYS_STATE_RULES_VERSION && row.rebuild_cursor == null) total += Number(row.xp_total);
        else {
          // an old state or a rebuild under way: fold the next lessons first (an owner without any lesson stays at 0). Until the rebuild
          // ends the state holds only the lessons folded so far, so the XP is the ledger's, not a total that drops and climbs back
          const step = rebuilt ? null : await loadState(s, owner, lang, { rings: false, pairs: false }, deps.now().toISOString(), deps.rebuild);
          rebuilt = true;
          if (step && !step.rebuilding) total += step.state.xpTotal;
          else total += Number((await s.batch([ledgerXpStatement(s, owner, lang)]))[0]!.results[0]?.xp ?? 0);
        }
      }
    }
    const xp = { total, ...levelFromTotal(total) };
    const tag = owner ? await ownerTag(c.env, owner) : null;
    // the guests this account has absorbed: their unsaved results now belong to it
    const mergedTags = account ? (await Promise.all(results[1]!.results.map((r) => ownerTag(c.env, String(r.guest_id))))).filter((x): x is string => x !== null) : [];
    if (!account) return c.json({ guest: true, xp, ownerTag: tag, mergedTags });
    // the public seed of the avatar and the country setting of this account (its own, so the page can show its flag and the switch)
    const profile = results[2]!.results[0];
    const showCountry = profile?.show_country !== 0;
    const country = typeof profile?.country === "string" ? profile.country : null;
    return c.json({ guest: false, xp, user: { name: account.name, email: account.email, avatarSeed: await s.publicSeed(account.id), hasAvatar: Boolean(account.image), country, showCountry }, ownerTag: tag, mergedTags });
  });
}
