import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ASK_EVENT, choose, loadAnalytics, readChoice, type Choice } from "../analytics";
import { captureLanding, forgetAttribution } from "../attribution";

/** loads the visit statistics; the footer button opens the switch that turns them off or on again */
export function Consent({ onNavigate }: { onNavigate: (path: string) => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  useEffect(() => {
    loadAnalytics();
    void captureLanding();
    const ask = () => setOpen(true);
    window.addEventListener(ASK_EVENT, ask);
    return () => window.removeEventListener(ASK_EVENT, ask);
  }, []);
  if (!open) return null;
  const answer = (choice: Choice) => () => {
    setOpen(false);
    // where the visitor came from follows the same choice: kept and sent while allowed, deleted (here and on the server) when turned off
    if (choice === "denied") void forgetAttribution().finally(() => choose(choice));
    else {
      choose(choice);
      void captureLanding();
    }
  };
  return (
    <div className="consent card" role="region" aria-label={t("footer.analytics")} data-testid="consent">
      <p>
        {t("consent.text")} <strong data-testid="consent-state">{t(readChoice() === "denied" ? "consent.off" : "consent.on")}</strong>{" "}
        <a href="/privacy" onClick={(e) => { e.preventDefault(); onNavigate("/privacy"); }}>{t("consent.more")}</a>
      </p>
      <div className="consent-actions">
        <button type="button" className="btn" onClick={answer("denied")} data-testid="consent-decline">{t("consent.decline")}</button>
        <button type="button" className="btn btn-primary" onClick={answer("granted")} data-testid="consent-accept">{t("consent.accept")}</button>
      </div>
    </div>
  );
}
