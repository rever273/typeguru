import type { TestBook, TypingLanguage } from "@typeguru/contracts";
import { pickPassage, type BookIndex, type BookPart, type Rng } from "@typeguru/core";
import type { Env } from "./env.js";

/**
 * The books of the Test mode (D236). They are static files of the site (/books/, copied from private/books by the web build): a start reads one part
 * of about 40 KB, so the library can grow without a heavier Worker. A build without them simply has no Books kind.
 */

/** reads one JSON file of /books/; null when there is none */
export type BookFiles = (env: Env, name: string) => Promise<unknown>;

export const assetBooks: BookFiles = async (env, name) => {
  if (!env.ASSETS) return null;
  try {
    // the host means nothing to the site's files, but the development server refuses (403) any it does not know
    const res = await env.ASSETS.fetch(new Request(`http://localhost/books/${name}`));
    // a missing file is answered with the 404 page (or, in development, with the app's page)
    if (!res.ok || !res.headers.get("Content-Type")?.includes("json")) { await res.body?.cancel(); return null; }
    return await res.json();
  } catch (error) {
    console.error(JSON.stringify({ books: "not read", name, error: String(error).slice(0, 200) }));
    return null;
  }
};

/** the index belongs to the deployed version, so one that was read is kept while the isolate lives; a failed read is tried again */
const indexes = new WeakMap<BookFiles, BookIndex>();

/** the books of a layout; empty when the site has none */
async function booksOf(files: BookFiles, env: Env, lang: TypingLanguage): Promise<NonNullable<BookIndex[TypingLanguage]>> {
  let index = indexes.get(files);
  if (!index) {
    const read = (await files(env, "index.json")) as BookIndex | null;
    if (!read) return [];
    indexes.set(files, (index = read));
  }
  return index[lang] ?? [];
}

/**
 * A random passage of about each of the lengths (from the shortest), all of one book where it has them: any book of the layout is as likely as another,
 * long or short. One with a number brings a second passage without numbers. A length that no part can give repeats the passage before it. Null without books.
 */
export async function randomPassages(files: BookFiles, env: Env, lang: TypingLanguage, lengths: readonly number[], random: Rng): Promise<TestBook[] | null> {
  const books = await booksOf(files, env, lang);
  const found: Array<TestBook | undefined> = lengths.map(() => undefined);
  const complete = (book: TestBook | undefined) => book && (book.numberless || !/\d/u.test(book.text));
  // another part only when one could not be read or has no passage of some length
  for (let i = 0; i < 5 && books.length > 0 && !found.every(complete); i++) {
    const book = books[Math.floor(random() * books.length)]!;
    const part = (await files(env, `${lang}/${book.id}-${Math.floor(random() * book.parts)}.json`)) as BookPart | null;
    if (!part) continue;
    const take = (length: number, numbers: boolean) => {
      const passage = pickPassage(part, lang, length, random, numbers);
      return passage ? { title: part.title, author: part.author, ...passage } : undefined;
    };
    lengths.forEach((length, k) => {
      found[k] ??= take(length, true);
      const passage = found[k];
      if (passage && !complete(passage)) passage.numberless = take(length, false);
    });
  }
  let last = found.find(Boolean);
  return last ? found.map((passage) => (last = passage ?? last!)) : null;
}
