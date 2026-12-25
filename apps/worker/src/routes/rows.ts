/** What a row of D1 looks like before its columns are checked, and the numbers in it. */
export type Row = Record<string, unknown>;

/** a column as a number; nothing counts as 0 */
export const n = (v: unknown): number => Number(v ?? 0);
