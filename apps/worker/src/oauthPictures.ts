import { tryGetCurrentAuthEndpointContext } from "@better-auth/core/context";
import { googleAvatar } from "./avatar.js";

const pictures = new WeakMap<Request, { sub: string; image: string | null }>();

/** Stash only on this OAuth request; no database write occurs before Better Auth accepts the account. */
export function rememberGooglePicture(profile: { sub: string; email_verified: boolean; picture?: string }): { image?: string } {
  const image = googleAvatar(profile.picture);
  const request = tryGetCurrentAuthEndpointContext()?.request;
  if (request && profile.email_verified === true && profile.sub) pictures.set(request, { sub: profile.sub, image });
  return { image: image ?? undefined };
}
export function takeGooglePicture(request: Request) { const picture = pictures.get(request); pictures.delete(request); return picture; }
