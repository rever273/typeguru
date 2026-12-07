import { env } from "cloudflare:workers";
import { expect } from "vitest";
import { mailSink } from "../src/mail.js";
import type { App, Clock } from "./helpers.js";

/** a browser's cookies: Set-Cookie headers update it, Max-Age=0 removes */
export class Jar {
  private cookies = new Map<string, string>();
  absorb(res: Response): void {
    for (const line of res.headers.getSetCookie()) {
      const [pair = ""] = line.split(";");
      const eq = pair.indexOf("=");
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      if (/Max-Age=0/i.test(line) || value === "") this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }
  get(name: string): string | undefined {
    return this.cookies.get(name);
  }
  has(name: string): boolean {
    return this.cookies.has(name);
  }
  delete(name: string): void {
    this.cookies.delete(name);
  }
  set(name: string, value: string): void {
    this.cookies.set(name, value);
  }
  header(): string {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
  }
}

export interface Raw<T = any> {
  status: number;
  body: T;
  res: Response;
}

export interface RawOptions {
  jar?: Jar;
  body?: unknown;
  ip?: string;
  headers?: Record<string, string>;
  vars?: Record<string, string>;
  https?: boolean;
  noOrigin?: boolean;
  /** Cloudflare's answer about the request (request.cf), e.g. { country: "DE" } */
  cf?: { country?: string; colo?: string };
}

/** one call as a browser with a cookie jar would make it (the jar is updated from the answer) */
export async function raw<T = any>(app: App, method: string, path: string, o: RawOptions = {}): Promise<Raw<T>> {
  const headers: Record<string, string> = { ...(o.headers ?? {}) };
  const jar = o.jar?.header();
  if (jar) headers.Cookie = jar;
  if (o.ip) headers["CF-Connecting-IP"] = o.ip;
  const scheme = o.https ? "https" : "http";
  if (method !== "GET" && !o.noOrigin) headers.Origin = `${scheme}://example.test`;
  if (o.body !== undefined) headers["Content-Type"] = "application/json";
  const res = await app.fetch(new Request(`${scheme}://example.test${path}`, { method, headers, body: o.body === undefined ? undefined : JSON.stringify(o.body), redirect: "manual", ...(o.cf ? { cf: o.cf } : {}) } as RequestInit), { ...env, ...(o.vars ?? {}) } as typeof env);
  o.jar?.absorb(res);
  const text = await res.text();
  let body: any = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { status: res.status, body, res };
}

export const codeOf = (email: string): string => {
  const mails = mailSink.to(email);
  const last = mails[mails.length - 1];
  expect(last, `no mail for ${email}`).toBeTruthy();
  return /\b(\d{6})\b/.exec(last!.text)![1]!;
};

/** the whole e-mail sign-in: a code is sent, read from the sink and used; returns the jar of the new session */
export async function signInByEmail(app: App, clock: Clock, email: string, jar = new Jar(), extra: RawOptions = {}): Promise<Jar> {
  clock.ms += 61_000;
  const sent = await raw(app, "POST", "/api/auth/email-otp/send-verification-otp", { ...extra, jar, body: { email, type: "sign-in" } });
  expect(sent.status).toBe(200);
  const r = await raw(app, "POST", "/api/auth/sign-in/email-otp", { ...extra, jar, body: { email, otp: codeOf(email) } });
  expect(r.status).toBe(200);
  expect(jar.has("tg.session_token")).toBe(true);
  return jar;
}

/** the answer of a stubbed outside world: Turnstile's siteverify by the official test secrets, Resend recorded, anything else refused */
export interface World {
  calls: Array<{ url: string; init?: RequestInit }>;
  resend: { status: number };
  fetch: typeof fetch;
}
export function makeWorld(): World {
  const world: World = {
    calls: [],
    resend: { status: 200 },
    fetch: async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      world.calls.push({ url, init });
      if (url === "https://challenges.cloudflare.com/turnstile/v0/siteverify") {
        const secret = new URLSearchParams(String(init?.body)).get("secret") ?? "";
        // Cloudflare's documented test secrets: 1x... always passes, 2x... always fails
        return Response.json({ success: secret.startsWith("1x") });
      }
      if (url === "https://api.resend.com/emails") return new Response(JSON.stringify({ id: "test" }), { status: world.resend.status });
      throw new Error(`unexpected outside call ${url}`);
    },
  };
  return world;
}

export const TURNSTILE_PASS = "1x0000000000000000000000000000000AA";
export const TURNSTILE_FAIL = "2x0000000000000000000000000000000AA";
