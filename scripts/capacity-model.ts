/**
 * The capacity check of docs/capacity.md: daily active users x lessons per user against the Cloudflare Free quotas. A model over the MEASURED
 * costs per operation (apps/worker/test/capacity.test.ts, local D1 metadata) and the measured bytes (scripts/measure-capacity.ts); not a promise.
 * Every assumption is a named constant below. Run: npx tsx scripts/capacity-model.ts
 */

/** official Free quotas, verified 2026-11-28 (see docs/capacity.md) */
const QUOTA = { workerRequests: 100_000, d1Read: 5_000_000, d1Write: 100_000, d1Bytes: 500_000_000, doRequests: 100_000, doRead: 5_000_000, doWrite: 100_000, mailsPerDay: 100, mailsPerMonth: 3_000 };

/** rows [read, written, Worker requests] per operation, guest / account (measured) */
const OP = {
  bootstrap: { guest: [6, 0, 4], account: [13, 0, 4] }, // me + settings + overview + auth config
  lesson: { guest: [17, 12, 2], account: [24, 16, 2] }, // start + complete
  stats: { guest: [311, 0, 1], account: [308, 0, 1] }, // 30 days / all time of a long history (worst case)
  topCold: [200, 0, 1],
  topCached: [0, 0, 1],
  newGuest: [3, 5, 0], // extra rows of the first start of a guest (owner row, state, per-IP limit)
  otpLogin: [30, 25, 3], // a new person; send + verify (+ session)
  googleLogin: [24, 22, 3],
  mergePerLesson: [23.4, 3.03, 0],
  mergeFixed: [0, 0, 1],
  chatPerUserHour: { doRequests: 6, doRead: 200, doWrite: 36, workerRequests: 2, d1Write: 3 },
  // clean-up: rows written to remove one guest lesson in production (row + 2 index entries for the lesson, row + 2 for its XP row, and the
  // owner's share): the local runtime reports only 2.2 because it does not count index entries of a delete, so the production figure is an estimate
  cleanupPerLesson: { read: 21, write: 7 },
};

/** assumptions of the scenarios */
const A = {
  guestShare: 0.7,
  /** visits per active user per day and API calls of one visit are in OP.bootstrap */
  statsViewsPerDau: 1,
  topViewsPerDau: 0.3,
  topColdMax: 3 * 1440, // one cold read per board per minute at most (cache of a minute, one data centre)
  newGuestShare: 0.1, // of the DAU, first visit today
  signInShare: 0.03, // of the DAU sign in today
  otpShare: 0.6,
  newAccountShare: 0.4, // of the sign-ins
  mergeShare: 0.5, // of the new accounts bring a guest
  mergeLessons: 5,
  mailRetry: 1.3, // sent codes per signed-in-by-code person (resends)
  chatUserHoursPerDau: 0.1 * 0.25,
  /** reads through an index count the index entry too on D1; the local runtime does not: a pessimistic factor for rows read */
  readFactor: 2,
  bytesPerLesson: 1659,
  guestRetentionDays: 30,
};

interface Row { dau: number; lessons: number }
const scenarios: Row[] = [100, 1000, 5000].flatMap((dau) => [3, 10].map((lessons) => ({ dau, lessons })));

function perDay({ dau, lessons }: Row) {
  const g = dau * A.guestShare;
  const a = dau - g;
  const sum = (...v: number[][]) => v.reduce((x, y) => x.map((n, i) => n + (y[i] ?? 0)), [0, 0, 0]);
  const times = (v: number[], n: number) => v.map((x) => x * n);
  const topViews = dau * A.topViewsPerDau;
  const topCold = Math.min(topViews, A.topColdMax);
  const signIns = dau * A.signInShare;
  const newAccounts = signIns * A.newAccountShare;
  const merges = newAccounts * A.mergeShare;
  const tot = sum(
    times(OP.bootstrap.guest, g), times(OP.bootstrap.account, a),
    times(OP.lesson.guest, g * lessons), times(OP.lesson.account, a * lessons),
    times(OP.stats.guest, g * A.statsViewsPerDau), times(OP.stats.account, a * A.statsViewsPerDau),
    times(OP.topCold, topCold), times(OP.topCached, topViews - topCold),
    times(OP.newGuest, dau * A.newGuestShare),
    times(OP.otpLogin, signIns * A.otpShare), times(OP.googleLogin, signIns * (1 - A.otpShare)),
    times(OP.mergePerLesson, merges * A.mergeLessons), times(OP.mergeFixed, merges),
  );
  const chatHours = dau * A.chatUserHoursPerDau;
  const cleanupLessons = g * lessons; // steady state: every guest lesson is removed once, 30 days later
  const read = tot[0]! + chatHours * 0 + cleanupLessons * OP.cleanupPerLesson.read;
  const write = tot[1]! + chatHours * OP.chatPerUserHour.d1Write + cleanupLessons * OP.cleanupPerLesson.write;
  return {
    workerRequests: tot[2]! + chatHours * OP.chatPerUserHour.workerRequests,
    d1Read: read,
    d1ReadPessimistic: read * A.readFactor,
    d1Write: write,
    doRequests: chatHours * OP.chatPerUserHour.doRequests,
    doRead: chatHours * OP.chatPerUserHour.doRead,
    doWrite: chatHours * OP.chatPerUserHour.doWrite,
    mails: signIns * A.otpShare * A.mailRetry,
    lessonsPerDay: dau * lessons,
    guestLessonsPerDay: g * lessons,
    accountLessonsPerDay: a * lessons,
  };
}

