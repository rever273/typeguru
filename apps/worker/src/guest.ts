import type { Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";

/** the guest cookie: a random 256-bit id (64 hex characters); the database only ever sees its SHA-256 */
export const GUEST_COOKIE = "tg_guest";
const MAX_AGE_SECONDS = 400 * 24 * 60 * 60;
const ID_PATTERN = /^[0-9a-f]{64}$/;

const hex = (bytes: Uint8Array): string => [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");

export async function sha256Hex(text: string): Promise<string> {
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))));
}

/** the owner id of a guest cookie: the first 128 bits of its SHA-256 (32 hex characters: the id is in every row and index of the guest, D99) */
export async function guestOwnerId(cookie: string): Promise<string> {
  return (await sha256Hex(cookie)).slice(0, 32);
}

/** HMAC-SHA256 (hex) of a text under a secret: a keyed hash, so a leaked table cannot be searched for known e-mails or IPs */
export async function hmacHex(secret: string, text: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(text))));
}

/** The owner id of the request's guest cookie, or null when there is none (or it is malformed). Never creates anything. */
export async function guestOwner(c: Context): Promise<string | null> {
  const id = getCookie(c, GUEST_COOKIE);
  return id && ID_PATTERN.test(id) ? guestOwnerId(id) : null;
}

/** true when the request carries a well-formed guest cookie (a write by it creates no new guest) */
export const hasGuestCookie = (c: Context): boolean => ID_PATTERN.test(getCookie(c, GUEST_COOKIE) ?? "");

/** forgets the guest of this browser (logout): the next guest write creates a fresh one, so the next person sees nothing */
export const clearGuestCookie = (c: Context): void => {
  deleteCookie(c, GUEST_COOKIE, { path: "/", secure: new URL(c.req.url).protocol === "https:" });
};

/** the Set-Cookie value that expires the guest cookie (for responses built by hand, where c.header does not reach) */
export const guestCookieExpired = (c: Context): string => `${GUEST_COOKIE}=; Path=/; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; SameSite=Lax${new URL(c.req.url).protocol === "https:" ? "; Secure" : ""}`;

/** The guest for a write: the cookie's owner, or a new random guest (its cookie is set on the response). */
export async function issueGuest(c: Context, ignoreCookie = false): Promise<string> {
  // `ignoreCookie`: the cookie's guest was merged into an account, so a fresh guest is made
  let id = ignoreCookie ? undefined : getCookie(c, GUEST_COOKIE);
  if (!id || !ID_PATTERN.test(id)) id = hex(crypto.getRandomValues(new Uint8Array(32)));
  // the cookie is (re)issued on every write, so a guest who keeps practising keeps the same identity
  setCookie(c, GUEST_COOKIE, id, {
    httpOnly: true,
    sameSite: "Lax",
    path: "/",
    maxAge: MAX_AGE_SECONDS,
    secure: new URL(c.req.url).protocol === "https:",
  });
  return guestOwnerId(id);
}

/**
 * The link of a guest across the Google redirect (D57): a short-lived cookie signed with the server secret, set when a sign-in with Google
 * starts from a browser that has a guest cookie, read only by the OAuth callback. It holds the guest OWNER id (the hash), never the cookie value.
 * The guest cookie itself normally survives the redirect too (SameSite=Lax is sent on a top-level GET); this covers the cases where it did not.
 */
export const MERGE_COOKIE = "tg_merge";
const MERGE_PATH = "/api/auth/callback";
export const MERGE_COOKIE_SECONDS = 600;

const mergeCookieFlags = (c: Context): string => `; Path=${MERGE_PATH}; HttpOnly; SameSite=Lax${new URL(c.req.url).protocol === "https:" ? "; Secure" : ""}`;

export async function mergeCookieSet(c: Context, secret: string, guestOwnerId: string, nowMs: number): Promise<string> {
  const exp = Math.floor(nowMs / 1000) + MERGE_COOKIE_SECONDS;
  const mac = await hmacHex(secret, `merge|${guestOwnerId}|${exp}`);
  return `${MERGE_COOKIE}=${guestOwnerId}.${exp}.${mac}; Max-Age=${MERGE_COOKIE_SECONDS}${mergeCookieFlags(c)}`;
}

export const mergeCookieExpired = (c: Context): string => `${MERGE_COOKIE}=; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT${mergeCookieFlags(c)}`;

/** the guest owner id of a valid, unexpired merge cookie, else null */
export async function guestOfMergeCookie(c: Context, secret: string, nowMs: number): Promise<string | null> {
  const parts = (getCookie(c, MERGE_COOKIE) ?? "").split(".");
  if (parts.length !== 3) return null;
  const [id = "", exp = "", mac = ""] = parts;
  if (!/^[0-9a-f]{32}$/.test(id) || !/^\d{1,12}$/.test(exp) || Number(exp) * 1000 < nowMs) return null;
  const want = await hmacHex(secret, `merge|${id}|${exp}`);
  let diff = want.length ^ mac.length;
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ (mac.charCodeAt(i) || 0);
  return diff === 0 ? id : null;
}
