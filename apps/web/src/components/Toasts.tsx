import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { currentLocale } from "../i18n";
import { AVERAGE_TYPIST_WPM, onCheer, toastQueue, type Cheer } from "./cheers";
import { fmtSpeed, useSpeedUnit } from "./KeyMeters";
import { markHomeToast } from "./worldInvites";
import { homeCheer } from "./WorldInvite";
import { LetterMonuments } from "./LetterMonument";

/** the home offer on screen for this long has been seen */
const OFFER_SEEN_MS = 1500;

/** the encouragement in the corner: it never takes the focus, so typing goes on; a click puts one away */
export function Toasts({ onNavigate }: { onNavigate: (path: string) => void }) {
  const { t } = useTranslation();
  const [item, setItem] = useState<Cheer | null>(null);
  const dismiss = useRef<(c: Cheer) => void>(() => {});
  const drop = (c: Cheer) => dismiss.current(c);
  useEffect(() => {
    const timers: number[] = [];
    const queue = toastQueue<Cheer>(setItem, (run, ms) => timers.push(window.setTimeout(run, ms)));
    dismiss.current = queue.dismiss;
    const off = onCheer(queue.offer);
    // a character, not Enter or a shortcut: the next lesson has begun
    const typing = (e: KeyboardEvent) => { if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) queue.typing(); };
    window.addEventListener("keydown", typing, true);
    if (import.meta.env.DEV && new URLSearchParams(location.search).get("goalPreview") === "home-toast") {
      timers.push(window.setTimeout(() => queue.offer(homeCheer(true, true)), 600));
    }
    return () => {
      off();
      window.removeEventListener("keydown", typing, true);
      for (const timer of timers) window.clearTimeout(timer);
      setItem(null);
    };
  }, []);
  const offer = item?.homeOffer ? item : undefined;
  useEffect(() => {
    if (!offer) return;
    // offered once, so it counts only when there was time to see it (a click on it counts at once, below)
    const seen = offer.homeOffer?.preview ? undefined : window.setTimeout(markHomeToast, OFFER_SEEN_MS);
    const hide = () => drop(offer);
    const events = ["keydown", "beforeinput", "visibilitychange", "popstate", "tg:auth"];
    for (const event of events) window.addEventListener(event, hide, true);
    return () => {
      window.clearTimeout(seen);
      for (const event of events) window.removeEventListener(event, hide, true);
    };
  }, [offer]);
  const putAway = (c: Cheer) => {
    if (!c.homeOffer?.preview) markHomeToast();
    drop(c);
  };
  const [unit] = useSpeedUnit();
  // a speed (sent in WPM) is written in the chosen unit
  const values = (v: Cheer["values"]) => ({
    ...Object.fromEntries(Object.entries(v ?? {}).map(([k, x]) => [k, typeof x === "number" ? x.toLocaleString(currentLocale()) : x])),
    ...(typeof v?.wpm === "number" ? { speed: fmtSpeed(v.wpm * 5, unit) } : {}),
    average: fmtSpeed(AVERAGE_TYPIST_WPM * 5, unit),
  });
  return (
    <div className="toasts" role="status" aria-live="polite">
      {item && [item].map((c) => c.homeOffer ? (
        <div key={c.text} className="toast toast-world toast-home" data-testid="world-home-toast">
          <button type="button" className="toast-home-open" onClick={() => { putAway(c); if (c.to) onNavigate(c.to); }}>
            <img src="/brand/typeworld-cottage.webp" width="84" height="70" alt="" />
            <span>
              <strong>{t("world.hints.home")}</strong>
              <span className="toast-text">{t(c.homeOffer.guest ? "world.hints.guest" : "world.hints.open")}</span>
            </span>
          </button>
          <button type="button" className="toast-home-close" aria-label={t("world.close")} onClick={() => putAway(c)}>
            <i className="pi pi-times" aria-hidden="true" />
          </button>
        </div>
      ) : (
        <button key={c.text} type="button" tabIndex={-1} className={`toast toast-${c.kind}`} onClick={() => { drop(c); if (c.to) onNavigate(c.to); }} data-testid={`toast-${c.text}`}>
          {c.letters ? <LetterMonuments letters={c.letters.slice(0, 3)} size={64} /> : <i className={`pi ${c.icon} toast-icon`} aria-hidden="true" />}
          <span>
            <strong>{t(`cheers.${c.text}.title`, values(c.values))}</strong>
            <span className="toast-text">{t(`cheers.${c.text}.text`, values(c.values))}</span>
          </span>
        </button>
      ))}
    </div>
  );
}
