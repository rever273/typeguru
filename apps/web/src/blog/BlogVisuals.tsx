import { useId, useRef, useState } from "react";
import texts from "virtual:typeguru-blog-ui";
import type { TypingLanguage } from "@typeguru/contracts";
import type { SiteLanguage } from "../seo/site";
import { fingerColor, KeyMap, TypingKeyboard } from "../components/TypingKeyboard";
import { capital } from "../components/letterCase";
import { defaultAngleMod, drawn } from "../components/keyboardGeometry";
import {
  accuracyOf,
  attemptSteps,
  BACKSPACE,
  boardOf,
  drillState,
  FINGERS,
  handChanges,
  letterRows,
  pauseSummary,
  plainText,
  recallPlace,
  recallRows,
  rowChanges,
  shiftedLabels,
  shiftRightHand,
  traceWord,
  type BlogVisual,
} from "./visuals";

/**
 * The interactive figures of the guides (blog/visuals.ts). Each one works without a mouse, keeps its state on the page only (nothing is
 * stored or sent) and has a text equivalent beside the drawing, which is aria-hidden or labelled. The prerendered page shows the first
 * state, so the figure is readable before the script runs.
 */
// the texts come from `virtual:typeguru-blog-ui` (../../blogIndex.ts): only the blog's part of each interface language
type Ui = (typeof texts)["en"]["ui"];
export const blogUi = (lang: SiteLanguage): Ui => texts[lang].ui;
/** a layout's name as the settings page shows it */
const layoutName = (id: string, typing: TypingLanguage, lang: SiteLanguage): string => {
  const name = (texts[lang].layouts as Record<string, unknown>)[id === "standard" ? `layout_standard_${typing}` : `layout_${id.replace(/-/g, "_")}`];
  return typeof name === "string" ? name : id;
};
export const fill = (text: string, values: Record<string, string | number>): string => text.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(values[name] ?? ""));
const percent = (value: number | null, lang: SiteLanguage) => (value === null ? "–" : `${new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(value)}%`);
/** a key as people say it: the letter in capitals, the space bar as a word */
const keyName = (ch: string) => (ch === " " ? "Space" : capital(ch));

function Chips<T extends string>({ label, options, value, onChange }: { label: string; options: readonly { id: T; label: string }[]; value: T | null; onChange: (id: T | null) => void }) {
  return (
    <div className="blog-chips" role="group" aria-label={label}>
      <span className="blog-chips-label">{label}</span>
      {options.map((option) => (
        <button key={option.id} type="button" className="blog-chip" aria-pressed={value === option.id} onClick={() => onChange(value === option.id ? null : option.id)}>
          {option.label}
        </button>
      ))}
    </div>
  );
}

function Legend({ ui, layout, typing, current = null }: { ui: Ui; layout: string; typing: TypingLanguage; current?: string | null }) {
  const keys = drawn(typing, layout, boardOf(layout, typing), "standard", defaultAngleMod(typing, layout));
  return (
    <ul className="blog-legend" aria-label={ui.legend}>
      {FINGERS.map((finger) => (
        <li key={finger} className={finger === current ? "on" : undefined}>
          <span className="blog-swatch" style={{ background: fingerColor(finger) }} aria-hidden="true" />
          <span>{ui.fingers[finger]}</span>
          <span className="blog-legend-keys">{keys.filter((k) => k.finger === finger && k.label.length === 1 && /\p{L}/u.test(k.label)).map((k) => capital(k.label)).join(" ")}</span>
        </li>
      ))}
    </ul>
  );
}

