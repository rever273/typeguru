import { useEffect, useState, type FormEvent } from "react";
import "../i18n/chatTexts";
import { useTranslation } from "react-i18next";
import { CHAT_SURVEY_COMMENT_MAX, CHAT_SURVEY_QUESTIONS, CHAT_SURVEY_RETIRED, type ChatSurveyQuestion, type ChatSurveyRecordedQuestion, type ChatSurveySummary } from "@typeguru/contracts";
import * as api from "../api";
import { currentLocale } from "../i18n";

const SCORES = [1, 2, 3, 4, 5];
const SCORE_ICONS = ["pi-face-distressed", "pi-face-frown", "pi-face-neutral", "pi-smile", "pi-face-grin"];
const EASE_QUESTIONS = new Set<ChatSurveyRecordedQuestion>(["notice-errors", "read-text", "find-progress", "start-practice", "find-settings"]);
function scaleOf(question: ChatSurveyRecordedQuestion) {
  if (question === "difficulty") return "difficultyScale";
  if (question === "world-practice-points") return "likeScale";
  if (question === "world-community") return "intentScale";
  return EASE_QUESTIONS.has(question) ? "easeScale" : "clarityScale";
}

export function ChatWelcome() {
  const { t } = useTranslation();
  const [visible, setVisible] = useState(() => {
    try { return localStorage.getItem("tg_chat_welcome_closed") !== "1"; } catch { return true; }
  });
  if (!visible) return null;
  return (
    <p className="chat-welcome small">
      {t("chatSurvey.welcome")}{" "}
      <button type="button" className="chat-link" onClick={() => {
        setVisible(false);
        try { localStorage.setItem("tg_chat_welcome_closed", "1"); } catch { /* storage unavailable */ }
      }}>{t("chatSurvey.dismiss")}</button>
    </p>
  );
}

export function ChatSurvey() {
  const { t } = useTranslation();
  const [question, setQuestion] = useState<ChatSurveyQuestion | null>(null);
  const [response, setResponse] = useState<number | null | undefined>();
  const [comment, setComment] = useState("");
  const [commenting, setCommenting] = useState(false);
  const [commentDone, setCommentDone] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    void api.openChatSurvey().then((survey) => {
      if (active) setQuestion(survey.question);
    }).catch(() => {});
    return () => { active = false; };
  }, []);

  if (!question || response === null) return null;
  const survey = question;
  async function respond(score: number | null) {
    setSaving(true);
    setError(false);
    try {
      await api.respondToChatSurvey(survey, score);
      setResponse(score);
    } catch (e) {
      if (e instanceof api.ApiRequestError && e.code === "SURVEY_CLOSED") setQuestion(null);
      else setError(true);
    } finally {
      setSaving(false);
    }
  }

  async function submitComment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError(false);
    try {
      await api.commentOnChatSurvey(survey, comment);
      setCommentDone(true);
    } catch (e) {
      if (e instanceof api.ApiRequestError && e.code === "SURVEY_CLOSED") setQuestion(null);
      else setError(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="card chat-survey" aria-label={t("chatSurvey.feedback")}>
      {response === undefined ? (
        <>
          <h2>{t(`chatSurvey.questions.${question}`)}</h2>
          <div className="chat-survey-options">
            {SCORES.map((score, index) => (
              <button type="button" key={score} className="btn chat-survey-rating" disabled={saving} onClick={() => void respond(score)}>
                <span className={`pi ${SCORE_ICONS[index]}`} aria-hidden="true" />
                {t(`chatSurvey.${scaleOf(question)}.${score}`)}
              </button>
            ))}
            <button type="button" className="chat-link" disabled={saving} onClick={() => void respond(null)}>{t("chatSurvey.skip")}</button>
          </div>
        </>
      ) : (
        <>
          <p role="status">{t("chatSurvey.thanks")}</p>
          {!commentDone && (commenting ? (
            <form onSubmit={submitComment}>
              <label>{t("chatSurvey.privateComment")}
                <textarea className="ym-disable-keys" value={comment} maxLength={CHAT_SURVEY_COMMENT_MAX}
                  onChange={(event) => setComment(event.target.value)} disabled={saving} rows={3} />
              </label>
              <div className="chat-survey-options">
                <button type="submit" className="btn" disabled={saving || !comment.trim()}>{t("chat.send")}</button>
                <button type="button" className="chat-link" disabled={saving} onClick={() => {
                  setComment("");
                  setError(false);
                  setCommenting(false);
                }}>{t("common.cancel")}</button>
              </div>
            </form>
          ) : <button type="button" className="btn" onClick={() => setCommenting(true)}>{t("chatSurvey.addComment")}</button>)}
          {commentDone && <p role="status">{t("chatSurvey.commentSaved")}</p>}
        </>
      )}
      {error && <p role="alert">{t("chatSurvey.error")}</p>}
    </section>
  );
}

