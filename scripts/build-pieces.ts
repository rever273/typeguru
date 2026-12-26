// npx tsx scripts/build-pieces.ts path/to/lexicon [en ru es de fr pt]
//   path/to/lexicon holds the dictionary-* packages (dictionary-es@4.0.0 and those of scripts/word-lists; local build inputs, not bundled); the other sources are downloaded once into
//   var/reference/wordlists (git-ignored).
// Builds content/typing/pieces-<lang>.txt, the data of made-up words (packages/core/src/pseudoWords.ts), five lines:
//   1-3  the pieces that start, fill and end a word, cut from content/typing/words-*.txt (word-pieces.ts)
//   4    the rude roots as numbers (packages/core/src/badWords/roots.ts)
//   5    a filter of the known words the pieces could spell, so that no made-up word is a real one: words of large dictionaries, forms seen
//        often in subtitles (names, slang) and the listed rude words. Sources and licences: THIRD_PARTY_NOTICES.md
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { TYPING_LANGUAGES, type TypingLanguage } from "../packages/contracts/src/index.js";
import { SIGN_WORDS } from "../packages/core/src/badWords/words.js";
import { pseudoRoots } from "../packages/core/src/badWords/roots.js";
import { baseLetters, filterBits, foldedRoot, foldSpelling, PseudoWords, rootHash, shapeFault } from "../packages/core/src/pseudoWords.js";
import { hunspellForms } from "./hunspell.js";
import type { WordListSource } from "./word-lists/types.js";
import { cutPieces } from "./word-pieces.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cache = path.join(root, "var", "reference", "wordlists");
const content = path.join(root, "content", "typing");
const SCOWL = "http://app.aspell.net/create?max_size=80&spelling=US&spelling=GBs&spelling=GBz&spelling=AU&max_variant=2&diacritic=strip&special=hacker&download=wordlist&encoding=utf-8&format=inline";
const FREQUENCIES = "https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018";
/** a form of the subtitles counts as known from so many occurrences; rarer ones are mostly typing mistakes */
const SEEN = 100;
/** the filter: bits per word (more bits, fewer innocent words refused) and its largest size in bytes */
const BITS_PER_WORD = 6;
const MAX_FILTER_BYTES = 28 * 1024;

async function source(name: string, url: string, encoding = "utf-8"): Promise<string> {
  const file = path.join(cache, name);
  if (!existsSync(file)) {
    mkdirSync(cache, { recursive: true });
    const res = await fetch(url);
    if (!res.ok) throw new Error(`download failed: ${name} ${res.status}`);
    writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  }
  return new TextDecoder(encoding).decode(readFileSync(file));
}
const lines = (text: string) => text.split(/\r?\n/);

/** the languages made with scripts/build-word-list.ts say there what they are made of */
const wordSource = async (lang: TypingLanguage): Promise<WordListSource> => ((await import(`./word-lists/${lang}.ts`)) as { source: WordListSource }).source;
const FULL_COUNTS: ReadonlySet<TypingLanguage> = new Set(["en", "ru"]);

async function dictionary(lang: TypingLanguage, lexicon: string): Promise<Iterable<string>> {
  if (lang === "en") {
    const text = await source("scowl-80.txt", SCOWL);
    return lines(text.slice(text.indexOf("---") + 3));
  }
  if (lang === "ru") return lines(await source("ru_dict.txt", "https://raw.githubusercontent.com/danakt/russian-words/master/russian.txt", "windows-1251"));
  if (lang === "es") return hunspellForms(path.join(lexicon, "node_modules", "dictionary-es"));
  const own = await wordSource(lang);
  return hunspellForms(path.join(lexicon, "node_modules", own.dictionary), { capitals: own.capitals });
}

async function build(lang: TypingLanguage, lexicon: string): Promise<void> {
  const words = lines(readFileSync(path.join(content, `words-${lang}.txt`), "utf8").trim());
  const pieces = cutPieces(lang, words);
  const roots = [...new Set(pseudoRoots(lang).flatMap((entry) => {
    const exact = entry.replace("=", "");
    const folded = foldSpelling(exact);
    // a root that shrinks to two or three letters would refuse nearly everything
    const loose = !entry.startsWith("=") && (folded.length === exact.length || folded.replace(/[$^]/g, "").length > 3);
    return [rootHash(exact), ...(loose ? [rootHash(foldedRoot(exact))] : [])];
  }))];
  const head = [...pieces, roots.map((hash) => hash.toString(36)).join(" ")];
  // without its filter first: what the pieces can spell and the other rules let through
  const open = new PseudoWords(lang, [...head, `1 ${btoa("\0")}`].join("\n"), words, new Set(words));
  const known = new Set<string>();
  const add = (word: string, always = false): void => {
    const base = baseLetters(lang, word.trim().normalize("NFC").toLowerCase().replace(/ё/g, "е"));
    if (open.canSpell(base) && !shapeFault(lang, base) && (always || !open.refusal(base))) known.add(base);
  };
  for (const word of await dictionary(lang, lexicon)) add(word);
  const dictionaryWords = known.size;
  const folder = FULL_COUNTS.has(lang) || lang === "es" ? lang : (await wordSource(lang)).frequencies;
  const file = `${folder}_${FULL_COUNTS.has(lang) ? "full" : "50k"}.txt`;
  const counted = await source(file, `${FREQUENCIES}/${folder}/${file}`);
  for (const line of lines(counted)) {
    const [word, count] = line.split(" ");
    if (word && Number(count) >= SEEN) add(word);
  }
  const subtitleWords = known.size - dictionaryWords;
  const obscene = path.join(content, `obscene-${lang}.txt`);
  for (const word of [...SIGN_WORDS.flatMap((w) => w.split(" ")), ...(existsSync(obscene) ? lines(readFileSync(obscene, "utf8")) : [])]) {
    if (word.length < 3) continue;
    add(word, true);
    // the same word with one letter doubled reads the same
    for (let i = 0; i < word.length; i++) add(word.slice(0, i) + word[i]! + word.slice(i), true);
  }

  const bytes = Math.min(MAX_FILTER_BYTES, Math.ceil((known.size * BITS_PER_WORD) / 8));
  const count = Math.max(1, Math.round((bytes * 8 * Math.LN2) / known.size));
  const bits = new Uint8Array(bytes);
  for (const word of known) for (const bit of filterBits(word, bytes * 8, count)) bits[bit >> 3]! |= 1 << (bit & 7);
  const text = [...head, `${count} ${Buffer.from(bits).toString("base64")}`].join("\n") + "\n";
  writeFileSync(path.join(content, `pieces-${lang}.txt`), text);
  const set = bits.reduce((sum, byte) => sum + byte.toString(2).replaceAll("0", "").length, 0) / (bytes * 8);
  console.log(`pieces-${lang}.txt: ${Buffer.byteLength(text)} bytes; known words ${known.size} (dictionary ${dictionaryWords}, subtitles ${subtitleWords}), filter ${bytes} bytes, ${count} bits a word, refuses ${(100 * set ** count).toFixed(1)}% of the others; ${roots.length} root numbers`);
}

const [lexicon, ...chosen] = process.argv.slice(2);
if (!lexicon) throw new Error("Pass the directory whose node_modules holds the dictionaries");
for (const lang of TYPING_LANGUAGES) if (!chosen.length || chosen.includes(lang)) await build(lang, path.resolve(lexicon));
