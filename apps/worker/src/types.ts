import type { BookFiles } from "./books.js";
import type { Auth } from "./auth.js";
import type { Env } from "./env.js";
import type { MergeTuning } from "./merge.js";
import type { RebuildOptions } from "./ownerState.js";
import type { Store } from "./store.js";

/** where the public part of a Top board is kept for a minute (the Cache API of Cloudflare; tests replace it) */
export interface TopCache {
  get(key: string): Promise<string | null>;
  put(key: string, value: string, seconds: number): Promise<void>;
}

/** where TypeWorld tiles are kept per data centre (the Cache API of Cloudflare; tests replace it) */
export interface TileCache {
  match(key: string): Promise<Response | undefined>;
  put(key: string, res: Response): Promise<void>;
}

/** the sources of time, ids and chance, and the outside world; tests replace them */
export interface Deps {
  now: () => Date;
  newId: () => string;
  random: () => number;
  /** how the state is rebuilt from the raw lessons when it is missing or outdated */
  rebuild: RebuildOptions;
  /** the only way out of the Worker (Turnstile, Resend); tests stub it, no real call is made */
  fetch: typeof fetch;
  /** rows per delete statement and statements per request when an account is deleted (tests make them small) */
  deletion?: { chunk: number; rounds: number };
  /** page size and pages per request of a guest -> account merge (tests make them small) */
  merge?: MergeTuning;
  /** the cache of the Top boards (default: the Cache API) */
  topCache?: TopCache;
  /** the cache of TypeWorld tiles (default: the Cache API) */
  tileCache?: TileCache;
  /** waits between the changes of a page that was closed (tests move their clock on instead) */
  pause: (ms: number) => Promise<void>;
  /** the books of the Test mode (default: the site's static files) */
  books: BookFiles;
}

export type AppEnv = { Bindings: Env; Variables: { store: Store; auth: () => Auth; deps: Deps; mergeBusy?: boolean; lessonSaveStage?: "body" | "timezone" | "lookup" | "rebuild" | "validation" | "report" | "write" | "write-readback" | "replay" } };
