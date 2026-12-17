/** Stable local variation for an opaque owner tag and a day or home. */
export function goalSeed(key: string) {
    let n = 2166136261;
    for (const c of key) n = Math.imul(n ^ c.charCodeAt(0), 16777619);
    return n >>> 0;
}
