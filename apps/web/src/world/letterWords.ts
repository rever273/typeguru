/**
 * The Easter egg "type what you see": words spelled with letter blocks in view. A word is a straight run of 3 or more letter blocks side by
 * side on one level, along x or along z; it may be read either way (the camera turns), so both readings count. Pure and local.
 */

export interface LetterCell {
  x: number;
  y: number;
  z: number;
  /** the letter, lower case a..z */
  ch: string;
}
export interface LetterWord {
  word: string;
  cells: LetterCell[];
}

export const WORD_MIN = 3;
/** the typed letters kept (a longer buffer only ever matches its own end) */
export const WORD_BUFFER = 24;

export function letterWords(cells: readonly LetterCell[], min = WORD_MIN): LetterWord[] {
  const out: LetterWord[] = [];
  const runs = (key: (c: LetterCell) => string, pos: (c: LetterCell) => number) => {
    const lines = new Map<string, LetterCell[]>();
    for (const c of cells) {
      const k = key(c);
      const line = lines.get(k);
      if (line) line.push(c);
      else lines.set(k, [c]);
    }
    for (const line of lines.values()) {
      line.sort((a, b) => pos(a) - pos(b));
      let start = 0;
      for (let i = 1; i <= line.length; i++) {
        if (i < line.length && pos(line[i]!) === pos(line[i - 1]!) + 1) continue;
        const run = line.slice(start, i);
        start = i;
        if (run.length < min) continue;
        const word = run.map((c) => c.ch).join("");
        out.push({ word, cells: run });
        const back = [...word].reverse().join("");
        if (back !== word) out.push({ word: back, cells: [...run].reverse() });
      }
    }
  };
  runs((c) => `${c.y}|${c.z}`, (c) => c.x);
  runs((c) => `${c.y}|${c.x}`, (c) => c.z);
  return out;
}

/** a word in view begins with this letter: the next letter tells whether it is being typed */
export const maybeWord = (letter: string, words: readonly LetterWord[]): boolean => words.some((w) => w.word.startsWith(letter));

/** what the typed letters do: `match` is the longest word they end with; `started`: they end with the first 2+ letters of a word */
export function typedWord(buffer: string, words: readonly LetterWord[]): { match?: LetterWord; started: boolean } {
  let match: LetterWord | undefined;
  let started = false;
  for (const w of words) {
    if (buffer.endsWith(w.word) && (!match || w.word.length > match.word.length)) match = w;
    for (let n = Math.min(w.word.length - 1, buffer.length); n >= 2 && !started; n--) if (w.word.startsWith(buffer.slice(-n))) started = true;
  }
  return { match, started };
}
