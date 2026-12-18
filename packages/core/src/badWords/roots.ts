/**
 * D197: word roots a generated practice word (the phonetic model's pseudo-word) must not contain. Small on purpose: it is bundled into the page
 * (offline practice generates words in the browser) and is checked for every generated word. A pseudo-word only needs to look harmless, so
 * the roots are matched anywhere in the word (a rejected word is simply generated again); the full list in ./words.ts is not used here.
 */

/** roots refused anywhere in a word */
const ANYWHERE = [
  // English
  "fuck", "cunt", "nigg", "shit", "slut", "whore", "dick", "cock", "twat", "wank", "piss", "fag", "porn", "rape", "tits", "penis", "bitch", "anus",
  // Spanish
  "puta", "puto", "polla", "mierd", "joder", "verga", "pendej", "cabron", "maric", "follar", "chocho", "gilipoll",
  // Russian (ё is folded to е before the check)
  "хуй", "хуе", "хуя", "хуи", "пизд", "пезд", "бля", "ебан", "ебат", "ебло", "ебуч", "залуп", "пидор", "пидар", "пидр", "мудак", "мудил", "шлюх", "жоп",
  "суки", "сучк", "сучар", "дроч", "гандон", "гондон", "говн", "дерьм", "ублюд",
];
/** roots refused only at the start of a word (inside a word they are ordinary: "artículo", "небо") */
const AT_START = ["culo", "еб", "сука"];

/** true when a generated word contains a rude root */
export function isRudeWord(word: string): boolean {
  const w = word.toLowerCase().replace(/ё/g, "е");
  return ANYWHERE.some((r) => w.includes(r)) || AT_START.some((r) => w.startsWith(r));
}
