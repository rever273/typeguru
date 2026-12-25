import { useId, useState } from "react";
import texts from "virtual:typeguru-blog-ui";
import type { SiteLanguage } from "../seo/site";
import { fingerColor, KeyMap, TypingKeyboard } from "../components/TypingKeyboard";
import { defaultAngleMod, drawn } from "../components/keyboardGeometry";
import {
  accuracyOf,
  attemptSteps,
  BACKSPACE,
  copyProgress,
  FINGERS,
  handChanges,
  RECALL_ROWS,
  recallPlace,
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
/** a layout's name as the settings page shows it (the English QWERTY for "standard") */
const layoutName = (id: string, lang: SiteLanguage): string => {
  const name = texts[lang].layouts[id === "standard" ? "layout_standard_en" : `layout_${id.replace(/-/g, "_")}`];
  return typeof name === "string" ? name : id;
};
const fill = (text: string, values: Record<string, string | number>): string => text.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(values[name] ?? ""));
const percent = (value: number | null, lang: SiteLanguage) => (value === null ? "–" : `${new Intl.NumberFormat(lang, { maximumFractionDigits: 1 }).format(value)}%`);
/** a key as people say it: the letter in capitals, the space bar as a word */
const keyName = (ch: string) => (ch === " " ? "Space" : ch.toUpperCase());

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

function Legend({ ui, layout, current = null }: { ui: Ui; layout: string; current?: string | null }) {
  const keys = drawn("en", layout, "ansi", "standard", defaultAngleMod("en", layout));
  return (
    <ul className="blog-legend" aria-label={ui.legend}>
      {FINGERS.map((finger) => (
        <li key={finger} className={finger === current ? "on" : undefined}>
          <span className="blog-swatch" style={{ background: fingerColor(finger) }} aria-hidden="true" />
          <span>{ui.fingers[finger]}</span>
          <span className="blog-legend-keys">{keys.filter((k) => k.finger === finger && k.label.length === 1 && /[a-z]/.test(k.label)).map((k) => k.label.toUpperCase()).join(" ")}</span>
        </li>
      ))}
    </ul>
  );
}