function FingerQuiz({ ui, layout, typing, letters }: { ui: Ui; layout: string; typing: TypingLanguage; letters: string }) {
  const board = boardOf(layout, typing);
  const [letter, setLetter] = useState<string | null>(null);
  const finger = letter ? traceWord(letter, layout, board, typing)[0]?.finger : null;
  return (
    <>
      <p className="blog-figure-hint">{ui.fingersPrompt}</p>
      <Chips label={ui.highlight} options={[...letters].map((ch) => ({ id: ch, label: keyName(ch) }))} value={letter} onChange={setLetter} />
      <TypingKeyboard next={letter} lang={typing} layout={layout} geometry={board} hands highlight zones="standard" angle={defaultAngleMod(typing, layout)} size={100} />
      <p className="blog-figure-answer" aria-live="polite">{letter && finger ? fill(ui.fingerOf, { key: keyName(letter), finger: ui.fingers[finger] }) : " "}</p>
      <Legend ui={ui} layout={layout} typing={typing} current={finger} />
    </>
  );
}

function KeysFigure({ ui, lang, visual, captions }: { ui: Ui; lang: SiteLanguage; visual: Extract<BlogVisual, { kind: "keys" }>; captions: readonly string[] }) {
  const [layoutIndex, setLayoutIndex] = useState(0);
  const [set, setSet] = useState<string | null>(visual.sets?.[0] ? "0" : null);
  const [word, setWord] = useState<string | null>(null);
  const [blank, setBlank] = useState(false);
  const [shift, setShift] = useState(false);
  const layout = visual.layouts[layoutIndex]!;
  const typing = (typeof visual.typing === "object" ? visual.typing[layoutIndex] : visual.typing) ?? "en";
  const geometry = visual.geometries?.[layoutIndex] ?? visual.geometry ?? boardOf(layout, typing);
  const lit = new Map<string, string>();
  const trace = word ? traceWord(word, layout, geometry, typing) : [];
  if (word) trace.forEach((step, i) => lit.set(step.key, lit.has(step.key) ? `${lit.get(step.key)}·${i + 1}` : String(i + 1)));
  const chosen = set !== null && !word ? visual.sets![Number(set)]! : null;
  const chosenKeys = chosen ? (chosen.perLayout?.[layout] ?? chosen.keys) : "";
  if (!word) for (const ch of chosenKeys) { const step = traceWord(ch, layout, geometry, typing)[0]; if (step) lit.set(step.key, ""); }
  const caption = captions[layoutIndex] ?? captions[0] ?? layoutName(layout, typing, lang);
  const text = word
    ? `${trace.map((step) => `${step.shift ? fill(ui.withShift, { key: keyName(step.ch) }) : keyName(step.ch)} (${step.finger ? ui.fingers[step.finger] : "–"})`).join(" → ")} · ${fill(ui.handChanges, { count: handChanges(trace) })} · ${fill(ui.rowChanges, { count: rowChanges(trace, layout, typing) })}`
    : chosen ? `${chosen.label}: ${[...chosenKeys].map(keyName).join(" ")}` : "";
  return (
    <>
      {visual.layouts.length > 1 && (
        <div className="blog-tabs" role="group" aria-label={ui.layout}>
          {visual.layouts.map((id, i) => (
            <button key={i} type="button" className="blog-chip" aria-pressed={i === layoutIndex} onClick={() => setLayoutIndex(i)}>
              {captions[i]?.split(" · ")[0] ?? layoutName(id, typeof visual.typing === "object" ? visual.typing[i]! : visual.typing ?? "en", lang)}
            </button>
          ))}
        </div>
      )}
      {visual.sets && <Chips label={ui.highlight} options={visual.sets.map((s, i) => ({ id: String(i), label: s.label }))} value={word ? null : set} onChange={(id) => { setSet(id); setWord(null); }} />}
      {visual.words && <Chips label={ui.trace} options={visual.words.map((w) => ({ id: w, label: w }))} value={word} onChange={(id) => { setWord(id); }} />}
      {visual.blank && (
        <label className="blog-toggle">
          <input type="checkbox" checked={blank} onChange={(e) => setBlank(e.target.checked)} /> {ui.hideLetters}
        </label>
      )}
      {visual.shift && (
        <label className="blog-toggle">
          <input type="checkbox" checked={shift} onChange={(e) => setShift(e.target.checked)} /> {ui.shiftLayer}
        </label>
      )}
      <KeyMap layout={layout} lang={typing} geometry={geometry} lit={lit} blank={blank} shifted={shift ? shiftedLabels(layout, typing) : undefined} label={caption} />
      <p className="blog-figure-answer" aria-live="polite">{text || " "}</p>
      <figcaption>{caption}</figcaption>
    </>
  );
}