export function ChatSurveyAdmin() {
  const { t } = useTranslation();
  const [summary, setSummary] = useState<ChatSurveySummary | null>(null);
  const [experience, setExperience] = useState(0);
  const [status, setStatus] = useState<"idle" | "loading" | "error">("idle");
  const decimal = new Intl.NumberFormat(currentLocale(), { maximumFractionDigits: 2 });
  const questions = [...CHAT_SURVEY_QUESTIONS, ...CHAT_SURVEY_RETIRED.filter((key) =>
    summary?.rows.some((row) => row.question === key && row.responded))];

  async function load() {
    setStatus("loading");
    try {
      setSummary(await api.chatSurveySummary());
      setStatus("idle");
    } catch {
      setStatus("error");
    }
  }

  return (
    <details className="card chat-survey chat-survey-admin" onToggle={(event) => {
      if (event.currentTarget.open && !summary && status === "idle") void load();
    }}>
      <summary>{t("chatSurvey.feedback")}</summary>
      {status === "loading" && <p role="status">{t("chatSurvey.loading")}</p>}
      {status === "error" && <p role="alert">{t("chatSurvey.error")}</p>}
      <div className="chat-survey-options">
        <button type="button" className="btn" onClick={() => void load()} disabled={status === "loading"}>{t("chatSurvey.refresh")}</button>
        {summary && <label>{t("chatSurvey.practiceGroup")}{" "}
          <select value={experience} onChange={(event) => setExperience(Number(event.target.value))}>
            {[0, 1, 2, 3].map((group) => <option key={group} value={group}>{t(`chatSurvey.groups.${group}`)}</option>)}
          </select>
        </label>}
      </div>
      {summary && <>
        <div className="chat-survey-table" role="region" aria-label={t("chatSurvey.feedback")} tabIndex={0}>
          <table>
            <thead><tr>
              <th scope="col">{t("chatSurvey.question")}</th>
              {experience === 0 && <th scope="col">{t("chatSurvey.shown")}</th>}
              <th scope="col">{t("chatSurvey.answers")}</th>
              <th scope="col">{t("chatSurvey.skipped")}</th>
              <th scope="col">{t("chatSurvey.distribution")}</th>
              <th scope="col">{t("chatSurvey.mean")}</th>
              {experience === 0 && <th scope="col">{t("chatSurvey.experiencedMean")}</th>}
            </tr></thead>
            <tbody>{questions.map((question) => {
              const rows = summary.rows.filter((row) => row.question === question && (!experience || row.experience === experience));
              const counts = SCORES.map((score) => rows.filter((row) => row.score === score)
                .reduce((total, row) => total + row.count, 0));
              const answers = counts.reduce((total, count) => total + count, 0);
              const skipped = rows.filter((row) => row.responded && row.score === null).reduce((total, row) => total + row.count, 0);
              const mean = counts.reduce((total, count, index) => total + count * (index + 1), 0) / answers;
              const experienced = rows.filter((row) => row.experience >= 2 && row.score !== null);
              const experiencedCount = experienced.reduce((total, row) => total + row.count, 0);
              const experiencedMean = experienced.reduce((total, row) => total + row.count * (row.score ?? 0), 0) / experiencedCount;
              return <tr key={question}>
                <th scope="row">{t(`chatSurvey.questions.${question}`)}</th>
                {experience === 0 && <td>{decimal.format(rows.reduce((total, row) => total + row.count, 0))}</td>}
                <td>{decimal.format(answers)}</td>
                <td>{decimal.format(skipped)}</td>
                <td>
                  <div className="chat-survey-distribution">
                    {counts.map((count, index) => (
                      <span key={index} title={t(`chatSurvey.${scaleOf(question)}.${index + 1}`)}>
                        <span>{index + 1}</span><strong>{decimal.format(count)}</strong>
                      </span>
                    ))}
                  </div>
                </td>
                <td>{answers ? decimal.format(mean) : "—"}</td>
                {experience === 0 && <td>{experiencedCount ? decimal.format(experiencedMean) : "—"}</td>}
              </tr>;
            })}</tbody>
          </table>
        </div>
        <p className="small muted">{t("chatSurvey.scaleNote")}</p>
        <h2>{t("chatSurvey.recentComments")}</h2>
        {summary.comments.length ? <ul>{summary.comments.map((row, index) => <li key={index}>
          <strong>{t(`chatSurvey.questions.${row.question}`)}</strong>
          <p className="small muted">{t("chatSurvey.snapshot", {
            score: row.score, lessons: decimal.format(row.lessons), minutes: decimal.format(row.practice_ms / 60_000), days: decimal.format(row.project_days),
          })}</p>
          <p className="chat-survey-comment">{row.comment}</p>
        </li>)}</ul> : <p className="small muted">{t("chatSurvey.noComments")}</p>}
      </>}
    </details>
  );
}