const pct = (v: number, q: number): string => `${((v / q) * 100).toFixed(0)}%`;
console.log("| DAU | lessons/user | Worker requests | D1 rows written | D1 rows read (x1 / x2) | DO requests | DO rows written | mails | first quota to break |");
console.log("|---|---|---|---|---|---|---|---|---|");
for (const s of scenarios) {
  const d = perDay(s);
  const shares: Array<[string, number]> = [
    ["D1 rows written", d.d1Write / QUOTA.d1Write],
    ["Worker requests", d.workerRequests / QUOTA.workerRequests],
    ["D1 rows read (x2)", d.d1ReadPessimistic / QUOTA.d1Read],
    ["Durable Object requests", d.doRequests / QUOTA.doRequests],
    ["Resend mails", d.mails / QUOTA.mailsPerDay],
  ];
  const first = shares.sort((x, y) => y[1] - x[1])[0]!;
  console.log(`| ${s.dau} | ${s.lessons} | ${Math.round(d.workerRequests).toLocaleString("en")} (${pct(d.workerRequests, QUOTA.workerRequests)}) | ${Math.round(d.d1Write).toLocaleString("en")} (${pct(d.d1Write, QUOTA.d1Write)}) | ${Math.round(d.d1Read).toLocaleString("en")} / ${Math.round(d.d1ReadPessimistic).toLocaleString("en")} (${pct(d.d1ReadPessimistic, QUOTA.d1Read)}) | ${Math.round(d.doRequests).toLocaleString("en")} (${pct(d.doRequests, QUOTA.doRequests)}) | ${Math.round(d.doWrite).toLocaleString("en")} (${pct(d.doWrite, QUOTA.doWrite)}) | ${d.mails.toFixed(1)} (${pct(d.mails, QUOTA.mailsPerDay)}) | ${first[0]} ${(first[1] * 100).toFixed(0)}% |`);
}

console.log("\nDAU at which each quota is reached (linear model, 3 and 10 lessons per user per day):");
for (const lessons of [3, 10]) {
  const unit = perDay({ dau: 1000, lessons });
  const at = (v: number, q: number) => Math.round((q / v) * 1000);
  console.log(
    `- ${lessons} lessons: D1 rows written ${at(unit.d1Write, QUOTA.d1Write)}; Worker requests ${at(unit.workerRequests, QUOTA.workerRequests)}; D1 rows read (x2) ${at(unit.d1ReadPessimistic, QUOTA.d1Read)}; DO requests ${at(unit.doRequests, QUOTA.doRequests)}; Resend mails/day ${at(unit.mails, QUOTA.mailsPerDay)}`,
  );
}

console.log("\nStorage (500 MB per database), bytes per lesson blended " + A.bytesPerLesson + ":");
for (const s of scenarios) {
  const d = perDay(s);
  // guests are removed after 30 days, accounts keep everything: the stored lessons after a number of days
  const stored = (days: number) => d.accountLessonsPerDay * days + d.guestLessonsPerDay * Math.min(days, A.guestRetentionDays);
  const daysTo = (() => { for (let day = 1; day < 20_000; day++) if (stored(day) * A.bytesPerLesson >= QUOTA.d1Bytes) return day; return Infinity; })();
  console.log(`- ${s.dau} DAU x ${s.lessons}: ${(stored(30) * A.bytesPerLesson / 1e6).toFixed(0)} MB after 30 days, ${(stored(365) * A.bytesPerLesson / 1e6).toFixed(0)} MB after a year; 500 MB reached after ${daysTo === Infinity ? "never in 55 years" : daysTo + " days"}`);
}
