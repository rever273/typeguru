/** The pictures of the chat: things and faces of TypeWorld. In a message each is plain text, `:duck:`, so the server and older pages need nothing new. */
export const EMOJI: Readonly<Record<string, string>> = {
  smile: "face_smile", laugh: "face_laugh", wink: "face_wink", love: "face_love", cool: "face_cool", wow: "face_wow", sad: "face_sad", think: "face_think",
  heart: "face_heart", yes: "face_yes", duck: "rubber_duck", robot: "robot", rocket: "rocket", gift: "gift_box", snowman: "snowman", fire: "torch",
  bell: "great_bell", chest: "treasure_chest", mill: "windmill", boat: "sailboat", tree: "oak_tree", blossom: "cherry_tree", flower: "sunflowers", mushroom: "mushroom_red",
};
export const emojiPicture = (code: string): string => `/blocks/${EMOJI[code]}.webp`;

/** a message as pieces of text and pictures; an unknown code stays text */
export function chatParts(text: string): Array<{ text: string } | { emoji: string }> {
  const parts: Array<{ text: string } | { emoji: string }> = [];
  let last = 0;
  for (const match of text.matchAll(/:([a-z]+):/g)) {
    if (!Object.hasOwn(EMOJI, match[1]!)) continue;
    if (match.index > last) parts.push({ text: text.slice(last, match.index) });
    parts.push({ emoji: match[1]! });
    last = match.index + match[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}
/** one to three pictures and nothing else: they are shown large */
export const onlyPictures = (parts: ReturnType<typeof chatParts>): boolean => {
  const said = parts.filter((part) => !("text" in part) || part.text.trim() !== "");
  return said.length > 0 && said.length <= 3 && said.every((part) => "emoji" in part);
};
