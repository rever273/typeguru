// npx tsx scripts/build-word-list.ts <lang> path/to/lexicon
//   path/to/lexicon holds the dictionary-* packages named in scripts/word-lists (npm install --prefix <it> --no-save --ignore-scripts ...).
// Builds content/typing/words-<lang>.txt: the commonest words of FrequencyWords that the dictionary knows and that fit a lesson. Afterwards
// build the pieces of made-up words again: scripts/build-pieces.ts. English, Russian and Spanish have older scripts of their own.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { TYPING_PROFILES, typingGoal, type TypingLanguage } from "../packages/contracts/src/index.js";
import { hasBadWords } from "../packages/core/src/badWords/index.js";
import { isUnfitWord } from "../packages/core/src/badWords/roots.js";
import { hunspellForms } from "./hunspell.js";
import type { WordListSource } from "./word-lists/types.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const [lang, lexicon] = process.argv.slice(2) as [TypingLanguage | undefined, string | undefined];
if (!lang || !lexicon || !Object.hasOwn(TYPING_PROFILES, lang)) throw new Error("usage: npx tsx scripts/build-word-list.ts <lang> <folder whose node_modules holds the dictionary>");
const { source } = (await import(`./word-lists/${lang}.ts`)) as { source: WordListSource };

const name = `${source.frequencies}_50k.txt`;
const cached = path.join(root, "var", "reference", "wordlists", name);
if (!existsSync(cached)) {
  const res = await fetch(`https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/${source.frequencies}/${name}`);
  if (!res.ok) throw new Error(`download failed: ${name} ${res.status}`);
  mkdirSync(path.dirname(cached), { recursive: true });
  writeFileSync(cached, Buffer.from(await res.arrayBuffer()));
}

const listed = (text: string) => new Set(text.normalize("NFC").split(/\s+/).filter(Boolean));
const [leftOut, added, kept] = [listed(source.leftOut), listed(source.added), listed(source.kept)];
const forms = hunspellForms(path.resolve(lexicon, "node_modules", source.dictionary), { capitals: source.capitals });
const LINKS = ["", "s", "n", "en", "es"];
/** two known words in one, the first of three letters or more, the second of four or more */
function isCompound(word: string): boolean {
  for (let cut = 3; cut <= word.length - 4; cut++) {
    if (!forms.has(word.slice(cut))) continue;
    const first = word.slice(0, cut);
    if (LINKS.some((link) => first.endsWith(link) && first.length - link.length >= 3 && forms.has(first.slice(0, first.length - link.length)))) return true;
  }
  return false;
}

const { alphabet, aliases } = TYPING_PROFILES[lang];
const typable = new Set([...alphabet, ...Object.keys(aliases)]);
const words = new Set<string>();
const refused: string[] = [];
for (const row of readFileSync(cached, "utf8").normalize("NFC").split(/\r?\n/)) {
  const word = row.split(/\s/)[0]!;
  if (word.length < 2 || word.length > 16 || ![...word].every((ch) => typable.has(ch)) || leftOut.has(word) || words.has(word)) continue;
  if (!added.has(word) && !forms.has(word) && !(source.compounds && isCompound(word))) continue;
  if (!kept.has(word) && (hasBadWords(word) || isUnfitWord(word, lang))) { refused.push(word); continue; }
  words.add(word);
  if (words.size === source.size) break;
}
if (words.size < source.size) throw new Error(`only ${words.size} words of ${source.size}: make the size smaller`);
for (const letter of alphabet) if (![...words].some((word) => [...word].some((ch) => typingGoal(lang, ch) === letter))) throw new Error(`no word has ${letter}`);
writeFileSync(path.join(root, "content", "typing", `words-${lang}.txt`), [...words].join("\n") + "\n");
console.log(`words-${lang}.txt: ${words.size} words; refused as rude (${refused.length}): ${refused.join(" ")}`);
