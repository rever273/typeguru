/** Contracts: accounts. */
import { z } from "zod";

/** what the sign-in page may offer; the Turnstile site key is public by design */
/** the sign-in providers a deployment may offer, in the order the login page shows them */
export const SOCIAL_PROVIDERS = ["google", "github", "discord", "facebook", "twitter"] as const;
export const SocialProviderSchema = z.enum(SOCIAL_PROVIDERS);
export type SocialProvider = z.infer<typeof SocialProviderSchema>;
/**
 * The address of an account whose provider gave no verified e-mail: a stand-in under a reserved domain (RFC 2606), so it can never meet a
 * real address (no linking, no e-mail code into it) and is never mailed or shown.
 */
export const NO_EMAIL_DOMAIN = "no-email.invalid";
/** `google` stays for pages loaded before `providers` existed */
export const AuthConfigSchema = z.object({ google: z.boolean(), providers: z.array(SocialProviderSchema), email: z.boolean(), turnstileSiteKey: z.string().nullable() }).strict();
export type AuthConfig = z.infer<typeof AuthConfigSchema>;

/** The display name: Unicode letters, digits, spaces and basic punctuation, 2-24 characters after trim and NFC. Not unique. */
export const DISPLAY_NAME_MIN = 2;
export const DISPLAY_NAME_MAX = 24;
const RESERVED_NAMES = new Set(["admin", "administrator", "moderator", "mod", "typeguru", "system", "support", "staff", "root", "owner", "official", "guest", "anonymous", "deleted"]);
const NAME_PATTERN = /^[\p{L}\p{N}](?:[\p{L}\p{N} ._'’-]*[\p{L}\p{N}.])?$/u;

/** the cleaned name, or the reason it was refused (the same function runs in the browser for the hint and on the server for the truth) */
export function checkDisplayName(raw: string): { ok: true; name: string } | { ok: false; reason: "control" | "length" | "chars" | "reserved"; message: string } {
  // zero-width and other invisible format characters (Cf) and control characters are removed from the check by refusing them
  if (/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(raw)) return { ok: false, reason: "control", message: "The name contains invisible or control characters." };
  const name = raw.normalize("NFC").trim().replace(/ {2,}/g, " ");
  const length = [...name].length;
  if (length < DISPLAY_NAME_MIN || length > DISPLAY_NAME_MAX) return { ok: false, reason: "length", message: `The name must be ${DISPLAY_NAME_MIN} to ${DISPLAY_NAME_MAX} characters.` };
  if (!NAME_PATTERN.test(name)) return { ok: false, reason: "chars", message: "Use letters, digits, spaces and . _ ' - only." };
  if (RESERVED_NAMES.has(name.toLowerCase().replace(/[ ._'’-]/g, ""))) return { ok: false, reason: "reserved", message: "This name is reserved." };
  return { ok: true, name };
}

export const ProfileUpdateSchema = z.object({ name: z.string().max(200) }).strict();
export type ProfileUpdate = z.infer<typeof ProfileUpdateSchema>;
export const DeleteAccountRequestSchema = z.object({ confirm: z.literal("DELETE") }).strict();
export const DeleteAccountResponseSchema = z.object({ done: z.boolean() }).strict();
