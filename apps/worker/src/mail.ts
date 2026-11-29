import { isDevEnv, type Env } from "./env.js";

/** the only way out of the Worker; one shared function so the auth instance built at start-up is the one the requests use */
export const outsideFetch: typeof fetch = (input, init) => fetch(input, init);

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

/** Resend refused for quota or rate: the sign-in page tells the user to use Google or try later; practice is unaffected */
export class MailBusyError extends Error {
  constructor() {
    super("The mail provider is busy");
    this.name = "MailBusyError";
  }
}

/**
 * The development mail sink: sent mails are kept in the memory of this isolate and read through GET /api/dev/mail. It exists only when
 * APP_ENV is "development" or "test" (see isDevEnv); in any other environment nothing is ever pushed here and the route is a 404, so a
 * mis-set environment fails closed (real mail, no way to read a code).
 */
const sink: Mail[] = [];
const SINK_LIMIT = 50;
export const mailSink = {
  push(mail: Mail): void {
    sink.push(mail);
    if (sink.length > SINK_LIMIT) sink.shift();
  },
  to(address: string): Mail[] {
    return sink.filter((m) => m.to === address.toLowerCase());
  },
  clear(): void {
    sink.length = 0;
  },
};

/** Sends one mail: to the sink in development, through the Resend HTTPS API in production. The body is never logged. */
export async function sendMail(env: Env, fetchFn: typeof fetch, mail: Mail): Promise<void> {
  if (isDevEnv(env)) {
    mailSink.push({ ...mail, to: mail.to.toLowerCase() });
    return;
  }
  if (!env.RESEND_API_KEY || !env.EMAIL_FROM) throw new MailBusyError();
  let res: Response;
  try {
    res = await fetchFn("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: env.EMAIL_FROM, to: [mail.to], subject: mail.subject, text: mail.text, ...(mail.html ? { html: mail.html } : {}) }),
    });
  } catch {
    throw new MailBusyError();
  }
  // 429 = rate limit or quota; any other refusal is also "busy" for the user (the details are for the owner, not for the page)
  if (!res.ok) {
    console.error(JSON.stringify({ mail: "refused", status: res.status }));
    throw new MailBusyError();
  }
}

export const otpMail = (to: string, code: string): Mail => {
  if (!/^\d{6}$/.test(code)) throw new Error("Invalid sign-in code");
  const digits = [...code].map((digit) => `<span style="display:inline-block;width:38px;line-height:48px;text-align:center;border:1px solid #c8b8e6;border-radius:6px;background:#f5f0fc;color:#24193b;font-size:26px;font-weight:bold;font-family:Arial,sans-serif">${digit}</span>`).join("");
  return {
  to,
  subject: `${code} is your TypeGuru sign-in code`,
  text: `Your TypeGuru sign-in code is ${code}.\n\nIt works once and expires in 10 minutes. If you did not ask for it, you can ignore this message.\n`,
  html: `<!doctype html><html lang="en"><body style="margin:0;padding:24px;background:#f4f2f7;font-family:Arial,sans-serif;color:#24193b"><div style="max-width:480px;margin:0 auto;padding:24px;background:#ffffff;border-radius:10px"><h1 style="font-size:22px;margin:0 0 16px">Your TypeGuru sign-in code</h1><p style="margin:0 0 16px">Select and copy this code to sign in:</p><div style="white-space:nowrap">${digits}</div><p style="line-height:1.5;margin:20px 0 0">It works once and expires in 10 minutes. If you did not ask for it, you can ignore this message.</p></div></body></html>`,
  };
};
