/** Names of people addressed in a message. A message is plain text: a click on a name writes "Name, ", so a known name before a comma is a mention. */
export type MentionPart = { text: string; seed?: string };

/** splits a text at the names of these people; the newest message decides who has a name */
export function mentionFinder(people: ReadonlyArray<{ name: string; seed: string }>): (text: string) => MentionPart[] {
  const seeds = new Map(people.map((p) => [p.name, p.seed]));
  if (seeds.size === 0) return (text) => [{ text }];
  // longer names first: "Ann Lee" before "Ann" or "Lee"
  const names = [...seeds.keys()].sort((a, b) => b.length - a.length).map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  // a name begins where a word begins, and "Paul" in "Jean-Paul" is a part of another name. What stands before it is a group and
  // not a lookbehind: Safari before 16.4 refuses the whole expression, and the chat would not open there
  const word = "\\p{L}\\p{M}\\p{N}_";
  const found = new RegExp(`(^|[^${word}.'’-]|(?:^|[^${word}])[.'’-])(${names.join("|")})(?=,)`, "gu");
  return (text) => {
    const parts: MentionPart[] = [];
    let last = 0;
    for (const match of text.matchAll(found)) {
      const start = match.index + match[1]!.length, name = match[2]!;
      if (start > last) parts.push({ text: text.slice(last, start) });
      parts.push({ text: name, seed: seeds.get(name)! });
      last = start + name.length;
    }
    if (last < text.length) parts.push({ text: text.slice(last) });
    return parts;
  };
}
