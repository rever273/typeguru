import { useEffect, useId, useRef, useState } from "react";
import { HOME_PATHS, type SiteLanguage } from "../seo/site";
import { blogUi, fill } from "./BlogVisuals";
import { drillSpeed, drillState, plainText } from "./visuals";

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/**
 * An exercise inside an article: a text to type, a field under it, and the speed and accuracy at the end. The clock starts with the first key.
 * `minutes`: it stops by itself after that time (a timed test); without it, when the whole text is typed. Nothing is stored or sent.
 */
export function Drill({ lang, samples, minutes }: { lang: SiteLanguage; samples: readonly string[]; minutes?: number }) {
  const ui = blogUi(lang);
  const id = useId();
  const field = useRef<HTMLTextAreaElement>(null);
  const [index, setIndex] = useState(0);
  const [text, setText] = useState("");
  const [presses, setPresses] = useState({ all: 0, wrong: 0 });
  const [started, setStarted] = useState<number | null>(null);
  const [took, setTook] = useState<number | null>(null);
  const [left, setLeft] = useState((minutes ?? 0) * 60);
  const sample = samples[index]!;
  const { marks } = drillState(sample, "", text);
  const right = marks.filter(Boolean).length;
  const total = [...sample].length;

  useEffect(() => {
    if (!minutes || started === null || took !== null) return;
    const timer = setInterval(() => {
      const rest = Math.max(0, Math.ceil(minutes * 60 - (performance.now() - started) / 1000));
      setLeft(rest);
      if (rest === 0) setTook(minutes * 60_000);
    }, 250);
    return () => clearInterval(timer);
  }, [minutes, started, took]);

  const restart = (next = index) => {
    setIndex(next);
    setText("");
    setPresses({ all: 0, wrong: 0 });
    setStarted(null);
    setTook(null);
    setLeft((minutes ?? 0) * 60);
    field.current?.focus();
  };
  const type = (raw: string) => {
    if (took !== null) return;
    const value = raw.replace(/\n/g, " ");
    const now = performance.now();
    const from = started ?? now;
    if (started === null && value) setStarted(now);
    const { pressed, wrong } = drillState(sample, text, value);
    setPresses({ all: presses.all + pressed, wrong: presses.wrong + wrong });
    setText(value);
    if (plainText(value) === plainText(sample)) setTook(Math.max(1, now - from));
  };
  const speed = took === null ? null : drillSpeed(right, took);
  const accuracy = presses.all ? Math.round((1 - presses.wrong / presses.all) * 1000) / 10 : 100;
  return (
    <div className="blog-pad blog-drill">
      <p className="blog-drill-text">
        {[...sample].map((ch, i) => (
          <span key={i} className={i < marks.length ? (marks[i] ? "right" : "wrong") : i === marks.length && took === null ? "cursor" : undefined}>{ch}</span>
        ))}
      </p>
      <label htmlFor={id}><i className="pi pi-keyboard" aria-hidden="true" /> {ui.drillLabel}{minutes ? <span className="blog-pad-count" aria-hidden="true"> {clock(left)}</span> : null}</label>
      <textarea ref={field} id={id} rows={total > 90 ? 5 : 2} value={text} readOnly={took !== null} onChange={(e) => type(e.target.value)} onPaste={(e) => e.preventDefault()} spellCheck={false} autoCorrect="off" autoCapitalize="off" autoComplete="off" />
      <output htmlFor={id} className="blog-drill-result">
        {speed ? <><strong>{fill(ui.drillResult, { wpm: speed.wpm, cpm: speed.cpm, accuracy: new Intl.NumberFormat(lang).format(accuracy) })}</strong> <a href={HOME_PATHS[lang]}>{ui.toLesson} <i className="pi pi-arrow-right" aria-hidden="true" /></a></> : marks.length >= total ? ui.drillFix : ""}
      </output>
      <div className="blog-pad-bar">
        <span>{ui.padHint}</span>
        <span className="blog-pad-count">{marks.length}/{total}</span>
        <button type="button" className="btn" onClick={() => restart()} disabled={!text}><i className="pi pi-eraser" aria-hidden="true" /> {ui.padClear}</button>
        {samples.length > 1 && <button type="button" className="btn" onClick={() => restart((index + 1) % samples.length)}><i className="pi pi-refresh" aria-hidden="true" /> {ui.drillNext}</button>}
      </div>
    </div>
  );
}
