/** Contracts: versions of the lesson rules and of the stored facts, and the shape of an error. */
import { z } from "zod";

/** Key Builder: letters open one by one as the open ones reach the target speed */
export const TYPING_KEYS_RULES_VERSION = "typeguru-keys-v11";
/**
 * The rules of the derived state; a state of another version is rebuilt from the raw lessons. typeguru-keys-v11 (D252) takes the errors of a key
 * and of the whole keyboard over the latest presses, as keys-guided-v9 did with a key's speed. Lessons keep the version they were made by.
 */
export const TYPING_KEYS_STATE_RULES_VERSION = "typeguru-keys-v11/top-v2";
/**
 * The version a language's states carry. Spanish has one of its own (D267): the rebuild for v11 lost the figures of ñ, as the stored facts were
 * read without it, so those states alone are made once more. The next change of TYPING_KEYS_STATE_RULES_VERSION takes this back.
 */
export const stateRulesVersion = (lang: string): string => (lang === "es" ? `${TYPING_KEYS_STATE_RULES_VERSION}/letters-2` : TYPING_KEYS_STATE_RULES_VERSION);
/** typing-keys-xp-v2 (TG_006): per word of the text +3 without a wrong key, +1 with one, -1 with two or more; a lesson never pays less than 0. v1 rows stay in the ledger */
export const TYPING_KEYS_XP_VERSION = "typing-keys-xp-v2";
export const TYPING_KEYS_XP_VERSION_V1 = "typing-keys-xp-v1";
/** version of the compact per-lesson facts stored in the database (see migrations/0001_init.sql); 2 = the string encodings of apps/worker/src/factsCodec.ts (D99) */
export const KEY_FACTS_VERSION = 2;

export const ErrorEnvelopeSchema = z.object({ error: z.object({ code: z.string(), message: z.string(), details: z.unknown().optional() }).strict() }).strict();
export type ErrorEnvelope = z.infer<typeof ErrorEnvelopeSchema>;
