import { WORLD_LESSON_FIREWORKS, type WorldLessonFirework } from "@typeguru/contracts";

export const WORLD_FIREWORK_KINDS_SQL = WORLD_LESSON_FIREWORKS.map((kind) => `'${kind}'`).join(", ");

// Pick a random action ID in the occupied ground range, then seek to the next
// standing ground block. This avoids a random sort over the full terrain.
const GROUND = "y = 0 AND slot = 0 AND type NOT IN ('rowboat', 'sailboat', 'buoy')";
export const WORLD_FIREWORK_INSERT_SQL = `WITH eligible AS MATERIALIZED (
  SELECT 1 WHERE NOT EXISTS (
    SELECT 1 FROM world_celebrations WHERE kind IN (${WORLD_FIREWORK_KINDS_SQL}) AND seen_ms > ?3
  )
), bounds AS MATERIALIZED (
  SELECT (SELECT min(id) FROM world_blocks WHERE ${GROUND}) AS first_id,
         (SELECT max(id) FROM world_blocks WHERE ${GROUND}) AS last_id
  FROM eligible
), spot AS (
  SELECT x, z FROM world_blocks WHERE ${GROUND} AND id >= (
    SELECT first_id + abs(random() % (last_id - first_id + 1)) FROM bounds
  ) ORDER BY id LIMIT 1
)
INSERT INTO world_celebrations(kind, seen_ms, x, y, z)
SELECT ?1, ?2, s.x, (SELECT max(b.y) FROM world_blocks b WHERE b.x = s.x AND b.z = s.z) + 5, s.z
FROM spot s WHERE 1
ON CONFLICT(kind) DO UPDATE SET seen_ms = excluded.seen_ms, x = excluded.x, y = excluded.y, z = excluded.z
WHERE excluded.seen_ms > world_celebrations.seen_ms`;

export function lessonFirework(
  lesson: { charsTyped: number; errors: number; activeMs: number },
  previous: { charsCorrectTotal: number; activeMsTotal: number } | null,
): WorldLessonFirework | null {
  if (!previous || previous.activeMsTotal <= 0 || previous.charsCorrectTotal <= 0) return "medium";
  // Compare correct characters per millisecond without display rounding.
  const speed = (lesson.charsTyped - lesson.errors) * previous.activeMsTotal;
  const usual = previous.charsCorrectTotal * lesson.activeMs;
  if (lesson.errors === 0 && speed >= usual) return "colorful";
  if (lesson.errors * 10 > lesson.charsTyped && speed <= usual) return speed * 10 >= usual * 9 ? "small" : null;
  return "medium";
}
