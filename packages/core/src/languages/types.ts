/** What the lessons need to know about one typing language, besides its profile (contracts, typingProfiles.ts) and its word data (content/typing). */
export interface LanguageRules {
  /** the order Key Builder opens the letters in: every letter of the alphabet once (the rules are in ../letterOrder.ts) */
  letterOrder: string;
  /** the letters that count as vowels in a made-up word */
  vowels: string;
  /**
   * How often a mark comes in 1000 words of the public-domain books of the Test mode, counted by private/scripts/count-marks.mjs (D252). Quotes
   * and brackets are counted by the pair, and so are the marks that open and close a sentence (`¡!`)
   */
  marksInBooks: Readonly<Record<string, number>>;
  /** the marks the usual system layouts of the language do not type, or only as a dead key; an apostrophe here also keeps it out of the books */
  notTyped: string;
  /** short words lose their vowel before the next word (l'homme): the books keep such sentences, with a space for the apostrophe when marks are off */
  elision?: true;
}
