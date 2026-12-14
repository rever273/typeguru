import { useTranslation } from 'react-i18next';

const IDEAS = [
    ['castle', 'pi-castle'],
    ['city', 'pi-city'],
    ['pyramid', 'pi-pyramid'],
    ['volcano', 'pi-volcano'],
    ['space', 'pi-planet'],
    ['nature', 'pi-tree'],
    ['harbor', 'pi-anchor'],
    ['winter', 'pi-snowflake'],
] as const;
const HOW = [
    ['points', 'pi-bolt'],
    ['account', 'pi-user'],
    ['build', 'pi-blocks'],
] as const;
const RULES = [
    ['land', 'pi-terrain'],
    ['support', 'pi-arrow-up'],
    ['flat', 'pi-minus'],
    ['decor', 'pi-image'],
    ['remove', 'pi-pickaxe'],
] as const;

/** what TypeWorld is, what to build in it and its rules: the description under the world (and the text a search engine reads) */
export function WorldAbout({ onNavigate }: { onNavigate: (path: string) => void }) {
    const { t } = useTranslation();
    return (
        <details className="card about world-about" data-testid="search-page-info">
            <summary>
                <i className="pi pi-info-circle" aria-hidden="true" />
                <h1>{t('world.about.title')}</h1>
                <i className="pi pi-chevron-down about-chevron" aria-hidden="true" />
            </summary>
            <p className="about-intro">{t('world.about.lead')}</p>
            <p className="about-intro">{t('world.about.goal')}</p>
            <h2>
                <i className="pi pi-sparkles" aria-hidden="true" />
                {t('world.about.ideasTitle')}
            </h2>
            <ul className="world-about-ideas">
                {IDEAS.map(([k, icon]) => (
                    <li key={k}>
                        <i className={`pi ${icon}`} aria-hidden="true" /> {t(`world.about.ideas.${k}`)}
                    </li>
                ))}
            </ul>
            <div className="about-columns">
                <section>
                    <h2>
                        <i className="pi pi-compass" aria-hidden="true" />
                        {t('world.about.howTitle')}
                    </h2>
                    <ul className="about-features">
                        {HOW.map(([k, icon]) => (
                            <li key={k}>
                                <i className={`pi ${icon}`} aria-hidden="true" />
                                <span>{t(`world.about.how.${k}`)}</span>
                            </li>
                        ))}
                    </ul>
                </section>
                <section>
                    <h2>
                        <i className="pi pi-list-check" aria-hidden="true" />
                        {t('world.about.rulesTitle')}
                    </h2>
                    <ul className="about-features">
                        {RULES.map(([k, icon]) => (
                            <li key={k}>
                                <i className={`pi ${icon}`} aria-hidden="true" />
                                <span>{t(`world.about.rules.${k}`)}</span>
                            </li>
                        ))}
                    </ul>
                </section>
            </div>
            <p className="about-intro">{t('world.about.keywords')}</p>
            <p>
                <a
                    href="/"
                    onClick={(e) => {
                        e.preventDefault();
                        onNavigate('/');
                    }}
                >
                    {t('nav.practice')}
                </a>
            </p>
        </details>
    );
}
