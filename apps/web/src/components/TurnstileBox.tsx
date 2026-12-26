import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";

interface TurnstileApi {
  render: (el: HTMLElement, options: Record<string, unknown>) => string;
  reset: (id?: string) => void;
  remove: (id?: string) => void;
}
declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SCRIPT = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
let loading: Promise<void> | null = null;
function loadScript(): Promise<void> {
  loading ??= new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = SCRIPT;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      loading = null;
      reject(new Error("Could not load the security check."));
    };
    document.head.appendChild(s);
  });
  return loading;
}

/**
 * The Cloudflare Turnstile check (managed mode, visible only when it needs the person). `onToken` gets a one-time token, or null when it
 * expired or failed; `resetKey` changes to ask for a fresh token (a token works once).
 */
export function TurnstileBox({ siteKey, onToken, resetKey }: { siteKey: string; onToken: (token: string | null) => void; resetKey: number }) {
  const host = useRef<HTMLDivElement>(null);
  const id = useRef<string | undefined>(undefined);
  const cb = useRef(onToken);
  const language = useTranslation().i18n.language;
  cb.current = onToken;

  useEffect(() => {
    let off = false;
    loadScript()
      .then(() => {
        if (off || !host.current || !window.turnstile) return;
        id.current = window.turnstile.render(host.current, {
          sitekey: siteKey,
          appearance: "interaction-only",
          language: { zh: "zh-cn", pt: "pt-br" }[language] ?? language,
          callback: (t: string) => cb.current(t),
          "expired-callback": () => cb.current(null),
          "error-callback": () => cb.current(null),
        });
      })
      .catch(() => cb.current(null));
    return () => {
      off = true;
      if (id.current) window.turnstile?.remove(id.current);
      id.current = undefined;
    };
  }, [siteKey, language]);

  useEffect(() => {
    if (resetKey > 0 && id.current) {
      cb.current(null);
      window.turnstile?.reset(id.current);
    }
  }, [resetKey]);

  return <div ref={host} className="turnstile-box" data-testid="turnstile" />;
}
