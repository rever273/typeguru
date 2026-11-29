import { useTranslation } from "react-i18next";
import { FAQ, FEATURE_ICONS, FEATURES, HOW } from "../seo/site";

const Icon = ({ name }: { name: string }) => <i className={`pi ${name}`} aria-hidden="true" />;

/**
 * What the trainer is and how it works, under the practice and closed until asked for: for a person who arrives from a search. The build
 * writes the same markup into the page, so a search engine reads the whole text.
 */
export function About() {
  const { t } = useTranslation();
  return (
    <details className="card about" data-testid="about">
      <summary>
        <Icon name="pi-info-circle" />
        <h1>{t("about.title")}</h1>
        <Icon name="pi-chevron-down about-chevron" />
      </summary>
      <p className="about-intro">{t("about.intro")}</p>
      <div className="about-columns">
        <section>
          <h2><Icon name="pi-compass" />{t("about.howTitle")}</h2>
          <ol>{HOW.map((k) => <li key={k}>{t(`about.${k}`)}</li>)}</ol>
        </section>
        <section>
          <h2><Icon name="pi-star" />{t("about.featuresTitle")}</h2>
          <ul className="about-features">{FEATURES.map((k) => <li key={k}><Icon name={FEATURE_ICONS[k]} /><span>{t(`about.${k}`)}</span></li>)}</ul>
        </section>
      </div>
      <h2><Icon name="pi-question-circle" />{t("about.faqTitle")}</h2>
      {FAQ.map(([q, a]) => (
        <details className="about-q" key={q}>
          <summary><h3>{t(`about.${q}`)}</h3><Icon name="pi-chevron-down about-chevron" /></summary>
          <p>{t(`about.${a}`)}</p>
        </details>
      ))}
    </details>
  );
}
