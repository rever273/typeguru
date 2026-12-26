import type { LanguageRules } from "./types.js";

export const fr: LanguageRules = {
  letterOrder: "esitnlarduopcmvéjfqbhgzèxyçàkw",
  vowels: "aeiouyéèà",
  marksInBooks: { ",": 91.4, ".": 77.9, "-": 18.1, "!": 11.5, "?": 7.8, ";": 6.2, ":": 5.3, '""': 3.4, "()": 0.1 },
  notTyped: "№",
  elision: true,
};
