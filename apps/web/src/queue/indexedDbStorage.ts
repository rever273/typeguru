import { memoryStorage, type QueueItem, type QueueStorage } from "./resultQueue";

const DB_NAME = "typeguru-queue";
const STORE = "results";

const wrap = <T,>(req: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

/** the queue's storage in IndexedDB (database typeguru-queue, one store keyed by lesson id); without IndexedDB (some private modes) it lives in memory for the session */
export function indexedDbStorage(): QueueStorage {
  if (typeof indexedDB === "undefined") return memoryStorage();
  let opened: Promise<IDBDatabase> | null = null;
  const db = (): Promise<IDBDatabase> =>
    (opened ??= new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "lessonId" });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    }));
  const fallback = memoryStorage();
  const store = async (mode: IDBTransactionMode) => (await db()).transaction(STORE, mode).objectStore(STORE);
  const safe = async <T,>(real: () => Promise<T>, local: () => Promise<T>): Promise<T> => {
    try {
      return await real();
    } catch {
      return local();
    }
  };
  return {
    put: (item: QueueItem) => safe(async () => void (await wrap((await store("readwrite")).put(item))), () => fallback.put(item)),
    all: () => safe(async () => (await wrap((await store("readonly")).getAll())) as QueueItem[], () => fallback.all()),
    remove: (id: string) => safe(async () => void (await wrap((await store("readwrite")).delete(id))), () => fallback.remove(id)),
  };
}
