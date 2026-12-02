import type { TypingKeysResult } from "@typeguru/contracts";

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


/** A pre-migration report can be the only record of a letter that was shown as newly open. */
export async function legacyOpenedLetters(row: Record<string, unknown> | undefined): Promise<string[]> {
  if (!row?.last_lesson_id || row.last_report_lesson !== row.last_lesson_id || typeof row.last_report_json !== "string") return [];
  try {
    const report = await unpackReport<TypingKeysResult>(row.last_report_json);
    return report.keys.filter((key) => key.included && /^[a-zа-я]$/u.test(key.letter)).map((key) => key.letter);
  } catch {
    return [];
  }
}
