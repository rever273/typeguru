/** Remove browser-generated JPEG metadata, including Chrome's ICC profile, before sending it. */
export function stripAvatarMetadata(dataUrl: string): string {
  const prefix = "data:image/jpeg;base64,";
  if (!dataUrl.startsWith(prefix)) throw new Error("invalid image");
  const binary = atob(dataUrl.slice(prefix.length));
  const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0));
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new Error("invalid image");
  const parts = [bytes.subarray(0, 2)];
  let pos = 2;
  while (pos < bytes.length) {
    const start = pos;
    if (bytes[pos++] !== 0xff) throw new Error("invalid image");
    while (bytes[pos] === 0xff) pos++;
    const marker = bytes[pos++];
    if (marker === 0xda) { parts.push(bytes.subarray(start)); break; }
    if (pos + 1 >= bytes.length) throw new Error("invalid image");
    const length = (bytes[pos]! << 8) | bytes[pos + 1]!;
    if (length < 2 || pos + length > bytes.length) throw new Error("invalid image");
    pos += length;
    if (!((marker! >= 0xe1 && marker! <= 0xef) || marker === 0xfe)) parts.push(bytes.subarray(start, pos));
  }
  const result = parts.map((part) => Array.from(part, (byte) => String.fromCharCode(byte)).join("")).join("");
  return prefix + btoa(result);
}
