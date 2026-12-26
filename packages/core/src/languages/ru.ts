import type { LanguageRules } from "./types.js";

export const ru: LanguageRules = {
  letterOrder: "етанслоивмрпдыязкучьбгйжшхюэцщфъ",
  vowels: "аеиоуыэюя",
  marksInBooks: { ",": 133.7, ".": 100.9, "-": 36.9, "!": 12.5, "?": 10.4, ":": 7.7, '""': 5.5, ";": 2.9, "()": 0.3 },
  // the system layout has no apostrophe and none of the marks of Latin keyboards
  notTyped: "'[]{}<>`|&@#$~^",
};
