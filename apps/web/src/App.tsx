import { Suspense, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LanguageSwitcher } from './components/LanguageSwitcher';
import './i18n';
import { AccountBar } from './components/AccountBar';
import { useTheme } from './components/useTheme';
import { WorldAbout } from './world/WorldAbout';
import { XpBadge } from './components/XpBadge';
import { About } from './components/About';
import { SearchPageInfo } from './components/SearchPageInfo';
import { Consent } from './components/Consent';
import { Toasts } from './components/Toasts';
import { analyticsAvailable, ASK_EVENT, trackPage } from './analytics';
import { HOME_PATHS, isHomePath, PLAIN_PAGES, type SiteLanguage } from './seo/site';
import { SITE_NAME, SITE_VERSION, SOURCE_URL } from './config';
import './queue/queueRuntime';
import { SharedSettingsNotice } from './components/SharedSettingsNotice';
import { Practice } from './pages/Practice';
import { blogIndex, blogPath, hasBlog, parseBlogPath } from './blog/blogIndex';
import { loadBlogLanguage } from './blog/content';
import { lazyPage } from './lazyPage';

// Practice is the first page of most visits and comes with the app; every other page is its own file, fetched when it is opened
// (main.tsx fetches the one at the arrival address before the first render). TypeWorld (D126) brings Three.js.
const WorldPage = lazyPage(() => import('./world/WorldPage').then((m) => m.WorldPage));
const TypingTest = lazyPage(() => import('./pages/TypingTest').then((m) => m.TypingTest));
const Statistics = lazyPage(() => import('./pages/Statistics').then((m) => m.Statistics));
const Top = lazyPage(() => import('./pages/Top').then((m) => m.Top));
const Chat = lazyPage(() => import('./pages/Chat').then((m) => m.Chat));
const Settings = lazyPage(() => import('./pages/Settings').then((m) => m.Settings));
const Login = lazyPage(() => import('./pages/Login').then((m) => m.Login));
const Licenses = lazyPage(() => import('./pages/Licenses').then((m) => m.Licenses));
const Privacy = lazyPage(() => import('./pages/Legal').then((m) => m.Privacy));
const Terms = lazyPage(() => import('./pages/Legal').then((m) => m.Terms));
const Blog = lazyPage(() => import('./pages/Blog').then((m) => m.Blog));

type Page =
    | 'practice'
    | 'test'
    | 'world'
    | 'stats'
    | 'top'
    | 'chat'
    | 'settings'
    | 'login'
    | 'licenses'
    | 'privacy'
    | 'terms'
    | 'blog'
    | 'notfound';

/** the main menu: more items (Top, Chat, Log in) are added here later without changing the layout */
const NAV: Array<{ id: Page; label: string; icon: string; path: string }> = [
    { id: 'practice', label: 'nav.practice', icon: 'pi-play-circle', path: '/' },
    { id: 'test', label: 'nav.test', icon: 'pi-stopwatch', path: '/test' },
    { id: 'world', label: 'nav.world', icon: 'pi-globe', path: '/world' },
    { id: 'stats', label: 'nav.stats', icon: 'pi-chart-line', path: '/stats' },
    { id: 'top', label: 'nav.top', icon: 'pi-trophy', path: '/top' },
    { id: 'chat', label: 'nav.chat', icon: 'pi-comments', path: '/chat' },
    { id: 'settings', label: 'nav.settings', icon: 'pi-cog', path: '/settings' },
];
const PAGE_PATHS: Array<{ id: Page; path: string }> = [
    ...NAV,
    { id: 'login', path: '/login' },
    { id: 'licenses', path: '/licenses' },
    { id: 'privacy', path: '/privacy' },
    { id: 'terms', path: '/terms' },
];

/** every page has its own address, so a reload or a bookmark opens the same page; an unknown address says so */
const pageAtPath = (pathname: string): Page =>
    isHomePath(pathname)
        ? 'practice'
        : parseBlogPath(pathname)
          ? 'blog'
          : (PAGE_PATHS.find((p) => p.path === pathname.replace(/(.)\/+$/, '$1'))?.id ?? 'notfound');

