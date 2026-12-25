// Rebuild the Spanish word list from FrequencyWords and verify spellings with RLA-ES.
// Usage: npx tsx scripts/build-spanish-data.mjs path/to/es_50k.txt path/to/lexicon
// Afterwards build the pieces of made-up words again: scripts/build-pieces.ts.
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { hasBadWords } from "../packages/core/src/badWords/index.ts";
import { isUnfitWord } from "../packages/core/src/badWords/roots.ts";

const [input, lexicon] = process.argv.slice(2);
if (!input || !lexicon) {
  throw new Error("Pass the FrequencyWords Spanish input file and the directory containing nspell and dictionary-es");
}
const requireLexicon = createRequire(resolve(lexicon, "package.json"));
const { default: dictionary } = await import(pathToFileURL(requireLexicon.resolve("dictionary-es")).href);
const spelling = requireLexicon("nspell")(dictionary);
const content = new URL("../content/typing/", import.meta.url);
const file = (name) => new URL(name, content);
// A spelling checker also accepts some proper names, acronyms and loan spellings. Leave these out of practice.
const foreign = new Set(["home", "miss", "time", "yes", "york", ...("sr sra km ss cm kg vs ben san pat cal ed ji gil kit seo che tac rae tao ka ye ne ju etc ice kan qu uf uy in is rita vera jane pepe luis juan paulo bruce celia apolo judas times show shows flash cross light tour chat test club golf hope grey gong sida capone teresa castro hale joda jodan cago guarra").split(" ")]);
// These ordinary Spanish forms are absent from the pinned spelling-checker output.
const reviewed = new Set(["pingüino", "pingüinos"]);
// Names, surnames, abbreviations, foreign words and misspelled accents that the spelling checker lets through.
for (const word of "ésto éso pié dí franklin gilbert newton maxwell watts grant yang troy rob pete ali dom cap art srta her der reg cho james pedro maría luisa adán moisés japón áfrica francisco jorge ramón enrique diego garcía california montana virginia carolina charles henry simón salomón napoleón césar víctor martín mateo rodrigo santiago carmen patricia cristina".split(" ")) foreign.add(word);
const goal = (word) => word.replace(/[áéíóúü]/g, (ch) => ({ á: "a", é: "e", í: "i", ó: "o", ú: "u", ü: "u" })[ch]);
const words = new Map();
for (const row of readFileSync(input, "utf8").normalize("NFC").split(/\r?\n/)) {
  const [word, count] = row.trim().split(/\s+/);
  if (!/^[a-zñáéíóúü]{2,16}$/.test(word) || hasBadWords(word) || isUnfitWord(word) || isUnfitWord(goal(word)) || words.has(word)) continue;
  if (foreign.has(word) || !/[aeiouáéíóúü]/.test(word) || (!reviewed.has(word) && !spelling.correct(word))) continue;
  words.set(word, Number(count));
  if (words.size === 16000) break;
}
if (words.size !== 16000) throw new Error("The filtered Spanish corpus contains fewer than 16,000 words");

for (const ch of "abcdefghijklmnñopqrstuvwxyz") {
  if (![...words.keys()].some((word) => goal(word).includes(ch))) throw new Error("Missing training key " + ch);
}
writeFileSync(file("words-es.txt"), [...words.keys()].join("\n") + "\n");
console.log(words.size + " Spanish words");
