import { useTranslation } from "react-i18next";
import { FAQ, FEATURES, HOW } from "../seo/site";

/** what the trainer is and how it works, under the practice: for a person who arrives from a search. The build writes the same text into the page. */
export function About() {
  const { t } = useTranslation();
  return (
    <section className="card about" aria-labelledby="about-h" data-testid="about">
      <h1 id="about-h">{t("about.title")}</h1>
      <p>{t("about.intro")}</p>
      <h2>{t("about.howTitle")}</h2>
      <ol>{HOW.map((k) => <li key={k}>{t(`about.${k}`)}</li>)}</ol>
      <h2>{t("about.featuresTitle")}</h2>
      <ul>{FEATURES.map((k) => <li key={k}>{t(`about.${k}`)}</li>)}</ul>
      <h2>{t("about.faqTitle")}</h2>
      {FAQ.map(([q, a]) => (
        <div key={q}>
          <h3>{t(`about.${q}`)}</h3>
          <p>{t(`about.${a}`)}</p>
        </div>
      ))}
    </section>
  );
}
