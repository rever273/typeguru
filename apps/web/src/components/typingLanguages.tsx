import type { TypingLanguage } from "@typeguru/contracts";
import { Flag } from "./Flag";

/** the typing layouts as they are shown: each under its own name, with the same flags as the interface languages */
export const TYPING: Record<TypingLanguage, { name: string; flag: string; letters: number }> = {
  en: { name: "English", flag: "GB", letters: 26 },
  ru: { name: "Русский", flag: "RU", letters: 32 },
};

/** a choice of the typing layout, drawn like the other segmented switches */
export function TypingSwitch({ value, onChange, label, group }: { value: TypingLanguage; onChange: (lang: TypingLanguage) => void; label: string; group: string }) {
  return (
    <div className="segmented typing-switch" role="radiogroup" aria-label={label}>
      {(Object.keys(TYPING) as TypingLanguage[]).map((lang) => (
        <label key={lang} className={value === lang ? "on" : ""}>
          <input type="radio" name={group} checked={value === lang} onChange={() => onChange(lang)} data-testid={`${group}-${lang}`} />
          <Flag code={TYPING[lang].flag} decorative /> {TYPING[lang].name}
        </label>
      ))}
    </div>
  );
}
