/** Contracts: identity and XP. */
import { z } from "zod";

export const XpSchema = z.object({ total: z.number().int(), level: z.number().int(), withinLevel: z.number().int(), threshold: z.number().int() }).strict();
export type Xp = z.infer<typeof XpSchema>;

/**
 * `user` is present for a signed-in account only; the email is private (shown to its owner, never public).
 * `ownerTag` is an opaque per-owner tag (not the owner id; null = no guest yet) that the browser keeps next to results it could not save;
 * `mergedTags` are the tags of the guests this account has absorbed, whose unsaved results are now the account's.
 */
export const MeSchema = z
  .object({
    guest: z.boolean(),
    xp: XpSchema,
    /** the e-mail is private (shown to its owner, never public); `avatarSeed` is the public seed of the avatar (not the id), `country` the flag source of this account */
    user: z.object({ name: z.string(), email: z.string(), avatarSeed: z.string().nullable(), hasAvatar: z.boolean().optional(), country: z.string().nullable(), showCountry: z.boolean() }).strict().optional(),
    ownerTag: z.string().nullable(),
    mergedTags: z.array(z.string()),
  })
  .strict();
export type Me = z.infer<typeof MeSchema>;

export const PrivacyUpdateSchema = z.object({ showCountry: z.boolean() }).strict();
export type PrivacyUpdate = z.infer<typeof PrivacyUpdateSchema>;
