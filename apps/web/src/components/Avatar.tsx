import { useEffect, useState } from "react";

/**
 * The avatar of a typist: DiceBear's "Clay" style (CC0, drawn by DiceBear), generated in the browser from the PUBLIC seed the server gives (an HMAC
 * of the account, never an id or e-mail). The library and the style are loaded the first time an avatar is shown (a separate chunk) and the result
 * is kept per seed, so nothing is requested and no image leaves the browser.
 */
type Make = (seed: string) => string;
let loader: Promise<Make> | null = null;
const cache = new Map<string, string>();

function load(): Promise<Make> {
  loader ??= Promise.all([import("@dicebear/core"), import("@dicebear/styles/clay.json")]).then(([core, style]) => {
    const clay = new core.Style(style.default);
    return (seed: string) => new core.Avatar(clay, { seed }).toDataUri();
  });
  return loader;
}

const VERSION_KEY = "tg-avatar-version";

/** The browser keeps avatar images for some minutes; after changing their own, the person gets new addresses at once. */
export function bumpAvatarVersion(): void {
  try { localStorage.setItem(VERSION_KEY, String(Date.now())); } catch { /* the old picture stays until it expires */ }
}
function avatarVersion(): string {
  try { return localStorage.getItem(VERSION_KEY) ?? "0"; } catch { return "0"; }
}

export function Avatar({ seed, size = 28, hasAvatar }: { seed: string; size?: number; hasAvatar?: boolean }) {
  const [src, setSrc] = useState<string | null>(cache.get(seed) ?? null);
  const [failed, setFailed] = useState(false);
  const [, setRevision] = useState(0);
  useEffect(() => { const refresh = () => { setFailed(false); setRevision((v) => v + 1); }; window.addEventListener("tg:auth", refresh); return () => window.removeEventListener("tg:auth", refresh); }, []);
  useEffect(() => { setFailed(false); }, [seed, hasAvatar]);
  useEffect(() => {
    let off = false;
    if (cache.has(seed)) {
      setSrc(cache.get(seed)!);
      return;
    }
    load()
      .then((make) => {
        const uri = make(seed);
        cache.set(seed, uri);
        if (!off) setSrc(uri);
      })
      .catch(() => undefined);
    return () => {
      off = true;
    };
  }, [seed]);
  const photo = hasAvatar !== false && !failed ? `/api/v1/avatars/${encodeURIComponent(seed)}?v=${avatarVersion()}` : null;
  return photo || src ? <img className="avatar" src={photo ?? src!} onError={() => setFailed(true)} width={size} height={size} alt="" /> : <span className="avatar avatar-empty" style={{ width: size, height: size }} aria-hidden="true" />;
}
