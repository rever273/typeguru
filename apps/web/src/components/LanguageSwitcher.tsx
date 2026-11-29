import { useTranslation } from "react-i18next";
import { LANGUAGES, setLanguage } from "../i18n";
import { Flag } from "./Flag";

/** the interface language, one flag per language, next to the main menu */
export function LanguageSwitcher() {
  const { t, i18n } = useTranslation();
  return (
    <div className="tab-group lang-switch" role="group" aria-label={t("language.label")}>
      {LANGUAGES.map((l) => (
        <button key={l.code} type="button" lang={l.code} className={`tab lang-btn${i18n.language === l.code ? " tab-on" : ""}`} aria-pressed={i18n.language === l.code} aria-label={l.name} title={l.name} onClick={() => setLanguage(l.code)} data-testid={`lang-${l.code}`}>
          <Flag code={l.flag} decorative />
        </button>
      ))}
    </div>
  );
}
