import { CHAT_SURVEY_COMMENT_MAX, CHAT_SURVEY_QUESTIONS, CHAT_SURVEY_RETIRED, type ChatSurveyQuestion } from "@typeguru/contracts";
import type { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { ApiError } from "./errors.js";
import { accountOf, readOwner } from "./owner.js";
import type { AppEnv } from "./types.js";

const DAY = 86_400_000;
const PATH = "/api/v1/chat/survey";
const COMMENT_WINDOW = 15 * 60_000;
const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("open") }).strict(),
  z.object({ action: z.literal("respond"), question: z.enum([...CHAT_SURVEY_QUESTIONS, ...CHAT_SURVEY_RETIRED]), score: z.number().int().min(1).max(5).nullable() }).strict(),
  z.object({ action: z.literal("comment"), question: z.enum([...CHAT_SURVEY_QUESTIONS, ...CHAT_SURVEY_RETIRED]), comment: z.string().max(CHAT_SURVEY_COMMENT_MAX).trim().min(1).refine((text) => !/\p{Cc}/u.test(text.replaceAll("\n", ""))) }).strict(),
]);

const LIVE = "o.id = ?1 AND o.merged_into IS NULL AND o.deleting_at IS NULL";
const FACTS = "FROM key_lessons WHERE owner_id = ?1 AND status = 'completed'";
const HAS_LESSON = `EXISTS (SELECT 1 ${FACTS})`;
const DUE = `EXISTS (SELECT count(*) FROM chat_survey WHERE owner_id = ?1 AND responded_at IS NOT NULL
  HAVING count(*) < 3 AND ?3 >= coalesce(max(responded_at) +
    CASE count(*) WHEN 1 THEN ${7 * DAY} WHEN 2 THEN ${14 * DAY} ELSE 0 END, 0))`;
const PENDING = `SELECT question FROM chat_survey WHERE owner_id = ?1 AND responded_at IS NULL
  AND question IN (${CHAT_SURVEY_QUESTIONS.map((key) => `'${key}'`).join(", ")})
  ORDER BY shown_at, question LIMIT 1`;
const ACTIVE_QUESTIONS = new Set<string>(CHAT_SURVEY_QUESTIONS);

function nextQuestion(owner: string, used: Set<string>, eligibility: Partial<Record<ChatSurveyQuestion, boolean>>): ChatSurveyQuestion | null {
  const available = CHAT_SURVEY_QUESTIONS.filter((question) => !used.has(question) && eligibility[question] !== false);
  if (!available.length) return null;
  let hash = 0;
  for (const character of owner) hash = (Math.imul(hash, 31) + character.charCodeAt(0)) >>> 0;
  return available[hash % available.length]!;
}