function ReturnFigure({ ui, sentence, layout, typing }: { ui: Ui; sentence: string; layout: string; typing: TypingLanguage }) {
  const [offset, setOffset] = useState(1);
  const row = [...letterRows(layout, typing)[1]!];
  const rest = row.slice(6, 10);
  // the texts name the keys of the Latin boards: H, J and K are the sixth to eighth keys of the row
  const named = (text: string) => text.replace(/\b[HJK]\b/g, (key) => row["HJK".indexOf(key) + 5]!.toUpperCase());
  const lit = new Map<string, string>([[row[3]!, ""], ...rest.map((k) => [row[row.indexOf(k) + offset]!, ""] as [string, string])]);
  const options = [
    { id: "-1", label: named(ui.landLeft) },
    { id: "0", label: named(ui.landHome) },
    { id: "1", label: named(ui.landRight) },
  ];
  return (
    <>
      <Chips label={ui.landed} options={options} value={String(offset)} onChange={(id) => setOffset(Number(id ?? offset))} />
      <KeyMap layout={layout} lang={typing} geometry={boardOf(layout, typing)} lit={lit} label={options.find((o) => o.id === String(offset))!.label} />
      <dl className="blog-return">
        <dt>{ui.youType}</dt>
        <dd>
          <code>{shiftRightHand(sentence, offset, layout, typing)}</code>
        </dd>
      </dl>
    </>
  );
}

/** the tallest bar: a pause of this many ms or more */
const PAUSE_TOP = 1000;
function PausesFigure({ ui, text, letter }: { ui: Ui; text: string; letter: string }) {
  const id = useId();
  const last = useRef<number | null>(null);
  const [typed, setTyped] = useState("");
  const [pauses, setPauses] = useState<number[]>([]);
  const chars = [...text];
  const total = chars.filter((ch) => ch === letter).length;
  const { marks } = drillState(text, "", typed);
  const done = plainText(typed) === plainText(text);
  const summary = done ? pauseSummary(pauses) : null;
  const type = (value: string) => {
    if (done) return;
    const now = performance.now();
    const at = [...value].length - 1;
    // one new right character: the pause before it counts when it is the letter, once for each place
    if (at === marks.length && drillState(text, "", value).marks.every(Boolean) && chars[at] === letter && last.current !== null) {
      const place = chars.slice(0, at).filter((ch) => ch === letter).length;
      const pause = now - last.current;
      setPauses((all) => (place === all.length ? [...all, pause] : all));
    }
    last.current = now;
    setTyped(value);
  };
  const reset = () => { last.current = null; setTyped(""); setPauses([]); };
  const key = capital(letter);
  return (
    <>
      <p className="blog-pauses-text">
        {chars.map((ch, i) => <span key={i} className={`${ch === letter ? "letter" : ""} ${i < marks.length ? (marks[i] ? "right" : "wrong") : i === marks.length ? "cursor" : ""}`}>{ch}</span>)}
      </p>
      <label className="blog-figure-hint" htmlFor={id}>{fill(ui.pausesHint, { letter: key })}</label>
      <input id={id} className="blog-pauses-field" value={typed} readOnly={done} onChange={(e) => type(e.target.value)} onPaste={(e) => e.preventDefault()} spellCheck={false} autoCorrect="off" autoCapitalize="off" autoComplete="off" />
      <div className="blog-pauses" aria-hidden="true">
        {Array.from({ length: total }, (_, i) => {
          const pause = pauses[i];
          return (
            <span key={i} className={pause === undefined ? "" : pause > 2 * ([...pauses].sort((a, b) => a - b)[Math.floor(pauses.length / 2)] ?? pause) ? "slow" : "on"}>
              <i style={{ height: `${pause === undefined ? 6 : Math.max(8, Math.min(100, (pause / PAUSE_TOP) * 100))}%` }} />
              <b>{key}</b>
            </span>
          );
        })}
      </div>
      <p className="blog-figure-answer" aria-live="polite">{summary ? `${fill(ui.pausesResult, { min: summary.min, max: summary.max })} ${summary.even ? ui.pausesEven : ui.pausesUneven}` : " "}</p>
      <div className="blog-buttons">
        <button type="button" className="btn" onClick={reset} disabled={!typed}><i className="pi pi-eraser" aria-hidden="true" /> {ui.padClear}</button>
      </div>
    </>
  );
}

