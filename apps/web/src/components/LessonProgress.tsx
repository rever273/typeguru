import type { CSSProperties } from "react";
import i18n from "../i18n";

/** The complete lesson is all issued characters, including the spaces between words. */
export function LessonProgress({ position, total }: { position: number; total: number }) {
  const completed = total > 0 ? Math.min(1, Math.max(0, position / total)) : 0;
  const milestone = Math.floor(completed * 4);
  return (
    <div className="lesson-progress" role="progressbar" aria-label={i18n.t("game.progress")} aria-valuemin={0} aria-valuemax={total} aria-valuenow={Math.min(total, Math.max(0, position))} data-testid="lesson-progress">
      <div className="lesson-progress-fill" style={{ "--remaining": `${(1 - completed) * 100}%` } as CSSProperties}>
        {milestone > 0 && milestone < 4 && <span className="lesson-progress-spark" key={milestone} aria-hidden="true" />}
      </div>
    </div>
  );
}