export function chatSurveyRoutes(app: Hono<AppEnv>): void {
  app.post(PATH, bodyLimit({ maxSize: 4096, onError: () => {
    throw new ApiError(413, "INVALID_BODY", "Survey request is too large");
  } }), async (c) => {
    const parsed = actionSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) throw new ApiError(400, "INVALID_BODY", "Invalid survey action");
    const body = parsed.data;
    const now = c.get("deps").now().getTime();
    const owner = await readOwner(c);
    if (!owner && body.action === "open") return c.json({ question: null });
    if (!owner) throw new ApiError(401, "UNAUTHENTICATED", "A practice profile is required");
    const s = c.get("store");

    if (body.action === "open") {
      const [eligibility, history] = await s.batch([
        s.prepare(`SELECT EXISTS (SELECT 1 ${FACTS} LIMIT 1 OFFSET 2) AS practiced,
          EXISTS (SELECT 1 FROM world_homes WHERE owner_id = ?1 AND (expires_ms IS NULL OR expires_ms > ?3)) AS has_home,
          EXISTS (SELECT 1 FROM world_wallet WHERE owner_id = ?1 AND acted > 0) AS used_world_points
          FROM owners o WHERE ${LIVE} AND ${HAS_LESSON} AND ${DUE}`, owner, null, now),
        s.prepare("SELECT question, responded_at FROM chat_survey WHERE owner_id = ?1 ORDER BY shown_at, question", owner),
      ]);
      const eligible = eligibility!.results[0];
      if (!eligible) return c.json({ question: null });
      const rows = history!.results;
      const pending = rows.find((row) => row.responded_at === null && ACTIVE_QUESTIONS.has(String(row.question)));
      if (pending) return c.json({ question: pending.question });
      const candidate = nextQuestion(owner, new Set(rows.map((row) => String(row.question))), {
        difficulty: Boolean(eligible.practiced),
        "world-home": Boolean(eligible.has_home),
        "world-points": Boolean(eligible.used_world_points),
      });
      if (!candidate) return c.json({ question: null });
      // Recheck due status and pending state inside the write. Concurrent opens
      // or a merge between the two batches converge on the same pending card.
      const [, existing] = await s.batch([
        s.prepare(`INSERT INTO chat_survey (owner_id, question, shown_at)
          SELECT o.id, ?2, ?3 FROM owners o WHERE ${LIVE} AND ${HAS_LESSON} AND ${DUE}
          AND NOT EXISTS (${PENDING}) ON CONFLICT(owner_id, question) DO NOTHING`, owner, candidate, now),
        s.prepare(`SELECT (${PENDING}) AS question FROM owners o WHERE ${LIVE} AND ${HAS_LESSON} AND ${DUE}`, owner, null, now),
      ]);
      return c.json({ question: existing!.results[0]?.question ?? null });
    }

    if (body.action === "comment") {
      const [result] = await s.batch([s.prepare(`UPDATE chat_survey SET comment = ?4
        WHERE owner_id = ?1 AND question = ?2 AND score IS NOT NULL AND responded_at >= ?3
          AND (comment IS NULL OR comment = ?4) AND EXISTS (SELECT 1 FROM owners o WHERE ${LIVE})
        RETURNING 1`, owner, body.question, now - COMMENT_WINDOW, body.comment)]);
      if (!result!.results.length) throw closed();
      return c.json({ ok: true });
    }

    const [result, readback] = await s.batch([s.prepare(`UPDATE chat_survey
      SET responded_at = ?3, score = ?4,
        (lessons, practice_ms) = (SELECT count(*), coalesce(sum(active_ms), 0) ${FACTS}),
        project_days = (SELECT max(0, CAST(julianday(?5) - julianday(created_at) AS INTEGER))
          FROM owners WHERE id = ?1)
      WHERE owner_id = ?1 AND question = ?2 AND responded_at IS NULL AND ${HAS_LESSON} AND ${DUE}
        AND question = (${PENDING})
        AND EXISTS (SELECT 1 FROM owners o WHERE ${LIVE}) RETURNING score`,
      owner, body.question, now, body.score, new Date(now).toISOString()),
      s.prepare(`SELECT score FROM chat_survey f JOIN owners o ON o.id = f.owner_id
        WHERE ${LIVE} AND f.question = ?2 AND f.responded_at IS NOT NULL`, owner, body.question)]);
    // A concurrent answer has already closed the card. The readback distinguishes
    // an identical retry from an attempt to replace a response.
    if (result!.results.length) return c.json({ ok: true });
    const prior = readback!.results[0];
    if (prior && prior.score === body.score) return c.json({ ok: true });
    throw closed();
  });

  app.get(`${PATH}/summary`, async (c) => {
    const account = await accountOf(c);
    if (!account) throw new ApiError(401, "UNAUTHENTICATED", "Log in first");
    const s = c.get("store");
    const role = await s.prepare(`SELECT 1 FROM user_roles r JOIN owners o ON o.id = r.user_id
      WHERE ${LIVE} AND r.role = 'admin'`, account.id).first();
    if (!role) throw new ApiError(403, "FORBIDDEN", "Only admins can see survey results");
    const [rows, comments] = await s.batch([
      s.prepare(`SELECT question, CASE WHEN lessons IS NULL THEN 0 WHEN lessons = 1 OR practice_ms < 120000 THEN 1
        WHEN lessons < 10 THEN 2 ELSE 3 END AS experience, score, responded_at IS NOT NULL AS responded,
        count(*) AS count FROM chat_survey GROUP BY question, experience, score, responded`),
      s.prepare(`SELECT question, score, comment, lessons, practice_ms, project_days FROM chat_survey
        WHERE comment IS NOT NULL ORDER BY responded_at DESC, owner_id LIMIT 50`),
    ]);
    return c.json({ rows: rows!.results, comments: comments!.results });
  });
}

const closed = () => new ApiError(409, "SURVEY_CLOSED", "This survey is closed");
