import { useTranslation } from "react-i18next";
import { LANGUAGES, setLanguage } from "../i18n";
import { Flag } from "./Flag";
import { HOME_PATHS, isHomePath } from "../seo/site";
import { blogPath, parseBlogPath } from "../pages/Blog";

/** on the home page the address follows the language, so what is bookmarked or shared opens the same one */
function choose(code: keyof typeof HOME_PATHS): void {
  setLanguage(code);
  const blog = parseBlogPath(window.location.pathname);
  if (blog) { window.location.assign(blogPath(code, blog.slug)); return; }
  if (isHomePath(window.location.pathname)) window.history.replaceState(null, "", HOME_PATHS[code] + window.location.search);
}

/** Compact native language selector next to the main menu. */
export function LanguageSwitcher() {
  const { t, i18n } = useTranslation();
  const selected = LANGUAGES.find((language) => language.code === i18n.language) ?? LANGUAGES[0];
  return (
    <div className="lang-switch">
      <span className="lang-switch-flag" aria-hidden="true"><Flag code={selected.flag} decorative /></span>
      <select aria-label={t("language.label")} value={selected.code} onChange={(event) => choose(event.target.value as keyof typeof HOME_PATHS)} data-testid="language-select">
        {LANGUAGES.map((language) => <option key={language.code} value={language.code} lang={language.code}>{language.name}</option>)}
      </select>
    </div>
  );
}
