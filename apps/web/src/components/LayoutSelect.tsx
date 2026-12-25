import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { TYPING_LANGUAGES, type TypingLanguage } from "@typeguru/contracts";
import { Flag } from "./Flag";
import { TYPING } from "./typingLanguages";

/** The choice of one layout or of all, as a drop-down list with flags (the list of a <select> cannot show pictures). */
export function LayoutSelect({ value, onChange }: { value: TypingLanguage | undefined; onChange: (lang: TypingLanguage | undefined) => void }) {
  const { t } = useTranslation();
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const options: Array<TypingLanguage | undefined> = [undefined, ...TYPING_LANGUAGES];
  const [active, setActive] = useState(0);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);
  const show = () => { setActive(options.indexOf(value)); setOpen(true); };
  const choose = (i: number) => { setOpen(false); onChange(options[i]); };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); show(); }
      return;
    }
    if (e.key === "Escape" || e.key === "Tab") { setOpen(false); return; }
    const to = { ArrowDown: Math.min(options.length - 1, active + 1), ArrowUp: Math.max(0, active - 1), Home: 0, End: options.length - 1 }[e.key];
    if (to !== undefined) { e.preventDefault(); setActive(to); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); choose(active); }
  };
  const face = (lang: TypingLanguage | undefined) => lang ? <><Flag code={TYPING[lang].flag} decorative /> {TYPING[lang].name}</> : t("top.allLayouts");
  return (
    <div className="layout-select" ref={box}>
      <button type="button" className="layout-select-button" role="combobox" aria-label={`${t("top.layout")}: ${value ? TYPING[value].name : t("top.allLayouts")}`} aria-haspopup="listbox" aria-expanded={open} aria-controls={`${id}-list`}
        aria-activedescendant={open ? `${id}-${active}` : undefined} onClick={() => (open ? setOpen(false) : show())} onKeyDown={onKeyDown} data-testid="top-layout">
        {face(value)} <i className="pi pi-chevron-down" aria-hidden="true" />
      </button>
      {open && (
        <ul id={`${id}-list`} role="listbox" aria-label={t("top.layout")} className="layout-select-list">
          {options.map((lang, i) => (
            <li key={lang ?? "all"} id={`${id}-${i}`} role="option" aria-selected={lang === value} className={i === active ? "on" : ""} onPointerMove={() => setActive(i)} onClick={() => choose(i)} data-testid={`top-layout-${lang ?? "all"}`}>
              {face(lang)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
