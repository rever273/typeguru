import type { TypingKeysResult } from "@typeguru/contracts";
import type { OwnerState } from "@typeguru/core";

/**
 * The stored report of an owner's latest lesson (owner_state.last_report_json, kept so a repeated `complete` answers exactly the same) is 6-11 KB of
 * repetitive JSON, the biggest part of the state of a guest with a few lessons. It is stored deflated (deflate-raw, then base64) as a JSON STRING, so the
 * json_valid check holds; a plain JSON object written by an earlier version is read as before (D99). Costs well under a millisecond of CPU.
 */
async function run(data: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Response(new Blob([data]).stream().pipeThrough(stream as unknown as ReadableWritablePair<Uint8Array, Uint8Array>));
  return new Uint8Array(await out.arrayBuffer());
}

const toBase64 = (bytes: Uint8Array): string => {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

/** the text to store for a report given as JSON text */
export async function packReport(json: string): Promise<string> {
  return JSON.stringify(toBase64(await run(new TextEncoder().encode(json), new CompressionStream("deflate-raw"))));
}

/** the report object of a stored value (packed, or plain JSON of an earlier version) */
export async function unpackReport<T>(stored: string): Promise<T> {
  const parsed: unknown = JSON.parse(stored);
  if (typeof parsed !== "string") return parsed as T;
  const bytes = Uint8Array.from(atob(parsed), (c) => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(await run(bytes, new DecompressionStream("deflate-raw")))) as T;
}


const LETTER = /^[a-zñа-я]$/u;

/** the letters a stored state of any version says have ever been open */
export function openLettersOf(row: Record<string, unknown> | undefined): string[] {
  if (typeof row?.state_json !== "string") return [];
  try {
    const { o } = JSON.parse(row.state_json) as { o?: unknown };
    return Array.isArray(o) ? o.filter((letter): letter is string => typeof letter === "string" && LETTER.test(letter)) : [];
  } catch {
    return [];
  }
}

/** what the owner's row held before a rebuild (OwnerState.before); a rebuild that starts again keeps what the first one started from */
export function figuresBefore(row: Record<string, unknown> | undefined): NonNullable<OwnerState["before"]> {
  let kept: unknown[] = [];
  try {
    const { f } = JSON.parse(String(row?.state_json ?? "{}")) as { f?: unknown };
    // an array of numbers here only: the states before format 4 had no such field
    if (Array.isArray(f) && f.length === 5) kept = f;
  } catch {
    // a state that does not parse has nothing to keep
  }
  const larger = (i: number, column: string): number => Math.max(Number(row?.[column] ?? 0) || 0, Number(kept[i] ?? 0) || 0);
  return [larger(0, "lessons_done"), larger(1, "best_wpm"), larger(2, "best_accuracy"), larger(3, "best_streak"), larger(4, "chars_total")];
}

/** A pre-migration report can be the only record of a letter that was shown as newly open. */
export async function legacyOpenedLetters(row: Record<string, unknown> | undefined): Promise<string[]> {
  if (!row?.last_lesson_id || row.last_report_lesson !== row.last_lesson_id || typeof row.last_report_json !== "string") return [];
  try {
    const report = await unpackReport<TypingKeysResult>(row.last_report_json);
    return report.keys.filter((key) => key.included && LETTER.test(key.letter)).map((key) => key.letter);
  } catch {
    return [];
  }
}

/** ... and joins the letters of the state it belongs to (a state without a training history only) */
export async function recoverReportedOpen(state: OwnerState, row: Record<string, unknown> | undefined): Promise<void> {
  if (state.training.count || !state.lastLessonId || row?.last_lesson_id !== state.lastLessonId) return;
  for (const key of await legacyOpenedLetters(row)) if (!state.openEver.includes(key)) state.openEver.push(key);
}