const PAGE_FILES: Partial<Record<Page, { preload: () => Promise<void> }>> = {
    test: TypingTest,
    world: WorldPage,
    stats: Statistics,
    top: Top,
    chat: Chat,
    settings: Settings,
    login: Login,
    licenses: Licenses,
    privacy: Privacy,
    terms: Terms,
    blog: Blog,
};
/** whether the first render waits for the page's file: every page but the world, whose file is large */
export const pageWorthWaiting = (pathname: string): boolean => pageAtPath(pathname.split(/[?#]/)[0]!) !== 'world';
/** fetches the file of the page at this address (nothing for Practice and unknown addresses) */
export const preloadPage = (pathname: string): Promise<void> => {
    const path = pathname.split(/[?#]/)[0]!;
    const page = pageAtPath(path);
    // a blog page also needs its language's articles
    const blog = page === 'blog' ? parseBlogPath(path) : null;
    return Promise.all([PAGE_FILES[page]?.preload(), blog && loadBlogLanguage(blog.lang)]).then(() => undefined);
};

export function App() {
    const { t, i18n } = useTranslation();
    const [theme] = useTheme();
    const home = HOME_PATHS[i18n.language as SiteLanguage] ?? '/';
    const [page, setPage] = useState<Page>(() => pageAtPath(window.location.pathname));
    // the address itself: one blog article to the next stays on the 'blog' page and still has to render again
    const [pathname, setPathname] = useState(window.location.pathname);
    const go = (path: string) => {
        // a path may carry a query (the world opened at a place: /world?x=..&z=..); the page is chosen by its path alone
        const target = path.split(/[?#]/)[0]!;
        setPage(pageAtPath(target));
        setPathname(target);
        if (window.location.pathname + window.location.search !== path) window.history.pushState(null, '', path);
        window.scrollTo(0, 0);
    };
    // the Back and Forward buttons of the browser move between pages
    useEffect(() => {
        const onPop = () => {
            setPage(pageAtPath(window.location.pathname));
            setPathname(window.location.pathname);
        };
        window.addEventListener('popstate', onPop);
        return () => window.removeEventListener('popstate', onPop);
    }, []);
    useEffect(() => trackPage(), [page]);
    // an unknown address is answered with the app (status 200): tell search engines not to keep it
    useEffect(() => {
        if (page !== 'notfound') return;
        const meta = document.head.appendChild(Object.assign(document.createElement('meta'), { name: 'robots', content: 'noindex' }));
        return () => meta.remove();
    }, [page]);
    // the legal pages keep their own titles (the ones written into their built files)
    useEffect(() => {
        const selected = parseBlogPath(pathname);
        const text = selected ? blogIndex?.[selected.lang] : undefined;
        const article = selected && text?.articles.find((item) => item.slug === selected.slug);
        document.title = selected
            ? `${article?.title ?? text?.title} | TypeGuru`
            : (PLAIN_PAGES.find((p) => p.path === `/${page}`)?.title ?? t('meta.title'));
        if (selected) {
            document.documentElement.lang = selected.lang === 'zh' ? 'zh-CN' : selected.lang;
            document.querySelector('meta[name="description"]')?.setAttribute('content', article?.description ?? text?.intro ?? '');
        }
    }, [page, pathname, t, i18n.language]);
    const link = (path: string) => (e: React.MouseEvent) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        go(path);
    };
    return (
        <div className="app">
            {/* one sticky row (D136): logos, the main menu, then level, language and account */}
            <header className="topbar">
                <div className="topbar-inner">
                    <a className="brand" href={home} onClick={link(home)} aria-label={t('nav.home', { site: SITE_NAME })}>
                        <img className="brand-mark" src="/brand/logo-mark.svg" alt="" />
                        <img
                            className="brand-wordmark"
                            src={theme === 'light' ? '/brand/logo-text-light.svg' : '/brand/logo-text.svg'}
                            alt="TypeGuru"
                            width={216}
                            height={48}
                        />
                    </a>
                    <nav aria-label={t('nav.main')}>
                        <div className="tab-group">
                            {NAV.map((p) => ({ ...p, path: p.id === 'practice' ? home : p.path })).map((p) => (
                                <a
                                    key={p.id}
                                    href={p.path}
                                    className={`tab${page === p.id ? ' tab-on' : ''}`}
                                    aria-current={page === p.id ? 'page' : undefined}
                                    onClick={link(p.path)}
                                    onPointerEnter={() => void preloadPage(p.path).catch(() => undefined)}
                                    onFocus={() => void preloadPage(p.path).catch(() => undefined)}
                                    title={t(p.label)}
                                >
                                    <i className={`pi ${p.icon}`} aria-hidden="true" />
                                    <span className="tab-label">{t(p.label)}</span>
                                </a>
                            ))}
                        </div>
                    </nav>
                    <div className="topbar-side">
                        <XpBadge onNavigate={go} />
                        <AccountBar onNavigate={go} />
                        <LanguageSwitcher />
                    </div>
                </div>
            </header>
            <main className={`shell${page === 'world' ? ' shell-wide' : ''}`}>
                <Suspense fallback={<p className="muted page-loading">{t('common.loading')}</p>}>
                {(page === 'practice' || page === 'test') && <SharedSettingsNotice />}
                {page === 'practice' ? (
                    <Practice onNavigate={go} />
                ) : page === 'test' ? (
                    <TypingTest onNavigate={go} />
                ) : page === 'world' ? (
                    <>
                        {/* the place of the world is kept while its file arrives, so nothing below it jumps */}
                        <Suspense fallback={<div className="world-pending" role="status">{t('common.loading')}</div>}>
                            <WorldPage onNavigate={go} />
                        </Suspense>
                        <WorldAbout onNavigate={go} />
                    </>
                ) : page === 'stats' ? (
                    <Statistics onNavigate={go} />
                ) : page === 'top' ? (
                    <Top onNavigate={go} />
                ) : page === 'chat' ? (
                    <Chat onNavigate={go} />
                ) : page === 'settings' ? (
                    <Settings onNavigate={go} />
                ) : page === 'login' ? (
                    <Login onNavigate={go} />
                ) : page === 'licenses' ? (
                    <Licenses />
                ) : page === 'privacy' ? (
                    <Privacy />
                ) : page === 'blog' ? (
                    <Blog {...parseBlogPath(pathname)!} onNavigate={go} />
                ) : page === 'terms' ? (
                    <Terms />
                ) : (
                    <section className="not-found" data-testid="not-found">
                        <div className="not-found-keys" aria-hidden="true">
                            <span>4</span>
                            <span>0</span>
                            <span>4</span>
                        </div>
                        <h2>{t('notFound.title')}</h2>
                        <p className="muted">{t('notFound.text')}</p>
                        <p>
                            <a className="btn btn-primary" href={home} onClick={link(home)}>
                                {t('notFound.back')}
                            </a>
                        </p>
                    </section>
                )}
                </Suspense>
            </main>
            <footer className="site-footer">
                {/* what the page is, for a person who arrives from a search: closed at the left of the footer, so the lesson fits the screen */}
                {page === 'practice' ? (
                    <About />
                ) : page === 'test' ? (
                    <SearchPageInfo title={t('test.title')} description={t('test.about')} linkText={t('nav.practice')} />
                ) : null}
                <div className="footer-links">
                    <span>
                        © {new Date().getFullYear()} {SITE_NAME} <small>{SITE_VERSION}</small>
                    </span>
                    {hasBlog && (
                        <a href={blogPath((blogIndex?.[i18n.language as SiteLanguage] ? i18n.language : 'en') as SiteLanguage)}>{t('footer.blog')}</a>
                    )}
                    <a href="/licenses" onClick={link('/licenses')}>
                        {t('footer.licences')}
                    </a>
                    <a href="/privacy" onClick={link('/privacy')}>
                        {t('footer.privacy')}
                    </a>
                    <a href="/terms" onClick={link('/terms')}>
                        {t('footer.terms')}
                    </a>
                    {analyticsAvailable() && (
                        <button type="button" className="footer-button" onClick={() => window.dispatchEvent(new Event(ASK_EVENT))}>
                            {t('footer.analytics')}
                        </button>
                    )}
                    <span className="footer-social">
                        <a href="https://t.me/typing_trainer" target="_blank" rel="noreferrer noopener" aria-label="Telegram" title="Telegram">
                            <i className="pi pi-telegram" aria-hidden="true" />
                        </a>
                        <a
                            href={SOURCE_URL}
                            target="_blank"
                            rel="noreferrer noopener"
                            aria-label={`GitHub — ${t('footer.source')}`}
                            title={`GitHub — ${t('footer.source')}`}
                        >
                            <i className="pi pi-github" aria-hidden="true" />
                        </a>
                    </span>
                </div>
            </footer>
            <Consent onNavigate={go} />
            <Toasts onNavigate={go} />
        </div>
    );
}
