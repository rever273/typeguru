/** Contracts: accounts. */
import { z } from "zod";

/** what the sign-in page may offer; the Turnstile site key is public by design */
/** the sign-in providers a deployment may offer, in the order the login page shows them */
export const SOCIAL_PROVIDERS = ["google", "github", "discord", "facebook", "twitter"] as const;
export const SocialProviderSchema = z.enum(SOCIAL_PROVIDERS);
export type SocialProvider = z.infer<typeof SocialProviderSchema>;
/** `google` stays for pages loaded before `providers` existed */
export const AuthConfigSchema = z.object({ google: z.boolean(), providers: z.array(SocialProviderSchema), email: z.boolean(), turnstileSiteKey: z.string().nullable() }).strict();
export type AuthConfig = z.infer<typeof AuthConfigSchema>;

export const ProfileUpdateSchema = z.object({ name: z.string().max(200) }).strict();
export type ProfileUpdate = z.infer<typeof ProfileUpdateSchema>;
export const DeleteAccountRequestSchema = z.object({ confirm: z.literal("DELETE") }).strict();
export const DeleteAccountResponseSchema = z.object({ done: z.boolean() }).strict();
