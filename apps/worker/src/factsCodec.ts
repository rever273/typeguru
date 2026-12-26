/**
 * Compact encodings of the per-lesson raw facts (facts_version 2, D99). A finished lesson is about 2.1 KB with the v1 JSON arrays and a 4 KB page then
 * holds ONE row, so the arrays became strings: lossless (every number is a non-negative integer by the request schema), still valid JSON (the
 * json_valid checks of the table pass), and decoded to exactly the same facts. Version 1 rows (arrays) stay readable: the reader looks at the shape.
 *   letters v2: "e5:200,t4x1:210"   = letter, hits, [x misses], ":" mean ms        (v1 [[letter, hits, misses, meanMs], ...])
 *   pairs   v2: "th2:500,e-1:300!1" = pair, count, ":" total ms, [! errors]         (v1 [[pair, count, totalMs, errors], ...])
 *   keys    v2: {"open":"etaoin","focused":"e"}                                      (v1 "open": ["e","t",...])
 */
interface LetterFactRow {
  letter: string;
  hits: number;
  misses: number;
  meanMs: number;
}
interface PairFactRow {
  pair: string;
  count: number;
  totalMs: number;
  errors: number;
}

export const encodeLetters = (rows: readonly LetterFactRow[]): string => JSON.stringify(rows.map((k) => `${k.letter}${k.hits}${k.misses ? `x${k.misses}` : ""}:${k.meanMs}`).join(","));
export const encodePairs = (rows: readonly PairFactRow[]): string => JSON.stringify(rows.map((p) => `${p.pair}${p.count}:${p.totalMs}${p.errors ? `!${p.errors}` : ""}`).join(","));

// any letter: what may be stored is decided when a lesson is finished (validateCompletion). A list of letters here once lost ñ (D267)
const LETTER = /^(\p{L})(\d+)(?:x(\d+))?:(\d+)$/u;
const PAIR = /^([\p{L}-]{2})(\d+):(\d+)(?:!(\d+))?$/u;

/** v2 string or v1 array of arrays; anything else is "no facts" */
export function decodeLetters(parsed: unknown): LetterFactRow[] {
  if (typeof parsed === "string") {
    return parsed === "" ? [] : parsed.split(",").flatMap((e) => {
      const m = LETTER.exec(e);
      return m ? [{ letter: m[1]!, hits: Number(m[2]), misses: Number(m[3] ?? 0), meanMs: Number(m[4]) }] : [];
    });
  }
  return Array.isArray(parsed) ? (parsed as Array<[string, number, number, number]>).map(([letter, hits, misses, meanMs]) => ({ letter, hits, misses, meanMs })) : [];
}

export function decodePairs(parsed: unknown): PairFactRow[] {
  if (typeof parsed === "string") {
    return parsed === "" ? [] : parsed.split(",").flatMap((e) => {
      const m = PAIR.exec(e);
      return m ? [{ pair: m[1]!, count: Number(m[2]), totalMs: Number(m[3]), errors: Number(m[4] ?? 0) }] : [];
    });
  }
  return Array.isArray(parsed) ? (parsed as Array<[string, number, number, number]>).map(([pair, count, totalMs, errors]) => ({ pair, count, totalMs, errors })) : [];
}

export const encodeKeys = (open: readonly string[], focused: string | null): string => JSON.stringify({ open: open.join(""), focused });

/** the open letters of keys_json, whichever version wrote it */
export function decodeKeys(parsed: unknown): { open: string[]; focused: string | null } {
  const o = (parsed ?? {}) as { open?: unknown; focused?: unknown };
  const open = typeof o.open === "string" ? [...o.open] : Array.isArray(o.open) ? (o.open as string[]) : [];
  return { open, focused: typeof o.focused === "string" ? o.focused : null };
}
