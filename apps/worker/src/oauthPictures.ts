import { tryGetCurrentAuthEndpointContext } from "@better-auth/core/context";
import type { SocialProvider } from "@typeguru/contracts";
import { providerAvatar } from "./avatar.js";

export interface ProviderPicture { provider: SocialProvider; sub: string; image: string | null }
const pictures = new WeakMap<Request, ProviderPicture>();

/**
 * Stash the provider's picture on this OAuth request only; no database write occurs before Better Auth accepts the account. The callback
 * (authRoutes.ts) stores it only for a user who really has this provider account, and only while the avatar is the provider's one.
 */
export function rememberPicture(provider: SocialProvider, sub: string | number | undefined, picture: unknown): string | null {
  const image = providerAvatar(picture);
  const request = tryGetCurrentAuthEndpointContext()?.request;
  if (request && sub !== undefined && String(sub)) pictures.set(request, { provider, sub: String(sub), image });
  return image;
}

/** Google's picture: only from a verified Google profile (as before the other providers came) */
export function rememberGooglePicture(profile: { sub: string; email_verified: boolean; picture?: string }): { image?: string } {
  const image = profile.email_verified === true ? rememberPicture("google", profile.sub, profile.picture) : providerAvatar(profile.picture);
  return { image: image ?? undefined };
}

export function takePicture(request: Request): ProviderPicture | undefined { const picture = pictures.get(request); pictures.delete(request); return picture; }
