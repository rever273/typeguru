/**
 * Level pacing of XP rule v2 (TG_006, D67): how many XP an average lesson pays under typing-keys-xp-v1 and v2 for synthetic learners with a given
 * share of wrong keys, and how many such lessons reach a level under curve-v3. The lesson texts are the real ones (the keybr model, the
 * word list); the wrong keys are drawn per character. Run: npx tsx scripts/measure-top.ts
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildKeyData, lessonText, lessonXpV1, lessonXpV2, offlineLessonTokens, totalForLevel } from "../packages/core/src/index.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const dir = path.join(root, "content", "typing");
const data = buildKeyData(readFileSync(path.join(dir, "keybr", "model-en.data")), JSON.parse(readFileSync(path.join(dir, "keybr", "blacklist-en.json"), "utf8")) as string[], readFileSync(path.join(dir, "words-en.txt"), "utf8"));

let seed = 11;
const random = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const order = data.lettersByFrequency;

// lessons with 6, 10, 14, 18, 22 and 26 keys open (the span of a learner's career)
const texts: Array<Array<{ text: string }>> = [];
for (let k = 6; k <= 26; k += 4) for (let i = 0; i < 40; i++) texts.push(offlineLessonTokens(data, order.slice(0, k), null, random));
const avgWords = texts.reduce((a, t) => a + t.length, 0) / texts.length;
const avgChars = texts.reduce((a, t) => a + lessonText(t).length, 0) / texts.length;
console.log(`lesson: ${avgWords.toFixed(1)} words, ${avgChars.toFixed(1)} characters on average (${texts.length} synthetic texts)`);

// lessons needed to reach a level under curve-v3, per share of wrong keys (the XP of a lesson is the average of the synthetic ones)
const LEVELS = [2, 5, 10, 20, 30, 50, 100];
const rows: string[] = [];
console.log("wrong keys per 100 | XP v1 | XP v2 | lessons to reach level " + LEVELS.join(" / "));
for (const per100 of [0, 2, 5, 8]) {
  const p = per100 / 100;
  let x1 = 0, x2 = 0, n = 0;
  for (const t of texts) {
    const errs = t.map((w, i) => {
      let e = 0;
      for (let c = 0; c < w.text.length + (i > 0 ? 1 : 0); c++) while (random() < p) e++;
      return e;
    });
    x1 += lessonXpV1(lessonText(t).length);
    x2 += lessonXpV2(errs);
    n++;
  }
  x1 /= n;
  x2 /= n;
  const lessons = LEVELS.map((l) => Math.round(totalForLevel(l) / x2));
  rows.push(`| ${per100} | ${x2.toFixed(1)} | ${lessons.join(" | ")} |`);
  console.log(`${String(per100).padStart(3)} | ${x1.toFixed(1).padStart(5)} | ${x2.toFixed(1).padStart(5)} | ${lessons.join(" / ")}`);
}
console.log(["", `| wrong keys per 100 | XP per lesson | ${LEVELS.map((l) => `level ${l}`).join(" | ")} |`, `|---|---|${LEVELS.map(() => "---").join("|")}|`, ...rows].join("\n"));
console.log(`\nXP to reach: ${LEVELS.map((l) => `level ${l} = ${totalForLevel(l)}`).join(", ")}`);
