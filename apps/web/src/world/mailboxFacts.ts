import type { WorldFigures, WorldTower } from "@typeguru/contracts";

/**
 * TG_013 stage 10: what a mailbox tells when clicked. Every mailbox draws from the same rotating set of aggregate facts the page already has
 * (the tower's cached site figures, the world figures of the last sync): no request per click, nothing stored, nothing about anybody.
 * A figure that is unknown or stale is left out; a repeat click shows the next one.
 */
export interface MailboxFact {
  key: "charsToday" | "charsTotal" | "lessonsToday" | "blocks" | "land" | "builders";
  value: number;
}
export function mailboxFacts(tower: { data: WorldTower | null; stale: boolean }, figures: WorldFigures | null | undefined): MailboxFact[] {
  const out: MailboxFact[] = [];
  const s = !tower.stale ? tower.data?.summary : null;
  if (s) out.push({ key: "charsToday", value: s.charsToday }, { key: "charsTotal", value: s.charsTotal }, { key: "lessonsToday", value: s.lessonsToday });
  if (figures) out.push({ key: "blocks", value: figures.blocks }, { key: "land", value: figures.land }, { key: "builders", value: figures.builders });
  return out.filter((f) => Number.isFinite(f.value) && f.value >= 0);
}
let turn = 0;
/** the next fact of the shared rotation (independent of which mailbox was clicked) */
export function nextMailboxFact(facts: readonly MailboxFact[]): MailboxFact | null {
  if (!facts.length) return null;
  return facts[turn++ % facts.length]!;
}
