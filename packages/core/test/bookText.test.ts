import { describe, expect, it } from "vitest";
import { bookCharacters, bookTokens, pickPassage, type BookForm, type BookPart } from "../src/index.js";

const PRINTED: BookForm = { capitals: true, punctuation: true };
const PLAIN: BookForm = { capitals: false, punctuation: false };
const FORMS: BookForm[] = [PRINTED, PLAIN, { capitals: true, punctuation: false }, { capitals: false, punctuation: true }];
const text = (tokens: Array<{ text: string }> | null) => tokens?.map((t) => t.text).join(" ") ?? null;
const rng = (seed: number) => () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);

const part: BookPart = {
  title: "A Book",
  author: "A. Writer",
  runs: [
    ["The lamp was lit.", "“Come in,” said Mr. Hart, “and shut the door - quickly!”", "“I'll stay here.", "I like the rain,” she said.", "Nobody spoke for a well-known reason (it was late)."],
    ["He paid 12 pounds for it.", "It was a very long road that went over the hills and through the woods and past the old mill and along the river until at last it came down to the sea."],
  ],
  chapters: [[0, "Chapter I. The Lamp"], [1, "Chapter II"]],
};

describe("books of the Test mode (D236)", () => {
  it("shows the text as printed with keys of the layout only", () => {
    expect(text(bookTokens(part.runs[0]![1]!, "en", PRINTED))).toBe('"Come in," said Mr. Hart, "and shut the door - quickly!"');
    expect(text(bookTokens("¿Qué? “Sí”, dijo Ana.", "es", PRINTED))).toBe('¿Qué? "Sí", dijo Ana.');
  });

  it("leaves no capital and no mark when they are switched off, each on its own", () => {
    const s = part.runs[0]![1]!;
    expect(text(bookTokens(s, "en", PLAIN))).toBe("come in said mr hart and shut the door quickly");
    expect(text(bookTokens(s, "en", { capitals: true, punctuation: false }))).toBe("Come in said Mr Hart and shut the door quickly");
    expect(text(bookTokens(s, "en", { capitals: false, punctuation: true }))).toBe('"come in," said mr. hart, "and shut the door - quickly!"');
    expect(text(bookTokens(part.runs[0]![4]!, "en", PLAIN))).toBe("nobody spoke for a well known reason it was late");
    expect(text(bookTokens("- Нет, - сказал он. - Кое-кто ушёл".replace("ё", "е"), "ru", PLAIN))).toBe("нет сказал он кое кто ушел");
  });

  it("refuses what would be a wrong word, an open quote or a character without a key", () => {
    // "I'll" is not "ill", and 1,000 is not "1 000"
    expect(bookTokens("I'll go.", "en", PLAIN)).toBeNull();
    for (const bad of ["He paid 1,000 pounds.", "At 5:30 he left.", "Pages 12-14."]) expect(bookTokens(bad, "en", PLAIN), bad).toBeNull();
    expect(bookTokens("Был 41-й год.", "ru", PLAIN)).toBeNull();
    expect(bookTokens("“I stay.", "en", PRINTED)).toBeNull();
    expect(bookTokens("I stay,” she said.", "en", PRINTED)).toBeNull();
    for (const bad of ["dash – here", "dash — here", "dots…", "zero\u200bwidth", "soft\u00adhyphen", "‘one’", "caf\ufffd", "привет"]) expect(bookTokens(bad, "en", PRINTED), bad).toBeNull();
    expect(bookTokens("ещё", "ru", PRINTED)).toBeNull();
    expect(bookTokens("д'Артаньян", "ru", PRINTED)).toBeNull();
    expect(bookTokens("... !", "en", PLAIN)).toBeNull();
  });

  it("picks sentences in a row, near the wanted length, that can be shown in every form, with their chapter", () => {
    for (let seed = 1; seed < 60; seed++) {
      const found = pickPassage(part, "en", 60, rng(seed))!;
      const printed = found.text;
      expect(printed.length).toBeLessThan(60 * 1.35 + 1);
      for (const form of FORMS) {
        const allowed = bookCharacters("en", form);
        // the forms are made from the printed text, in the browser and again by the server
        for (const word of bookTokens(printed, "en", form)!) for (const ch of word.text) expect(allowed.has(ch), ch).toBe(true);
      }
      expect(text(bookTokens(printed, "en", PRINTED))).toBe(printed);
      expect(found.chapter).toBe(/^(He paid|It was)/.test(printed) ? "Chapter II" : "Chapter I. The Lamp");
    }
    expect(pickPassage({ ...part, runs: [["Short."], part.runs[1]!] }, "en", 60, rng(1))!.chapter).toBe("Chapter II");
    expect(pickPassage({ ...part, chapters: undefined }, "en", 60, rng(1))).not.toHaveProperty("chapter");
  });

  it("keeps the numbers of the story without its marks", () => {
    expect(text(bookTokens("In 1928, at 5 o clock, he paid 12 pounds (or 13).", "en", PLAIN))).toBe("in 1928 at 5 o clock he paid 12 pounds or 13");
  });

  it("finds a passage without numbers on request", () => {
    const one: BookPart = { ...part, runs: [["He paid 12 pounds for the boat.", "The river was quiet that day.", "Nobody came to the old mill.", "It was 5 when he left."]] };
    for (let seed = 1; seed < 30; seed++) expect(pickPassage(one, "en", 55, rng(seed), false)?.text).toBe("The river was quiet that day. Nobody came to the old mill.");
    expect(pickPassage({ ...one, runs: [[one.runs[0]![0]!]] }, "en", 30, rng(1), false)).toBeNull();
  });

  it("leaves out a passage that could not lose its marks", () => {
    const said: BookPart = { ...part, runs: [["I don't know what it was that he saw there.", "He paid 1,200 pounds for the old boat on the river."]] };
    for (let seed = 1; seed < 20; seed++) expect(pickPassage(said, "en", 45, rng(seed))).toBeNull();
  });

  it("cuts a sentence that is far too long after a whole word", () => {
    const long: BookPart = { ...part, runs: [[part.runs[1]![1]!]] };
    const shown = pickPassage(long, "en", 60, rng(3))!.text;
    expect(shown.length).toBeLessThanOrEqual(60);
    expect(long.runs[0]![0]!.startsWith(`${shown} `)).toBe(true);
  });

  it("never gives a passage far shorter than wanted", () => {
    const short: BookPart = { ...part, runs: [["It just shows you."]] };
    for (let seed = 1; seed < 40; seed++) {
      expect(pickPassage(short, "en", 200, rng(seed))).toBeNull();
      const found = pickPassage(part, "en", 150, rng(seed));
      if (found) expect(found.text.length).toBeGreaterThanOrEqual(105);
    }
  });

  it("answers null for a part without a fitting text", () => {
    expect(pickPassage({ ...part, runs: [["“Open."]] }, "en", 60, rng(1))).toBeNull();
    expect(pickPassage({ ...part, runs: [] }, "en", 60, rng(1))).toBeNull();
  });
});
