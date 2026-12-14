// Rebuild the Spanish word list from FrequencyWords and verify spellings with RLA-ES.
// Usage: node scripts/build-spanish-data.mjs path/to/es_50k.txt path/to/lexicon [--model]
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const [input, lexicon, option] = process.argv.slice(2);
if (!input || !lexicon || (option && option !== "--model")) {
  throw new Error("Pass the FrequencyWords Spanish input file and the directory containing nspell and dictionary-es, optionally followed by --model");
}
const requireLexicon = createRequire(resolve(lexicon, "package.json"));
const { default: dictionary } = await import(pathToFileURL(requireLexicon.resolve("dictionary-es")).href);
const spelling = requireLexicon("nspell")(dictionary);
const content = new URL("../content/typing/", import.meta.url);
const file = (name) => new URL(name, content);
const decode = (word) => [...word].map((_, i, chars) => chars[(23 * i + 13) % chars.length]).join("");
const blocked = new Set([
  ...JSON.parse(readFileSync(file("models/blacklist-es.json"), "utf8")).map(decode),
  ...readFileSync(file("obscene-es.txt"), "utf8").trim().split(/\r?\n/),
]);
// A spelling checker also accepts some proper names, acronyms and loan spellings. Leave these out of practice.
const foreign = new Set(["home", "miss", "time", "yes", "york", ...("sr sra km ss cm kg vs ben san pat cal ed ji gil kit seo che tac rae tao ka ye ne ju etc ice kan qu uf uy in is rita vera jane pepe luis juan paulo bruce celia apolo judas times show shows flash cross light tour chat test club golf hope grey gong sida capone teresa castro hale joda jodan cago guarra").split(" ")]);
// These ordinary Spanish forms are absent from the pinned spelling-checker output.
const reviewed = new Set(["pingüino", "pingüinos"]);
// Names, surnames, abbreviations, foreign words and misspelled accents that the spelling checker lets through.
for (const word of "ésto éso pié dí franklin gilbert newton maxwell watts grant yang troy rob pete ali dom cap art srta her der reg cho james pedro maría luisa adán moisés japón áfrica francisco jorge ramón enrique diego garcía california montana virginia carolina charles henry simón salomón napoleón césar víctor martín mateo rodrigo santiago carmen patricia cristina".split(" ")) foreign.add(word);
const goal = (word) => word.replace(/[áéíóúü]/g, (ch) => ({ á: "a", é: "e", í: "i", ó: "o", ú: "u", ü: "u" })[ch]);
for (const word of [...blocked]) blocked.add(goal(word));
const words = new Map();
for (const row of readFileSync(input, "utf8").normalize("NFC").split(/\r?\n/)) {
  const [word, count] = row.trim().split(/\s+/);
  if (!/^[a-zñáéíóúü]{2,16}$/.test(word) || blocked.has(goal(word)) || words.has(word)) continue;
  if (foreign.has(word) || !/[aeiouáéíóúü]/.test(word) || (!reviewed.has(word) && !spelling.correct(word))) continue;
  words.set(word, Number(count));
  if (words.size === 16000) break;
}
if (words.size !== 16000) throw new Error("The filtered Spanish corpus contains fewer than 16,000 words");

// Keep the deployed model by default because it also defines the order in which training keys open.
if (option === "--model") writeModel(words);
writeFileSync(file("words-es.txt"), [...words.keys()].join("\n") + "\n");
console.log(words.size + " Spanish words");

// An order-three model predicts the next character from the preceding two.
// Pseudo-words use base keys. Dictionary words retain their original spelling.
function writeModel(words) {
  const alphabet = " abcdefghijklmnñopqrstuvwxyz";
  const n = alphabet.length;
  const segments = Array.from({ length: n * n }, () => new Float64Array(n));
  for (const [word, count] of words) {
    const chars = [..."  " + goal(word) + " "].map((ch) => alphabet.indexOf(ch));
    for (let i = 2; i < chars.length; i++) {
      segments[chars[i - 2] * n + chars[i - 1]][chars[i]] += Math.sqrt(count);
    }
  }
  const bytes = [...Buffer.from("6b657962722e636f6d", "hex"), 3, n];
  for (const ch of alphabet) bytes.push(ch.charCodeAt(0) >> 8, ch.charCodeAt(0) & 255);
  for (const segment of segments) {
    const max = Math.max(...segment);
    const entries = [...segment.entries()].filter(([, weight]) => weight > 0);
    bytes.push(entries.length);
    for (const [i, weight] of entries) bytes.push(i, Math.max(1, Math.round(255 * weight / max)));
  }
  for (const ch of alphabet.slice(1)) {
    if (![...words.keys()].some((word) => goal(word).includes(ch))) throw new Error("Missing training key " + ch);
  }
  writeFileSync(file("models/model-es.data"), Buffer.from(bytes));
}