function AttemptsFigure({ ui, lang, target, scenarios }: { ui: Ui; lang: SiteLanguage; target: string; scenarios: readonly (readonly string[])[] }) {
  const [scenario, setScenario] = useState(0);
  const [count, setCount] = useState(0);
  const presses = scenarios[scenario]!;
  const steps = attemptSteps(target, presses);
  const now = count ? steps[count - 1] : undefined;
  const done = now?.done ?? 0;
  const label = (keys: readonly string[]) => keys.map((k) => (k === BACKSPACE ? "⌫" : capital(k))).join(" ");
  const result = { correct: ui.resultCorrect, miss: ui.resultMiss, ignored: ui.resultIgnored };
  return (
    <>
      <Chips label={ui.presses} options={scenarios.map((keys, i) => ({ id: String(i), label: label(keys) }))} value={String(scenario)} onChange={(id) => { if (id === null) return; setScenario(Number(id)); setCount(0); }} />
      <p className="blog-attempt-word" aria-hidden="true">
        {[...target].map((ch, i) => (
          <span key={i} className={i < done ? "done" : i === done ? "cursor" : ""}>{ch}</span>
        ))}
      </p>
      <ol className="blog-attempt-list">
        {steps.map((step, i) => (
          <li key={i} className={`${step.result}${i < count ? "" : " later"}`}>
            <kbd>{step.key === BACKSPACE ? "⌫ Backspace" : capital(step.key)}</kbd> <span>{i < count ? result[step.result] : ""}</span>
          </li>
        ))}
      </ol>
      <p className="blog-figure-answer" aria-live="polite">
        {count ? fill(ui.step, { n: count, total: presses.length }) : ui.start} · {ui.attempts}: {now?.attempts ?? 0} · {ui.correct}: {now?.correct ?? 0} · {ui.accuracy}: {percent(accuracyOf(now), lang)}
      </p>
      <div className="blog-buttons">
        <button type="button" className="btn" disabled={!count} onClick={() => setCount(count - 1)}>
          <i className="pi pi-arrow-left" aria-hidden="true" /> {ui.back}
        </button>
        <button type="button" className="btn" disabled={count >= presses.length} onClick={() => setCount(count + 1)}>
          {ui.next} <i className="pi pi-arrow-right" aria-hidden="true" />
        </button>
        <button type="button" className="btn" onClick={() => setCount(0)}>
          {ui.reset}
        </button>
      </div>
    </>
  );
}

