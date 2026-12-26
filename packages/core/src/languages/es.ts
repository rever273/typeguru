import type { LanguageRules } from "./types.js";

export const es: LanguageRules = {
  letterOrder: "easnildorctupmqbhvygjfzñxkw",
  vowels: "aeiou",
  // a word that is a sentence of its own gets both marks: ¡casa!, ¿casa?
  marksInBooks: { ".": 84.4, ",": 74, "¡!": 8.6, "¿?": 6.4, ";": 6, "-": 5.7, ":": 3.9, '""': 3, "()": 0.2 },
  // on the layouts of Spain and Latin America the circumflex, the grave accent and the tilde are dead keys or missing
  notTyped: "`~^№",
};
