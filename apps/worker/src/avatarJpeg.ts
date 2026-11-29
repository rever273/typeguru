import { decode } from "jpeg-js";

/** Reject metadata and invalid or oversized JPEGs, including files sent outside our browser UI. */
export function validAvatarJpeg(encoded: string): boolean {
  try {
    const raw = atob(encoded);
    const bytes = Uint8Array.from(raw, (ch) => ch.charCodeAt(0));
    if (bytes.length < 4 || bytes[0] !== 255 || bytes[1] !== 216 || bytes.at(-2) !== 255 || bytes.at(-1) !== 217) return false;
    let pos = 2;
    while (pos < bytes.length - 1) {
      if (bytes[pos++] !== 255) return false;
      while (bytes[pos] === 255) pos++;
      const marker = bytes[pos++]!;
      if (marker === 0xda) {
        // one scan only: a crafted file of many scans would cost far more CPU to decode than its size suggests
        for (let i = pos + ((bytes[pos]! << 8) | bytes[pos + 1]!); i < bytes.length - 2; i++) {
          const next = bytes[i + 1]!;
          if (bytes[i] === 255 && next !== 0 && next !== 255 && !(next >= 0xd0 && next <= 0xd7)) return false;
        }
        break;
      }
      // sequential frames only (what a browser canvas writes); progressive and the rarer kinds are refused
      if (marker >= 0xc2 && marker <= 0xcf && marker !== 0xc4) return false;
      // APP1-APP15 and comments can carry arbitrary metadata; browsers produce ordinary JFIF APP0.
      if ((marker >= 0xe1 && marker <= 0xef) || marker === 0xfe) return false;
      const length = (bytes[pos]! << 8) | bytes[pos + 1]!;
      if (length < 2 || pos + length > bytes.length) return false;
      if (marker === 0xe0 && (length !== 16 || String.fromCharCode(...bytes.slice(pos + 2, pos + 7)) !== "JFIF\0" || bytes[pos + 14] !== 0 || bytes[pos + 15] !== 0)) return false;
      pos += length;
    }
    const decoded = decode(bytes, { useTArray: true, tolerantDecoding: false, maxResolutionInMP: 0.017, maxMemoryUsageInMB: 8 });
    return !(decoded as typeof decoded & { exifBuffer?: Uint8Array }).exifBuffer && !decoded.comments?.length && decoded.width > 0 && decoded.height > 0 && decoded.width <= 128 && decoded.height <= 128;
  } catch { return false; }
}

