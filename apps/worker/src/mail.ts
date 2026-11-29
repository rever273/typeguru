import { isDevEnv, type Env } from "./env.js";

/** the only way out of the Worker; one shared function so the auth instance built at start-up is the one the requests use */
export const outsideFetch: typeof fetch = (input, init) => fetch(input, init);

export interface Mail {
  to: string;
  subject: string;
  text: string;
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
      body: JSON.stringify({ from: env.EMAIL_FROM, to: [mail.to], subject: mail.subject, text: mail.text }),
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

export const otpMail = (to: string, code: string): Mail => ({
  to,
  subject: `${code} is your TypeGuru sign-in code`,
  text: `Your TypeGuru sign-in code is ${code}.\n\nIt works once and expires in 10 minutes. If you did not ask for it, you can ignore this message.\n`,
});
