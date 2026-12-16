import type { WorldFigures, WorldTower } from "@typeguru/contracts";

/**
 * TG_013 stage 10: what a mailbox tells when clicked. Every mailbox draws from the same rotating set of aggregate facts the page already has
 * (the tower's cached site figures, the world figures of the last sync): no request per click, nothing stored, nothing about anybody.
 * A figure that is unknown or stale is left out; one mailbox repeats its fact for an hour (mailboxFactFor).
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
/** a mailbox tells one fact per hour: the hour's fact is picked at random on the first click and repeats on every click until the hour is over */
export const MAILBOX_HOUR_MS = 3_600_000;
const told = new Map<number, { key: MailboxFact["key"]; at: number }>();
/** the fact of this mailbox (by block id); the figure is the current one, the kind stays for the hour */
export function mailboxFactFor(id: number, facts: readonly MailboxFact[], now = Date.now(), random = Math.random): MailboxFact | null {
  if (!facts.length) return null;
  const kept = told.get(id);
  const keptFact = kept && now - kept.at < MAILBOX_HOUR_MS && now >= kept.at ? facts.find((f) => f.key === kept.key) : undefined;
  if (keptFact) return keptFact;
  const fact = facts[Math.floor(random() * facts.length)]!;
  told.set(id, { key: fact.key, at: now });
  return fact;
}
/** forget what the mailboxes told (tests) */
export const resetMailboxFacts = (): void => told.clear();
