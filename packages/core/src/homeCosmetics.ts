import { achieved, achievementHave, ACHIEVEMENTS, type Achievement, type UnlockProgress } from "./world.js";
import { TREE_STAGE_CHARS } from "./homeTree.js";

/**
 * TG_013 stage 7: the home's optional personal cosmetics. They are earned by the practice achievements the world already has (D172) and by
 * lifetime characters; there is no new XP, trade value or recurring grant, and nothing here affects practice or building. The server
 * validates every saved choice against the owner's own progress.
 */
export const PLAQUE_STYLES = ["starter", "keyboard", "speed", "accuracy"] as const;
export type PlaqueStyle = (typeof PLAQUE_STYLES)[number];
/** the achievement that earns each plaque ornament (the starter plaque is always there) */
export const PLAQUE_ACHIEVEMENT: Readonly<Record<PlaqueStyle, Achievement | null>> = { starter: null, keyboard: "alphabet", speed: "speed50", accuracy: "flawless" };

export const MAILBOX_FINISHES = ["plain", "bronze", "silver", "gold", "crystal"] as const;
export type MailboxFinish = (typeof MAILBOX_FINISHES)[number];
/** lifetime practice characters each finish asks for: the same milestones as the tree's growth stages */
export const MAILBOX_CHARS: Readonly<Record<MailboxFinish, number>> = { plain: TREE_STAGE_CHARS[0], bronze: TREE_STAGE_CHARS[1], silver: TREE_STAGE_CHARS[2], gold: TREE_STAGE_CHARS[3], crystal: TREE_STAGE_CHARS[4] };

export interface CosmeticOption<Id extends string> {
  id: Id;
  earned: boolean;
  /** how far the owner is and what is asked, in the measure's own unit (a speed in WPM, a count of characters, 1 for the alphabet) */
  have: number;
  need: number;
}

export function plaqueOptions(p: UnlockProgress): Array<CosmeticOption<PlaqueStyle>> {
  return PLAQUE_STYLES.map((id) => {
    const a = PLAQUE_ACHIEVEMENT[id];
    if (!a) return { id, earned: true, have: 1, need: 1 };
    return { id, earned: achieved(a, p), have: achievementHave(a, p), need: ACHIEVEMENTS[a].need };
  });
}

export function mailboxOptions(p: UnlockProgress): Array<CosmeticOption<MailboxFinish>> {
  const have = p.chars ?? 0;
  return MAILBOX_FINISHES.map((id) => ({ id, earned: have >= MAILBOX_CHARS[id], have, need: MAILBOX_CHARS[id] }));
}
