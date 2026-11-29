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

export function Avatar({ seed, size = 28 }: { seed: string; size?: number }) {
  const [src, setSrc] = useState<string | null>(cache.get(seed) ?? null);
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
  return src ? <img className="avatar" src={src} width={size} height={size} alt="" /> : <span className="avatar avatar-empty" style={{ width: size, height: size }} aria-hidden="true" />;
}
