import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { TEST_MINUTES, type TestMinutes, type TestTyped } from "@typeguru/contracts";

/** the switches of one kind of text: the words and the books each keep their own */
type Form = Pick<TestTyped, "capitals" | "punctuation" | "numbers">;
/** the choice of the Test mode (D245): its own, apart from the settings of the lessons */
export interface TestText {
  kind: TestTyped["kind"];
  minutes: TestMinutes;
  words: Form;
  books: Form;
}

const KEY = "tg_test_choice";
/** the choice of this browser; at first a minute of plain words, and a book as it was printed */
export function readTestText(): TestText {
  let saved: Partial<TestText> = {};
  try { saved = (JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<TestText> | null) ?? {}; } catch { /* unavailable or damaged */ }
  const { words, books } = saved;
  return {
    kind: saved.kind === "books" ? "books" : "words",
    minutes: TEST_MINUTES.find((minutes) => minutes === saved.minutes) ?? 1,
    words: { capitals: words?.capitals === true, punctuation: words?.punctuation === true, numbers: words?.numbers === true },
    books: { capitals: books?.capitals !== false, punctuation: books?.punctuation !== false, numbers: books?.numbers !== false },
  };
}
export function saveTestText(text: TestText): void {
  try { localStorage.setItem(KEY, JSON.stringify(text)); } catch { /* unavailable: kept while the page is open */ }
}

/** where a passage comes from */
export interface BookSource {
  title: string;
  author: string;
  /** in the language of the book */
  chapter?: string;
}
/** author, book and chapter in one line */
export function useBookName(): (source: BookSource) => string {
  const { t } = useTranslation();
  return (source) => t("test.source", { title: source.title, author: source.author }) + (source.chapter ? ` (${source.chapter})` : "");
}

/**
 * The line under the head of the test: Words | Books, the minutes, and what the text has besides small letters.
 */
export function TestChoice({ text, books, onChange }: { text: TestText; books: boolean; onChange: (next: TestText) => void }) {
  const { t } = useTranslation();
  // `next` null: chosen already, a click must not begin the typing anew; neither a click nor a key press leaves the focus here: the next Space or Enter belongs to the text
  const button = (id: string, on: boolean, next: TestText | null, content: ReactNode, tip: string, label?: string) => (
    <button
      key={id}
      type="button"
      className={on ? "on" : ""}
      aria-pressed={on}
      aria-label={label}
      title={tip}
      data-testid={`test-${id}`}
      onMouseDown={(ev) => ev.preventDefault()}
      onClick={(ev) => { ev.currentTarget.blur(); if (next) onChange(next); }}
    >
      {content}
    </button>
  );
  const kind = (value: TestText["kind"], icon: string) =>
    button(`kind-${value}`, text.kind === value, text.kind === value ? null : { ...text, kind: value }, <><i className={`pi ${icon}`} aria-hidden="true" /> {t(`test.${value}Kind`)}</>, t(`test.${value}KindTip`));
  const form = text[text.kind];
  const part = (field: keyof Form, content: string, tip = t(`test.${field}Tip`)) => button(field, form[field], { ...text, [text.kind]: { ...form, [field]: !form[field] } }, content, tip, t(`test.${field}`));
  return (
    <div className="test-choice">
      {books && (
        <span className="test-switch" role="group" aria-label={t("test.textChoice")}>
          {kind("words", "pi-align-left")}
          {kind("books", "pi-book")}
        </span>
      )}
      <span className="test-switch test-length" role="group" aria-label={t("test.lengthChoice")}>
        <i className="pi pi-stopwatch" aria-hidden="true" />
        {TEST_MINUTES.map((minutes) => button(`minutes-${minutes}`, text.minutes === minutes, text.minutes === minutes ? null : { ...text, minutes }, minutes, t("test.minutesTip", { minutes }), t("test.minutes", { minutes })))}
        <span className="test-unit" aria-hidden="true">{t("test.minutesUnit")}</span>
      </span>
      <span className="test-switch test-form" role="group" aria-label={t("test.formChoice")}>
        {part("capitals", "Aa")}
        {part("punctuation", ".,!")}
        {part("numbers", "123", text.kind === "books" ? t("test.bookNumbersTip") : undefined)}
      </span>
    </div>
  );
}
