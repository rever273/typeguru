import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { currentLocale } from "../i18n";
import { onCheer, pickCheers, type Cheer } from "./cheers";

const SHOWN_MS = 6000;

/** the encouragement in the corner: it never takes the focus, so typing goes on; a click puts one away */
export function Toasts({ onNavigate }: { onNavigate: (path: string) => void }) {
  const { t } = useTranslation();
  const [items, setItems] = useState<Array<Cheer & { id: number }>>([]);
  const next = useRef(0);
  const timers = useRef<number[]>([]);
  const drop = (id: number) => setItems((list) => list.filter((x) => x.id !== id));
  useEffect(() => {
    const off = onCheer((cheer) => {
      const id = ++next.current;
      // a lesson, a new level and the daily goal arrive one by one: together they still keep to the few that matter most
      setItems((list) => pickCheers([...list, { ...cheer, id }]));
      timers.current.push(window.setTimeout(() => drop(id), cheer.ms ?? SHOWN_MS));
    });
    const pending = timers.current;
    return () => {
      off();
      for (const timer of pending) window.clearTimeout(timer);
    };
  }, []);
  const values = (v: Cheer["values"]) => Object.fromEntries(Object.entries(v ?? {}).map(([k, x]) => [k, typeof x === "number" ? x.toLocaleString(currentLocale()) : x]));
  return (
    <div className="toasts" role="status" aria-live="polite">
      {items.map((c) => (
        <button key={c.id} type="button" tabIndex={-1} className={`toast toast-${c.kind}`} onClick={() => { drop(c.id); if (c.to) onNavigate(c.to); }} data-testid={`toast-${c.text}`}>
          <span className="toast-icon" aria-hidden="true">{c.icon}</span>
          <span>
            <strong>{t(`cheers.${c.text}.title`, values(c.values))}</strong>
            <span className="toast-text">{t(`cheers.${c.text}.text`, values(c.values))}</span>
          </span>
        </button>
      ))}
    </div>
  );
}