function FingerQuiz({ ui, layout, letters }: { ui: Ui; layout: string; letters: string }) {
  const [letter, setLetter] = useState<string | null>(null);
  const finger = letter ? traceWord(letter, layout)[0]?.finger : null;
  return (
    <>
      <p className="blog-figure-hint">{ui.fingersPrompt}</p>
      <Chips label={ui.highlight} options={[...letters].map((ch) => ({ id: ch, label: keyName(ch) }))} value={letter} onChange={setLetter} />
      <TypingKeyboard next={letter} layout={layout} geometry="ansi" hands highlight zones="standard" angle={defaultAngleMod("en", layout)} size={100} />
      <p className="blog-figure-answer" aria-live="polite">{letter && finger ? fill(ui.fingerOf, { key: keyName(letter), finger: ui.fingers[finger] }) : " "}</p>
      <Legend ui={ui} layout={layout} current={finger} />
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
  const geometry = visual.geometries?.[layoutIndex] ?? visual.geometry ?? "ansi";
  const lit = new Map<string, string>();
  const trace = word ? traceWord(word, layout, geometry) : [];
  if (word) trace.forEach((step, i) => lit.set(step.key, lit.has(step.key) ? `${lit.get(step.key)}·${i + 1}` : String(i + 1)));
  const chosen = set !== null && !word ? visual.sets![Number(set)]! : null;
  const chosenKeys = chosen ? (chosen.perLayout?.[layout] ?? chosen.keys) : "";
  if (!word) for (const ch of chosenKeys) { const step = traceWord(ch, layout, geometry)[0]; if (step) lit.set(step.key, ""); }
  const caption = captions[layoutIndex] ?? captions[0] ?? "";
  const text = word
    ? `${trace.map((step) => `${step.shift ? fill(ui.withShift, { key: keyName(step.ch) }) : keyName(step.ch)} (${step.finger ? ui.fingers[step.finger] : "–"})`).join(" → ")} · ${fill(ui.handChanges, { count: handChanges(trace) })} · ${fill(ui.rowChanges, { count: rowChanges(trace, layout) })}`
    : chosen ? `${chosen.label}: ${[...chosenKeys].map(keyName).join(" ")}` : "";
  return (
    <>
      {visual.layouts.length > 1 && (
        <div className="blog-tabs" role="group" aria-label={ui.layout}>
          {visual.layouts.map((id, i) => (
            <button key={id} type="button" className="blog-chip" aria-pressed={i === layoutIndex} onClick={() => setLayoutIndex(i)}>
              {captions[i]?.split(" · ")[0] ?? layoutName(id, lang)}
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
      <KeyMap layout={layout} geometry={geometry} lit={lit} blank={blank} shifted={shift ? shiftedLabels(layout) : undefined} label={caption} />
      <p className="blog-figure-answer" aria-live="polite">{text || " "}</p>
      <figcaption>{caption}</figcaption>
    </>
  );
}

function ReturnFigure({ ui, sentence }: { ui: Ui; sentence: string }) {
  const [offset, setOffset] = useState(1);
  const rest = ["j", "k", "l", ";"];
  const row = "asdfghjkl;'";
  const lit = new Map<string, string>([["f", ""], ...rest.map((k) => [row[row.indexOf(k) + offset]!, ""] as [string, string])]);
  const options = [
    { id: "-1", label: ui.landLeft },
    { id: "0", label: ui.landHome },
    { id: "1", label: ui.landRight },
  ];
  return (
    <>
      <Chips label={ui.landed} options={options} value={String(offset)} onChange={(id) => setOffset(Number(id ?? offset))} />
      <KeyMap layout="standard" lit={lit} label={options.find((o) => o.id === String(offset))!.label} />
      <dl className="blog-return">
        <dt>{ui.youType}</dt>
        <dd>
          <code>{shiftRightHand(sentence, offset)}</code>
        </dd>
      </dl>
    </>
  );
}

function Counter({ ui, label, value, onChange }: { ui: Ui; label: string; value: number; onChange: (n: number) => void }) {
  return (
    <div className="blog-counter" role="group" aria-label={label}>
      <span>{label}</span>
      <button type="button" className="blog-chip" aria-label={`${ui.remove}: ${label}`} onClick={() => onChange(Math.max(0, value - 1))}>
        −
      </button>
      <output aria-live="polite">{value}</output>
      <button type="button" className="blog-chip" aria-label={`${ui.add}: ${label}`} onClick={() => onChange(value + 1)}>
        +
      </button>
    </div>
  );
}

function TallyFigure({ ui, text, letter }: { ui: Ui; text: string; letter: string }) {
  const [fingerChanges, setFingerChanges] = useState(0);
  const [glances, setGlances] = useState(0);
  return (
    <>
      <p className="blog-tally-text" aria-label={text}>
        {[...text].map((ch, i) => (ch === letter ? <mark key={i}>{ch}</mark> : <span key={i}>{ch}</span>))}
      </p>
      <Counter ui={ui} label={fill(ui.tallyFinger, { letter: letter.toUpperCase() })} value={fingerChanges} onChange={setFingerChanges} />
      <Counter ui={ui} label={ui.tallyGlance} value={glances} onChange={setGlances} />
      <p className="blog-figure-hint">
        {ui.tallyNote}{" "}
        <button type="button" className="blog-link-button" onClick={() => { setFingerChanges(0); setGlances(0); }}>
          {ui.reset}
        </button>
      </p>
    </>
  );
}

function AttemptsFigure({ ui, lang, target, scenarios }: { ui: Ui; lang: SiteLanguage; target: string; scenarios: readonly (readonly string[])[] }) {
  const [scenario, setScenario] = useState(0);
  const [count, setCount] = useState(scenarios[0]!.length);
  const presses = scenarios[scenario]!;
  const steps = attemptSteps(target, presses);
  const now = count ? steps[count - 1] : undefined;
  const done = now?.done ?? 0;
  const label = (keys: readonly string[]) => keys.map((k) => (k === BACKSPACE ? "⌫" : k.toUpperCase())).join(" ");
  const result = { correct: ui.resultCorrect, miss: ui.resultMiss, ignored: ui.resultIgnored };
  return (
    <>
      <Chips label={ui.presses} options={scenarios.map((keys, i) => ({ id: String(i), label: label(keys) }))} value={String(scenario)} onChange={(id) => { if (id === null) return; setScenario(Number(id)); setCount(scenarios[Number(id)]!.length); }} />
      <p className="blog-attempt-word" aria-hidden="true">
        {[...target].map((ch, i) => (
          <span key={i} className={i < done ? "done" : i === done ? "cursor" : ""}>{ch}</span>
        ))}
      </p>
      <ol className="blog-attempt-list">
        {steps.map((step, i) => (
          <li key={i} className={`${step.result}${i < count ? "" : " later"}`}>
            <kbd>{step.key === BACKSPACE ? "⌫ Backspace" : step.key.toUpperCase()}</kbd> <span>{i < count ? result[step.result] : ""}</span>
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

function RecallFigure({ ui, letters }: { ui: Ui; letters: string }) {
  const [letter, setLetter] = useState(letters[0]!);
  const [guess, setGuess] = useState<{ row: number; index: number } | null>(null);
  const [shown, setShown] = useState(false);
  const answer = recallPlace(letter)!;
  const rowName = [ui.rowTop, ui.rowMiddle, ui.rowBottom];
  const place = (p: { row: number; index: number }) => fill(ui.place, { row: rowName[p.row]!, n: p.index + 1 });
  return (
    <>
      <Chips label={ui.highlight} options={[...letters].map((ch) => ({ id: ch, label: fill(ui.find, { letter: ch.toUpperCase() }) }))} value={letter} onChange={(id) => { if (!id) return; setLetter(id); setGuess(null); setShown(false); }} />
      <p className="blog-figure-hint">{ui.guessHint}</p>
      <div className="blog-recall" role="group" aria-label={ui.grid}>
        {RECALL_ROWS.map((row, r) => (
          <div key={r} className="blog-recall-row" role="group" aria-label={rowName[r]}>
            {[...row].map((ch, i) => {
              const picked = guess?.row === r && guess.index === i;
              const right = shown && answer.row === r && answer.index === i;
              return (
                <button key={i} type="button" className={`blog-recall-box${right ? " right" : ""}`} aria-pressed={picked} aria-label={place({ row: r, index: i })} onClick={() => setGuess({ row: r, index: i })}>
                  {shown ? ch.toUpperCase() : ""}
                </button>
              );
            })}
          </div>
        ))}
      </div>
      <p className="blog-figure-answer" aria-live="polite">
        {guess ? fill(ui.yourGuess, { place: place(guess) }) : " "}
        {shown ? ` · ${fill(ui.answer, { letter: letter.toUpperCase(), place: place(answer) })}` : ""}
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
      {visual.kind === "fingers" && <FingerQuiz ui={ui} layout={visual.layout} letters={visual.letters} />}
      {visual.kind === "keys" && <KeysFigure ui={ui} lang={lang} visual={visual} captions={captions} />}
      {visual.kind === "return" && <ReturnFigure ui={ui} sentence={visual.sentence} />}
      {visual.kind === "tally" && <TallyFigure ui={ui} text={visual.text} letter={visual.letter} />}
      {visual.kind === "attempts" && <AttemptsFigure ui={ui} lang={lang} target={visual.target} scenarios={visual.scenarios} />}
      {visual.kind === "recall" && <RecallFigure ui={ui} letters={visual.letters} />}
      {ownCaption && captions.filter(Boolean).length > 0 && <figcaption>{captions.join(" · ")}</figcaption>}
    </figure>
  );
}


/**
 * A plain field to type an article's examples in, where it says "type this in an editor": what is typed stays in the page's memory
 * (never stored or sent, D202 allows no other free text) and a button clears it.
 */
export function TypePad({ lang, sample }: { lang: SiteLanguage; sample?: string }) {
  const ui = blogUi(lang);
  const id = useId();
  const [text, setText] = useState("");
  const status = sample ? copyProgress(sample, text) : "partial";
  return (
    <div className="blog-pad">
      <label htmlFor={id}><i className="pi pi-keyboard" aria-hidden="true" /> {ui.padLabel}</label>
      <textarea id={id} rows={sample && sample.length > 90 ? 5 : 3} value={text} onChange={(e) => setText(e.target.value)} spellCheck={false} autoCorrect="off" autoCapitalize="off" autoComplete="off" />
      {sample && <output htmlFor={id}>{status === "complete" ? ui.padMatch : typeof status === "number" ? fill(ui.padDiff, { n: status }) : ""}</output>}
      <div className="blog-pad-bar">
        <span>{ui.padHint}</span>
        <span className="blog-pad-count" aria-live="polite">{fill(ui.padCount, { count: [...text.normalize("NFC")].length })}</span>
        <button type="button" className="btn" onClick={() => setText("")} disabled={!text}>
          <i className="pi pi-eraser" aria-hidden="true" /> {ui.padClear}
        </button>
      </div>
    </div>
  );
}
