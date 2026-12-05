import { layoutRecord, TYPING_LANGUAGES, TYPING_PROFILES, type TypingLanguage } from "@typeguru/contracts";
import { Flag } from "./Flag";

/** the typing layouts as they are shown: each under its own name, with the same flags as the interface languages */
export const TYPING = layoutRecord((lang) => ({ ...TYPING_PROFILES[lang], letters: TYPING_PROFILES[lang].alphabet.length }));

/** a choice of the typing layout, drawn like the other segmented switches */
export function TypingSwitch({ value, onChange, label, group, languages = TYPING_LANGUAGES }: { value: TypingLanguage; onChange: (lang: TypingLanguage) => void; label: string; group: string; languages?: readonly TypingLanguage[] }) {
  return (
    <div className="segmented typing-switch" role="radiogroup" aria-label={label}>
      {languages.map((lang) => (
        <label key={lang} className={value === lang ? "on" : ""}>
          <input type="radio" name={group} checked={value === lang} onChange={() => onChange(lang)} data-testid={`${group}-${lang}`} />
          <Flag code={TYPING[lang].flag} decorative /> {TYPING[lang].name}
        </label>
      ))}
    </div>
  );
}
