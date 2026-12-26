import { useTranslation } from "react-i18next";
import { TYPING_LANGUAGES, type TypingLanguage } from "@typeguru/contracts";
import { FlagSelect, type FlagOption } from "./FlagSelect";
import { TYPING } from "./typingLanguages";

/** The choice of one typing language or of all, for the boards of Top. */
export function LayoutSelect({ value, onChange }: { value: TypingLanguage | undefined; onChange: (lang: TypingLanguage | undefined) => void }) {
  const { t } = useTranslation();
  const options: Array<FlagOption<TypingLanguage | undefined>> = [
    { value: undefined, id: "all", name: t("top.allLayouts") },
    ...TYPING_LANGUAGES.map((lang) => ({ value: lang, id: lang, name: TYPING[lang].name, flag: TYPING[lang].flag, lang })),
  ];
  return <FlagSelect value={value} options={options} onChange={onChange} label={t("top.layout")} testId="top-layout" />;
}
