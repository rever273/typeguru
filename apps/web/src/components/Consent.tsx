import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { analyticsAvailable, ASK_EVENT, choose, loadAnalytics, readChoice, type Choice } from "../analytics";

/** the question about visit statistics: asked once, changed any time from the footer; saying nothing means no */
export function Consent({ onNavigate }: { onNavigate: (path: string) => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(() => analyticsAvailable() && readChoice() === null);
  useEffect(() => {
    loadAnalytics();
    const ask = () => setOpen(true);
    window.addEventListener(ASK_EVENT, ask);
    return () => window.removeEventListener(ASK_EVENT, ask);
  }, []);
  if (!open) return null;
  const answer = (choice: Choice) => () => {
    setOpen(false);
    choose(choice);
  };
  return (
    <div className="consent card" role="region" aria-label={t("footer.analytics")} data-testid="consent">
      <p>
        {t("consent.text")}{" "}
        <a href="/privacy" onClick={(e) => { e.preventDefault(); onNavigate("/privacy"); }}>{t("consent.more")}</a>
      </p>
      <div className="consent-actions">
        <button type="button" className="btn" onClick={answer("denied")} data-testid="consent-decline">{t("consent.decline")}</button>
        <button type="button" className="btn btn-primary" onClick={answer("granted")} data-testid="consent-accept">{t("consent.accept")}</button>
      </div>
    </div>
  );
}
