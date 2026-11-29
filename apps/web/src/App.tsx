import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { LanguageSwitcher } from "./components/LanguageSwitcher";
import "./i18n";
import { AccountBar } from "./components/AccountBar";
import { XpBadge } from "./components/XpBadge";
import { SITE_NAME, SOURCE_URL } from "./config";
import "./queue/queueRuntime";
import { Chat } from "./pages/Chat";
import { Licenses } from "./pages/Licenses";
import { Privacy, Terms } from "./pages/Legal";
import { Login } from "./pages/Login";
import { Practice } from "./pages/Practice";
import { Settings } from "./pages/Settings";
import { Statistics } from "./pages/Statistics";
import { Top } from "./pages/Top";

type Page = "practice" | "stats" | "top" | "chat" | "settings" | "login" | "licenses" | "privacy" | "terms" | "notfound";

/** the main menu: more items (Top, Chat, Log in) are added here later without changing the layout */
const NAV: Array<{ id: Page; label: string; icon: string; path: string }> = [
  { id: "practice", label: "nav.practice", icon: "pi-play-circle", path: "/" },
  { id: "stats", label: "nav.stats", icon: "pi-chart-line", path: "/stats" },
  { id: "top", label: "nav.top", icon: "pi-trophy", path: "/top" },
  { id: "chat", label: "nav.chat", icon: "pi-comments", path: "/chat" },
  { id: "settings", label: "nav.settings", icon: "pi-cog", path: "/settings" },
];
const PAGE_PATHS: Array<{ id: Page; path: string }> = [...NAV, { id: "login", path: "/login" }, { id: "licenses", path: "/licenses" }, { id: "privacy", path: "/privacy" }, { id: "terms", path: "/terms" }];

/** every page has its own address, so a reload or a bookmark opens the same page; an unknown address says so */
const pageAtPath = (pathname: string): Page => PAGE_PATHS.find((p) => p.path === pathname.replace(/(.)\/+$/, "$1"))?.id ?? "notfound";

export function App() {
  const { t } = useTranslation();
  const [page, setPage] = useState<Page>(() => pageAtPath(window.location.pathname));
  const go = (path: string) => {
    setPage(pageAtPath(path));
    if (window.location.pathname !== path) window.history.pushState(null, "", path);
    window.scrollTo(0, 0);
  };
  // the Back and Forward buttons of the browser move between pages
  useEffect(() => {
    const onPop = () => setPage(pageAtPath(window.location.pathname));
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  const link = (path: string) => (e: React.MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    go(path);
  };
  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar-row">
          <a className="brand" href="/" onClick={link("/")} aria-label={t("nav.home", { site: SITE_NAME })}>
            <img className="brand-mark" src="/brand/logo.webp" alt="" />
            <img className="brand-wordmark" src="/brand/logo-text.webp" alt="TypeGuru" />
          </a>
          <XpBadge />
          <div className="topbar-side">  
            <AccountBar onNavigate={go} />
          </div>
        </div>
        <nav aria-label={t("nav.main")}>
          <div className="tab-group">
            {NAV.map((p) => (
              <a key={p.id} href={p.path} className={`tab${page === p.id ? " tab-on" : ""}`} aria-current={page === p.id ? "page" : undefined} onClick={link(p.path)}>
                <i className={`pi ${p.icon}`} aria-hidden="true" />
                {t(p.label)}
              </a>
            ))}
          </div>
          <LanguageSwitcher />
        </nav>
      </header>
      <main className="shell">
        {page === "practice" ? (
          <Practice onNavigate={go} />
        ) : page === "stats" ? (
          <Statistics onNavigate={go} />
        ) : page === "top" ? (
          <Top onNavigate={go} />
        ) : page === "chat" ? (
          <Chat onNavigate={go} />
        ) : page === "settings" ? (
          <Settings onNavigate={go} />
        ) : page === "login" ? (
          <Login onNavigate={go} />
        ) : page === "licenses" ? (
          <Licenses />
        ) : page === "privacy" ? (
          <Privacy />
        ) : page === "terms" ? (
          <Terms />
        ) : (
          <section className="card" data-testid="not-found">
            <h2>{t("notFound.title")}</h2>
            <p className="muted">{t("notFound.text")}</p>
            <p><a className="btn btn-primary" href="/" onClick={link("/")}>{t("notFound.back")}</a></p>
          </section>
        )}
      </main>
      <footer className="site-footer">
        <span>© {new Date().getFullYear()} {SITE_NAME}</span>
        <a href={SOURCE_URL} target="_blank" rel="noreferrer noopener">{t("footer.source")}</a>
        <a href="/licenses" onClick={link("/licenses")}>{t("footer.licences")}</a>
        <a href="/privacy" onClick={link("/privacy")}>{t("footer.privacy")}</a>
        <a href="/terms" onClick={link("/terms")}>{t("footer.terms")}</a>
      </footer>
    </div>
  );
}
