import { useEffect, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import * as api from "../api";
import { errorNote, note, type Note } from "../i18n/errors";
import type { AuthConfig } from "../api";
import type { SocialProvider } from "@typeguru/contracts";
import { leaveSite } from "../components/leaveSite";
import { TurnstileBox } from "../components/TurnstileBox";
import { flushPending, unsavedCount } from "../queue/queueRuntime";

const RESEND_SECONDS = 60;
/** how long a pressed "send" waits for the security check (it may ask the person to tick a box) before giving up */
const CHECK_WAIT_MS = 30_000;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** the providers' own names and marks: they are not translated */
const PROVIDERS: Record<SocialProvider, { name: string; icon: string }> = {
  google: { name: "Google", icon: "pi-google" },
  github: { name: "GitHub", icon: "pi-github" },
  discord: { name: "Discord", icon: "pi-discord" },
  facebook: { name: "Facebook", icon: "pi-facebook" },
  twitter: { name: "X", icon: "pi-twitter" },
};
/** what a sign-in that came back with ?error=<code> says: an address of another account, or anything else */
const errorOfReturn = (): Note | null => {
  const code = new URLSearchParams(window.location.search).get("error");
  if (!code) return null;
  return note(/account[_ ]not[_ ]linked/i.test(code) ? "login.notLinked" : "login.oauthFailed");
};

/** Log in: Google and the other providers, or an email address and a six-digit code (no password, no separate sign-up). Practice never needs it. */
export function Login({ onNavigate }: { onNavigate: (path: string) => void }) {
  const [config, setConfig] = useState<AuthConfig | null>(null);
  const [email, setEmail] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [code, setCode] = useState("");
  const [error, setError] = useState<Note | null>(errorOfReturn);
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(0);
  const [token, setToken] = useState<string | null>(null);
  const [tokenReset, setTokenReset] = useState(0);
  // "send" was pressed before the security check had finished: the code is asked for as soon as it has
  const [waiting, setWaiting] = useState(false);
  const codeInput = useRef<HTMLInputElement>(null);
  // forgets a departure to a provider's page that is still being waited for
  const stay = useRef<(() => void) | null>(null);
  useEffect(() => () => stay.current?.(), []);
  // results the server has not taken yet are lost when a guest logs in (signing in closes the active lesson): say so before it happens
  const [lost, setLost] = useState<{ count: number; go: () => Promise<void> } | null>(null);
  const guarded = async (go: () => Promise<void>, anyway = false) => {
    if (!anyway) {
      setBusy(true);
      setError(null);
      await flushPending().catch(() => undefined);
      if (unsavedCount() > 0) {
        setBusy(false);
        setLost({ count: unsavedCount(), go });
        return;
      }
    }
    setLost(null);
    await go();
  };

  // the ways to sign in could not be read: "Try again" asks once more (the message of a failed provider sign-in is left alone on mount)
  const [unavailable, setUnavailable] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    api.fetchAuthConfig().then(setConfig).catch(() => { setUnavailable(true); setError(note("login.unavailable")); });
  }, [attempt]);
  // the resend timer
  useEffect(() => {
    if (wait <= 0) return;
    const t = window.setTimeout(() => setWait((w) => w - 1), 1000);
    return () => window.clearTimeout(t);
  }, [wait]);
  useEffect(() => {
    if (step === "code") codeInput.current?.focus();
  }, [step]);

  const needsCheck = Boolean(config?.turnstileSiteKey);
  // a server from before `providers` says only whether Google is on
  const providers: SocialProvider[] = config?.providers ?? (config?.google ? ["google"] : []);
  const cleanEmail = email.trim();

  const sendCode = async () => {
    if (!EMAIL_PATTERN.test(cleanEmail)) { setError(note("login.invalidEmail")); return; }
    setBusy(true);
    setError(null);
    if (needsCheck && !token) { setWaiting(true); return; }
    setWaiting(false);
    try {
      await api.sendSignInCode(cleanEmail, token ?? undefined);
      setStep("code");
      setCode("");
      setWait(RESEND_SECONDS);
    } catch (e) {
      setError(errorNote(e));
    } finally {
      setBusy(false);
      setToken(null);
      setTokenReset((n) => n + 1);
    }
  };

  useEffect(() => {
    if (waiting && token) void sendCode();
    // sendCode is the one of this render, which holds the token that just arrived
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting, token]);
  useEffect(() => {
    if (!waiting) return;
    const t = window.setTimeout(() => { setWaiting(false); setBusy(false); setError(note("login.waitCheck")); }, CHECK_WAIT_MS);
    return () => window.clearTimeout(t);
  }, [waiting]);

  const verify = () => {
    if (!/^\d{6}$/.test(code)) { setError(note("login.sixDigits")); return Promise.resolve(); }
    return guarded(doVerify);
  };
  const doVerify = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.signInWithCode(cleanEmail, code);
      api.announceAuth();
      onNavigate("/");
    } catch (e) {
      setError(errorNote(e));
      setBusy(false);
    }
  };

  const social = (provider: SocialProvider) => guarded(() => doSocial(provider));
  const doSocial = async (provider: SocialProvider) => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.startSocialSignIn(provider);
      stay.current?.();
      stay.current = leaveSite(r.url, () => setBusy(false));
    } catch (e) {
      setError(errorNote(e));
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="login-h" className="settings-page login-page ym-hide-content">
      <h2 id="login-h">{t("common.logIn")}</h2>
      <div className="card settings-card">
        <p className="muted small">{t("login.intro")}</p>
        {error && (
          <p role="alert" className="notice notice-warning small" data-testid="login-error">
            {error.text()}
            {unavailable && (
              <>{" "}<button type="button" className="btn" onClick={() => { setUnavailable(false); setError(null); setAttempt((n) => n + 1); }}>{t("common.tryAgain")}</button></>
            )}
          </p>
        )}
        {lost && (
          <p role="alert" className="notice notice-warning small" data-testid="login-unsaved">
            <b>{t("login.lost", { count: lost.count })}</b> {t("login.notTaken", { count: lost.count })}{" "}
            <button type="button" className="btn" onClick={() => void guarded(lost.go)} disabled={busy}>{t("login.retry")}</button>{" "}
            <button type="button" className="btn" onClick={() => void guarded(lost.go, true)} disabled={busy} data-testid="login-anyway">{t("login.anyway")}</button>
          </p>
        )}
        {step === "email" ? (
          <form onSubmit={(e) => { e.preventDefault(); void sendCode(); }} className="login-form">
            <label>
              {t("login.email")}
              <span className="login-field">
                <i className="pi pi-mail" aria-hidden="true" />
                <input className="ym-disable-keys" type="email" autoComplete="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={254} required data-testid="login-email" />
              </span>
            </label>
            {config?.turnstileSiteKey && <TurnstileBox siteKey={config.turnstileSiteKey} onToken={setToken} resetKey={tokenReset} />}
            <p>
              <button type="submit" className="btn btn-primary login-wide" disabled={busy || !config} data-testid="login-send">
                <i className="pi pi-send" aria-hidden="true" /> {waiting ? t("login.checking") : t("login.sendCode")}
              </button>
            </p>
            <p className="muted small">{t("login.codeNote")}</p>
          </form>
        ) : (
          <form onSubmit={(e) => { e.preventDefault(); void verify(); }} className="login-form">
            <p className="small">{import.meta.env.DEV ? <Trans i18nKey="login.devSink" components={{ code: <code /> }} /> : <Trans i18nKey="login.sentTo" values={{ email: cleanEmail }} components={{ b: <b /> }} />}</p>
            <label>
              {t("login.code")}
              <span className="login-field">
                <i className="pi pi-key" aria-hidden="true" />
                <input ref={codeInput} className="ym-disable-keys" type="text" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} data-testid="login-code" />
              </span>
            </label>
            <p>
              <button type="submit" className="btn btn-primary" disabled={busy || code.length !== 6} data-testid="login-verify"><i className="pi pi-sign-in" aria-hidden="true" /> {t("common.logIn")}</button>{" "}
              <button type="button" className="btn" onClick={() => void sendCode()} disabled={busy || wait > 0 || (needsCheck && !token)} data-testid="login-resend">
                {wait > 0 ? t("login.sendAgainIn", { seconds: wait }) : t("login.sendNew")}
              </button>
            </p>
            {config?.turnstileSiteKey && <TurnstileBox siteKey={config.turnstileSiteKey} onToken={setToken} resetKey={tokenReset} />}
            <p><button type="button" className="link small" onClick={() => { setStep("email"); setError(null); }}><i className="pi pi-arrow-left" aria-hidden="true" /> {t("login.differentEmail")}</button></p>
          </form>
        )}
        {step === "email" && providers.length > 0 && (
          <>
            <p className="login-or"><span>{t("login.or")}</span></p>
            <div className="login-providers">
              {providers.map((p) => (
                <button key={p} type="button" className={`btn login-provider login-${p}`} onClick={() => void social(p)} disabled={busy}
                  aria-label={t("login.continueWith", { provider: PROVIDERS[p].name })} data-testid={`login-${p}`}>
                  <i className={`pi ${PROVIDERS[p].icon}`} aria-hidden="true" /> {PROVIDERS[p].name}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
