import { useTranslation } from "react-i18next";
import { LANGUAGES, setLanguage } from "../i18n";
import { Flag } from "./Flag";
import { HOME_PATHS, isHomePath } from "../seo/site";

/** on the home page the address follows the language, so what is bookmarked or shared opens the same one */
function choose(code: keyof typeof HOME_PATHS): void {
  setLanguage(code);
  if (isHomePath(window.location.pathname)) window.history.replaceState(null, "", HOME_PATHS[code] + window.location.search);
}

/** the interface language, one flag per language, next to the main menu */
export function LanguageSwitcher() {
  const { t, i18n } = useTranslation();
  return (
    <div className="tab-group lang-switch" role="group" aria-label={t("language.label")}>
      {LANGUAGES.map((l) => (
        <button key={l.code} type="button" lang={l.code} className={`tab lang-btn${i18n.language === l.code ? " tab-on" : ""}`} aria-pressed={i18n.language === l.code} aria-label={l.name} title={l.name} onClick={() => choose(l.code)} data-testid={`lang-${l.code}`}>
          <Flag code={l.flag} decorative />
        </button>
      ))}
    </div>
  );
}
