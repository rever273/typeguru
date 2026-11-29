import { useEffect, useState } from "react";

/**
 * A country flag from `flag-icons` (MIT): each SVG is its own lazy asset, fetched only when a row with that country is shown (the Top page),
 * and the library's stylesheet is not used at all, so no other page pays for any flag.
 */
const flags = import.meta.glob("../../../../node_modules/flag-icons/flags/4x3/*.svg", { query: "?url", import: "default" }) as Record<string, () => Promise<string>>;
const urls = new Map<string, string | null>();

const loaderOf = (code: string) => flags[`../../../../node_modules/flag-icons/flags/4x3/${code.toLowerCase()}.svg`];

/** `decorative`: the flag sits inside something that already has a name, so it adds no text of its own */
export function Flag({ code, decorative = false }: { code: string; decorative?: boolean }) {
  const [src, setSrc] = useState<string | null>(urls.get(code) ?? null);
  useEffect(() => {
    let off = false;
    if (urls.has(code)) {
      setSrc(urls.get(code) ?? null);
      return;
    }
    const load = loaderOf(code);
    if (!load) return;
    load()
      .then((u) => {
        urls.set(code, u);
        if (!off) setSrc(u);
      })
      .catch(() => undefined);
    return () => {
      off = true;
    };
  }, [code]);
  return src ? <img className="flag" src={src} width={20} height={15} alt={decorative ? "" : code} title={decorative ? undefined : code} /> : <span className="flag flag-empty" aria-hidden="true" />;
}
