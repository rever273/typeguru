import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Flag } from "./Flag";

export interface FlagOption<T> {
  value: T;
  name: string;
  /** a flag-icons country code; no flag for a choice such as "all" */
  flag?: string;
  /** the language the name is written in, for screen readers and fonts */
  lang?: string;
  /** the end of the test id */
  id: string;
}

/** A drop-down list with flags (the list of a <select> cannot show pictures): arrows, Home and End move, Enter chooses, Escape closes. */
export function FlagSelect<T>({ value, options, onChange, label, testId, align = "right" }: { value: T; options: ReadonlyArray<FlagOption<T>>; onChange: (value: T) => void; label: string; testId: string; align?: "left" | "right" }) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const selected = Math.max(0, options.findIndex((option) => option.value === value));
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);
  const show = () => { setActive(selected); setOpen(true); };
  const choose = (i: number) => { setOpen(false); onChange(options[i]!.value); };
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
  const face = (option: FlagOption<T>): ReactNode => <>{option.flag && <Flag code={option.flag} decorative />} <span lang={option.lang}>{option.name}</span></>;
  return (
    <div className={`layout-select${align === "left" ? " to-left" : ""}`} ref={box}>
      <button type="button" className="layout-select-button" role="combobox" aria-label={`${label}: ${options[selected]!.name}`} aria-haspopup="listbox" aria-expanded={open} aria-controls={`${id}-list`}
        aria-activedescendant={open ? `${id}-${active}` : undefined} onClick={() => (open ? setOpen(false) : show())} onKeyDown={onKeyDown} data-testid={testId}>
        {face(options[selected]!)} <i className="pi pi-chevron-down" aria-hidden="true" />
      </button>
      {open && (
        <ul id={`${id}-list`} role="listbox" aria-label={label} className="layout-select-list">
          {options.map((option, i) => (
            <li key={option.id} id={`${id}-${i}`} role="option" aria-selected={option.value === value} className={i === active ? "on" : ""} onPointerMove={() => setActive(i)} onClick={() => choose(i)} data-testid={`${testId}-${option.id}`}>
              {face(option)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
