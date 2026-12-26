/** The rude words of one typing language (../roots.ts joins them). "^" and "$" are the ends of a word. */
export interface RudeWords {
  /** pieces no made-up word may have, wide on purpose: a lost made-up word costs nothing. Letters as they are typed, without accents; "=" keeps one to its exact spelling */
  roots: readonly string[];
  /** patterns of real words that stay out of the word list: swearing, sexual acts and parts of the body, slurs, insults, sexual violence. Ordinary words that only look alike stay in */
  families: readonly string[];
}
