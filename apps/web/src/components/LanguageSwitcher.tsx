import { useTranslation } from 'react-i18next';
import { LANGUAGES, setLanguage } from '../i18n';
import { Flag } from './Flag';
import { HOME_PATHS, isHomePath } from '../seo/site';
import { blogPath, parseBlogPath } from '../blog/blogIndex';
import { usePopover } from './usePopover';

/** on the home page the address follows the language, so what is bookmarked or shared opens the same one */
function choose(code: keyof typeof HOME_PATHS): void {
    setLanguage(code);
    const blog = parseBlogPath(window.location.pathname);
    if (blog) {
        const destination = blogPath(code, blog.slug);
        // a language without this article goes to its list of articles, one without a blog to its home page
        window.location.assign([destination, blogPath(code)].find((path) => parseBlogPath(path)) ?? HOME_PATHS[code]);
        return;
    }
    if (isHomePath(window.location.pathname)) window.history.replaceState(null, '', HOME_PATHS[code] + window.location.search);
}

/** The interface language in the header: the current flag and an arrow; the menu lists every language with its flag and name. */
export function LanguageSwitcher() {
    const { t, i18n } = useTranslation();
    const { open, setOpen, toggle, root } = usePopover();
    const selected = LANGUAGES.find((language) => language.code === i18n.language) ?? LANGUAGES[0];
    return (
        <div className="lang-switch hdr-menu" ref={root}>
            <button
                type="button"
                className="hdr-button"
                aria-haspopup="menu"
                aria-expanded={open}
                aria-label={`${t('language.label')}: ${selected.name}`}
                title={t('language.label')}
                onClick={toggle}
                data-testid="language-select"
            >
                <Flag code={selected.flag} decorative />
                <i className="pi pi-chevron-down hdr-caret" aria-hidden="true" />
            </button>
            {open && (
                <ul className="hdr-dropdown" role="menu" aria-label={t('language.label')}>
                    {LANGUAGES.map((language) => (
                        <li key={language.code} role="none">
                            <button
                                type="button"
                                role="menuitemradio"
                                aria-checked={language.code === selected.code}
                                lang={language.code}
                                className={language.code === selected.code ? 'on' : undefined}
                                onClick={() => {
                                    setOpen(false);
                                    choose(language.code);
                                }}
                                data-testid={`language-${language.code}`}
                            >
                                <Flag code={language.flag} decorative /> {language.name}
                                {language.code === selected.code && <i className="pi pi-check" aria-hidden="true" />}
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}