function RecallFigure({ ui, letters, layout, typing }: { ui: Ui; letters: string; layout: string; typing: TypingLanguage }) {
  const [letter, setLetter] = useState(letters[0]!);
  const [guess, setGuess] = useState<{ row: number; index: number } | null>(null);
  const [shown, setShown] = useState(false);
  const answer = recallPlace(letter, layout, typing)!;
  const rowName = [ui.rowTop, ui.rowMiddle, ui.rowBottom];
  const place = (p: { row: number; index: number }) => fill(ui.place, { row: rowName[p.row]!, n: p.index + 1 });
  return (
    <>
      <Chips label={ui.highlight} options={[...letters].map((ch) => ({ id: ch, label: fill(ui.find, { letter: capital(ch) }) }))} value={letter} onChange={(id) => { if (!id) return; setLetter(id); setGuess(null); setShown(false); }} />
      <p className="blog-figure-hint">{ui.guessHint}</p>
      <div className="blog-recall" role="group" aria-label={ui.grid}>
        {recallRows(layout, typing).map((row, r) => (
          <div key={r} className="blog-recall-row" role="group" aria-label={rowName[r]}>
            {row.map((ch, i) => {
              const picked = guess?.row === r && guess.index === i;
              const right = shown && answer.row === r && answer.index === i;
              return (
                <button key={i} type="button" className={`blog-recall-box${right ? " right" : ""}`} aria-pressed={picked} aria-label={place({ row: r, index: i })} onClick={() => setGuess({ row: r, index: i })}>
                  {shown ? capital(ch) : ""}
                </button>
              );
            })}
          </div>
        ))}
      </div>
      <p className="blog-figure-answer" aria-live="polite">
        {guess ? fill(ui.yourGuess, { place: place(guess) }) : " "}
        {shown ? ` · ${fill(ui.answer, { letter: capital(letter), place: place(answer) })}` : ""}
      </p>
      <div className="blog-buttons">
        <button type="button" className="btn btn-primary" onClick={() => setShown(true)} disabled={shown}>
          {ui.reveal}
        </button>
        <button type="button" className="btn" onClick={() => { setGuess(null); setShown(false); }}>
          {ui.reset}
        </button>
      </div>
    </>
  );
}

/** one figure of a guide, with its caption */
export function BlogFigure({ visual, captions, lang }: { visual: BlogVisual; captions: readonly string[]; lang: SiteLanguage }) {
  const ui = blogUi(lang);
  const ownCaption = visual.kind !== "keys";
  return (
    <figure className={`blog-figure blog-figure-${visual.kind}`}>
      {visual.kind === "fingers" && <FingerQuiz ui={ui} layout={visual.layout} typing={visual.typing ?? "en"} letters={visual.letters} />}
      {visual.kind === "keys" && <KeysFigure ui={ui} lang={lang} visual={visual} captions={captions} />}
      {visual.kind === "return" && <ReturnFigure ui={ui} sentence={visual.sentence} layout={visual.layout ?? "standard"} typing={visual.typing ?? "en"} />}
      {visual.kind === "pauses" && <PausesFigure ui={ui} text={visual.text} letter={visual.letter} />}
      {visual.kind === "attempts" && <AttemptsFigure ui={ui} lang={lang} target={visual.target} scenarios={visual.scenarios} />}
      {visual.kind === "recall" && <RecallFigure ui={ui} letters={visual.letters} layout={visual.layout ?? "standard"} typing={visual.typing ?? "en"} />}
      {ownCaption && captions.filter(Boolean).length > 0 && <figcaption>{captions.join(" · ")}</figcaption>}
    </figure>
  );
}


/** A plain field for a free exercise: what is typed stays in the page's memory (never stored or sent, D202 allows no other free text) and a button clears it. */
export function TypePad({ lang }: { lang: SiteLanguage }) {
  const ui = blogUi(lang);
  const id = useId();
  const [text, setText] = useState("");
  return (
    <div className="blog-pad">
      <label htmlFor={id}><i className="pi pi-keyboard" aria-hidden="true" /> {ui.padLabel}</label>
      <textarea id={id} rows={3} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} autoCorrect="off" autoCapitalize="off" autoComplete="off" />
      <div className="blog-pad-bar">
        <span>{ui.padHint}</span>
        <span className="blog-pad-count" aria-live="polite">{fill(ui.padCount, { count: [...text.normalize("NFC")].length })}</span>
        <button type="button" className="btn" onClick={() => setText("")} disabled={!text}><i className="pi pi-eraser" aria-hidden="true" /> {ui.padClear}</button>
      </div>
    </div>
  );
}
