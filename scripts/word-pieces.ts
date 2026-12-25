// The three-letter pieces of made-up words (packages/core/src/pseudoWords.ts), cut from a word list. Pure: build-pieces.ts writes the files,
// a unit test makes them again and compares.
import { TYPING_PROFILES, type TypingLanguage } from "../packages/contracts/src/index.js";
import { baseLetters } from "../packages/core/src/pseudoWords.js";

/** a piece counts when so many different words have it in the same place, and both its letter pairs are in so many words */
export const pieceLimits = (words: number) => ({ piece: Math.max(5, Math.round(words * 0.0002)), pair: Math.max(10, Math.round(words * 0.0006)) });
/** frequencies are flattened by this power: 1 would follow real text more closely, with fewer different words */
const FLATTEN = 0.6;
/** a word counts as 1 / (rank + this), like the real words of a lesson (RANK_OFFSET of text.ts) */
const RANK_OFFSET = 1000;

/** three lines: pieces that start a word, stand inside it, end it. A record is two letters, then every third letter with its weight digit */
export function cutPieces(lang: TypingLanguage, words: readonly string[]): string[] {
  const alphabet = [...TYPING_PROFILES[lang].alphabet];
  const forms = [...new Set(words.map((word) => baseLetters(lang, word)))];
  const limits = pieceLimits(forms.length);
  const pairWords = new Map<string, number>();
  const places = [0, 1, 2].map(() => new Map<string, { words: number; weight: number }>());
  forms.forEach((word, rank) => {
    if (word.length < 3) return;
    for (const pair of new Set([...word].slice(1).map((ch, i) => word[i]! + ch))) pairWords.set(pair, (pairWords.get(pair) ?? 0) + 1);
    const counted = new Set<string>();
    const add = (place: number, piece: string) => {
      const at = places[place]!.get(piece) ?? { words: 0, weight: 0 };
      if (!counted.has(place + piece)) at.words++;
      counted.add(place + piece);
      at.weight += 1 / (rank + RANK_OFFSET);
      places[place]!.set(piece, at);
    };
    for (let i = 0; i + 3 <= word.length; i++) {
      const piece = word.slice(i, i + 3);
      if (i === 0) add(0, piece);
      if (i + 3 === word.length) add(2, piece);
      if (i > 0 && i + 3 < word.length) add(1, piece);
    }
  });
  const common = (pair: string) => (pairWords.get(pair) ?? 0) >= limits.pair;
  return places.map((found, place) => {
    const kept = [...found].filter(([piece, at]) => at.words >= limits.piece && common(piece.slice(0, 2)) && common(piece.slice(1)));
    const weights = new Map(kept.map(([piece, at]) => [piece, at.weight]));
    const top = Math.max(...weights.values());
    let line = "";
    for (const a of alphabet) for (const b of alphabet) {
      const thirds = alphabet.filter((c) => weights.has(a + b + c));
      if (!thirds.length) continue;
      // a starting piece is weighed against the commonest start, the others against all that may follow the same two letters
      const whole = place === 0 ? top : thirds.reduce((sum, c) => sum + weights.get(a + b + c)!, 0);
      line += a + b + thirds.map((c) => c + Math.min(9, Math.round(-Math.log2(weights.get(a + b + c)! / whole) * FLATTEN))).join("");
    }
    return line;
  });
}
