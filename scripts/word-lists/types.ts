/** How the word list of one typing language is made (scripts/build-word-list.ts). */
export interface WordListSource {
  /** the npm package with the Hunspell dictionary, and the folder and file of FrequencyWords (content/2018/<frequencies>/<frequencies>_50k.txt) */
  dictionary: string;
  frequencies: string;
  size: number;
  /** the dictionary writes ordinary words with a capital too (German nouns); names have to be left out by hand then */
  capitals?: true;
  /** a word made of two known ones counts as known (German: "Geburtstag", with a linking s, n or en) */
  compounds?: true;
  /** names, abbreviations, foreign words, misspellings the dictionary lets through; separated by spaces */
  leftOut: string;
  /** good words the dictionary does not have */
  added: string;
  /** good words the shared filter of rude words refuses, as they are rude in another language only */
  kept: string;
}
