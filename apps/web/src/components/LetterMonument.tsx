import { useState } from "react";
import { capital } from "./letterCase";

/** Cyrillic letters drawn like a Latin one share its picture */
const LIKE: Readonly<Record<string, string>> = { а: "a", в: "b", е: "e", ё: "e", к: "k", м: "m", н: "h", о: "o", р: "p", с: "c", т: "t", х: "x" };

/** the picture of a letter as the marble monument of TypeWorld (public/blocks) */
export function monumentOf(letter: string): string {
  const lower = letter.toLowerCase();
  const ch = LIKE[lower] ?? lower;
  return `/blocks/letter_${/^[a-z]$/.test(ch) ? ch : `u${ch.codePointAt(0)!.toString(16).padStart(4, "0")}`}.webp`;
}

/**
 * Newly opened letters as monuments that drop onto their place one after another; the text beside them names the letters. A letter without a picture
 * (a language added later) is shown as an ordinary key.
 */
export function LetterMonuments({ letters, size }: { letters: readonly string[]; size: number }) {
  const [missing, setMissing] = useState<readonly string[]>([]);
  return (
    <span className="letter-monuments" aria-hidden="true">
      {letters.map((letter, i) => missing.includes(letter)
        ? <span key={letter} className="letter-plain" style={{ width: size * 0.7, height: size * 0.7, fontSize: size * 0.42 }}>{capital(letter)}</span>
        : <img key={letter} src={monumentOf(letter)} alt="" width={size} height={size} style={{ animationDelay: `${i * 160}ms` }} onError={() => setMissing((all) => [...all, letter])} />)}
    </span>
  );
}
