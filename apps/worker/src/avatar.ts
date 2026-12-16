/**
 * The hosts of the sign-in providers' profile pictures (Google, GitHub, Discord, Facebook, X); arbitrary remote URLs are never accepted.
 * A suffix entry (".host") matches its subdomains only.
 */
const AVATAR_HOSTS = ["googleusercontent.com", ".googleusercontent.com", "avatars.githubusercontent.com", "cdn.discordapp.com", "platform-lookaside.fbsbx.com", "pbs.twimg.com"];

export function providerAvatar(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 2048) return null;
  try {
    const url = new URL(value);
    const host = url.hostname;
    const allowed = AVATAR_HOSTS.some((h) => (h.startsWith(".") ? host.endsWith(h) : host === h));
    return url.protocol === "https:" && !url.username && !url.password && !url.port && allowed ? url.href : null;
  } catch { return null; }
}
