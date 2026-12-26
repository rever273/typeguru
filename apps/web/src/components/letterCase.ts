/**
 * A letter as the interface shows it: in capitals. ß stays as it is, as on the keys: its capital in JavaScript and in CSS is "SS"; so does the µ
 * of the Belgian and French boards, which would look like an M.
 */
const AS_IS = "ßµ";
export const capital = (letter: string): string => (AS_IS.includes(letter) ? letter : letter.toUpperCase());
/** a class for an element that shows one letter in capitals by CSS: it leaves such a letter alone */
export const letterClass = (letter: string | null | undefined): string => (letter && AS_IS.includes(letter) ? " as-is" : "");
