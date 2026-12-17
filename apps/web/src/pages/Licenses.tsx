import { Trans, useTranslation } from "react-i18next";
import { SOURCE_URL, sourceFile } from "../config";

const external = (href: string) => <a href={href} target="_blank" rel="noreferrer noopener" />;

/** Licences and credits (the public version of THIRD_PARTY_NOTICES.md). */
export function Licenses() {
  const { t } = useTranslation();
  return (
    <section className="card licenses" aria-labelledby="licenses-h">
      <h2 id="licenses-h">{t("licences.title")}</h2>
      <h3>TypeGuru</h3>
      <p><Trans i18nKey="licences.typeguru" components={{ agpl: external("https://www.gnu.org/licenses/agpl-3.0.html"), repo: external(SOURCE_URL) }} /></p>
      <h3>Keybr</h3>
      <p><Trans i18nKey="licences.keybr" components={{ a: external("https://github.com/aradzie/keybr.com") }} /></p>
      <h3>xkeyboard-config</h3>
      <p><Trans i18nKey="licences.xkb" components={{ a: external("https://gitlab.freedesktop.org/xkeyboard-config/xkeyboard-config") }} /></p>
      <h3>{t("licences.wordListTitle")}</h3>
      <p>{t("licences.wordList")}</p>
      <h3>{t("licences.soundsTitle")}</h3>
      <p><Trans i18nKey="licences.sounds" components={{ a: external("https://kenney.nl/assets/interface-sounds") }} /></p>
      <h3>{t("licences.avatarsTitle")}</h3>
      <p><Trans i18nKey="licences.avatars" components={{ dicebear: external("https://www.dicebear.com"), cc: external("https://creativecommons.org/publicdomain/zero/1.0/"), flags: external("https://github.com/lipis/flag-icons") }} /></p>
      <p><a href="/third-party-licenses.txt" target="_blank" rel="noreferrer noopener">{t("licences.libraries")}</a></p>
      <p className="muted small"><Trans i18nKey="licences.note" components={{ file: external(sourceFile("THIRD_PARTY_NOTICES.md")) }} /></p>
    </section>
  );
}
