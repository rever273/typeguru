/** The footer of every page: what the page is, the version, the legal pages and the links to the community and the source. */
import { useTranslation } from 'react-i18next';
import { About } from './About';
import { SearchPageInfo } from './SearchPageInfo';
import { analyticsAvailable, ASK_EVENT } from '../analytics';
import type { SiteLanguage } from '../seo/site';
import { SITE_NAME, SITE_VERSION, SOURCE_URL } from '../config';
import { blogIndex, blogPath, hasBlog } from '../blog/blogIndex';

export function SiteFooter({ page, link }: { page: string; link: (path: string) => (e: React.MouseEvent) => void }) {
    const { t, i18n } = useTranslation();
    return (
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
                    <a
                        className="footer-author"
                        href="https://t.me/stasosoff1984"
                        target="_blank"
                        rel="noreferrer noopener"
                        aria-label="Roman, Telegram: @stasosoff1984"
                        title="Telegram: @stasosoff1984"
                    >
                        <i className="pi pi-telegram" aria-hidden="true" /> Roman
                    </a>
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
    );
}
