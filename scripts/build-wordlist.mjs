// npm run typing:build-wordlist            English
// npm run typing:build-wordlist -- ru      Russian (frequencies: FrequencyWords OpenSubtitles 2018; valid words: danakt/russian-words;
//                                          ё is written as е, as on the on-screen keyboard; names and obscene words are dropped)
// Builds content/typing/words-en.txt for Key Builder: real English words (SCOWL/ESDB, Australian spelling, size 70) ranked by
// frequency (FrequencyWords, OpenSubtitles 2018). The two sources are downloaded once into var/reference/wordlists (git-ignored);
// only the derived list is published. Offensive words are dropped with keybr.com's English blacklist (content/typing/keybr/blacklist-en.json).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const cache = path.join(root, "var", "reference", "wordlists");
const SOURCES = {
  "scowl-au-70.txt":
    "http://app.aspell.net/create?max_size=70&spelling=AU&max_variant=0&diacritic=strip&special=hacker&download=wordlist&encoding=utf-8&format=inline",
  "en_full.txt": "https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/en/en_full.txt",
};
/** words seen fewer times than this in the subtitles corpus are mostly noise */
const MIN_COUNT = 20;
const MIN_LEN = 2;
const MAX_LEN = 14;
/** halves of contractions split by the subtitles tokenizer ("don't" -> "don"), not words on their own here */
const EXCLUDE = new Set(["don", "ain", "didn", "doesn", "isn", "wasn", "couldn", "shouldn", "wouldn", "hasn", "haven", "aren", "weren", "hadn", "mustn", "needn"]);

async function source(name, encoding = "utf8") {
  const file = path.join(cache, name);
  if (!existsSync(file)) {
    mkdirSync(cache, { recursive: true });
    const res = await fetch(SOURCES[name]);
    if (!res.ok) throw new Error(`download failed: ${name} ${res.status}`);
    writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  }
  return new TextDecoder(encoding).decode(readFileSync(file));
}

// keybr.com stores its blacklist scrambled (packages/keybr-phonetic-model/lib/blacklist/scramble.ts)
const unscramble = (w) => {
  const a = [...w];
  return a.map((_, i) => a[(23 * i + 13) % a.length]).join("");
};

// Russian
const RU_MIN_COUNT = 100;
const OBSCENE = /^(?:на|по|за|вы|у|от|раз|рас|при|до|о|об|с|из|не|ни|пере|про|вз|подъ|отъ|объ|разъ|съ)?(?:ху[йяеи]|пизд|еб(?:а|ис|уч|еш|ут|ет|ен|ну|ля|ищ)|бля(?:д|т|$)|мудак|мудач|мудил|залуп|гандон|пид[оа]р|шлюх|дроч|жоп|говн|суч?к[аиу]$|сучар)/;

async function russian() {
  SOURCES["ru_full.txt"] = "https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/ru/ru_full.txt";
  SOURCES["ru_dict.txt"] = "https://raw.githubusercontent.com/danakt/russian-words/master/russian.txt";
  const yo = (w) => w.replace(/ё/g, "е");
  // only the entries the dictionary writes in lower case: a capital one is a name
  const valid = new Set((await source("ru_dict.txt", "windows-1251")).split(/\r?\n/).filter((w) => /^[а-яё]+$/.test(w)).map(yo));
  const blacklist = new Set(JSON.parse(readFileSync(path.join(root, "content", "typing", "keybr", "blacklist-ru.json"), "utf8")).map(unscramble).map(yo));
  const words = new Set();
  for (const line of (await source("ru_full.txt")).split(/\r?\n/)) {
    const [raw, n] = line.split(" ");
    if (!raw || !(Number(n) >= RU_MIN_COUNT)) continue;
    const word = yo(raw);
    if (word.length < MIN_LEN || word.length > MAX_LEN || !valid.has(word) || blacklist.has(word) || OBSCENE.test(word)) continue;
    words.add(word);
  }
  writeFileSync(path.join(root, "content", "typing", "words-ru.txt"), [...words].join("\n") + "\n");
  // the pseudo-word generator must not invent an obscene word either: every obscene form of a length it can produce
  const obscene = [...valid].filter((w) => w.length >= 3 && w.length <= 11 && OBSCENE.test(w)).sort();
  writeFileSync(path.join(root, "content", "typing", "obscene-ru.txt"), obscene.join("\n") + "\n");
  console.log(`words-ru.txt: ${words.size} words; obscene-ru.txt: ${obscene.length}`);
}

if (process.argv[2] === "ru") {
  await russian();
  process.exit(0);
}

const scowlText = await source("scowl-au-70.txt");
const body = scowlText.slice(scowlText.indexOf("---") + 3);
const valid = new Set(body.split(/\r?\n/).filter((w) => /^[a-z]+$/.test(w)));
const blacklist = new Set(JSON.parse(readFileSync(path.join(root, "content", "typing", "keybr", "blacklist-en.json"), "utf8")).map(unscramble));

const words = [];
const seen = new Set();
for (const line of (await source("en_full.txt")).split(/\r?\n/)) {
  const [word, n] = line.split(" ");
  const count = Number(n);
  if (!word || !(count >= MIN_COUNT)) continue;
  if (word.length < MIN_LEN || word.length > MAX_LEN || !valid.has(word) || blacklist.has(word) || seen.has(word) || EXCLUDE.has(word)) continue;
  seen.add(word);
  words.push(word);
}

const out = path.join(root, "content", "typing", "words-en.txt");
writeFileSync(out, words.join("\n") + "\n");
console.log(`words-en.txt: ${words.length} words (of ${valid.size} SCOWL words), most frequent first`);
