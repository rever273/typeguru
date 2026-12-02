import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { RecommendationAction, TrainingRecommendation, TrainingTargetField } from "@typeguru/contracts";
import { MIN_UNLOCK_WPM, MAX_TRAINING_WPM } from "@typeguru/contracts";
import { answerTrainingRecommendation, ApiRequestError } from "../api";

export function TrainingDialog({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { t } = useTranslation();
  useEffect(() => {
    const element = dialog.current;
    const previous = document.activeElement;
    element?.showModal();
    return () => {
      element?.close();
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, []);
  return <dialog ref={dialog} className="card training-dialog" aria-label={title} onCancel={(event) => { event.preventDefault(); close(); }}>
    <button type="button" className="keys-report-x" onClick={close} aria-label={t("report.close")} autoFocus><i className="pi pi-times" aria-hidden="true" /></button>
    <h3>{title}</h3>
    {children}
  </dialog>;
}

const fieldLabels = { typingKeysTargetWpm: "settings.target", typingKeysGoalWpm: "settings.goal", typingKeysMinAccuracy: "settings.accuracy" } as const;

export function RecommendationDialog({ offer, continuePractice, customize }: { offer: TrainingRecommendation; continuePractice: () => void; customize: () => void }) {
  const { t, i18n } = useTranslation();
  const [selected, setSelected] = useState<TrainingTargetField[]>(() => offer.changes.map((change) => change.field));
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const [error, setError] = useState(false);
  const num = new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1 });
  const reason = offer.changes.some((c) => c.field === "typingKeysTargetWpm" && c.proposed < c.current) ? "training.lowerReason"
    : offer.changes.some((c) => c.field === "typingKeysTargetWpm") ? "training.higherReason"
    : offer.changes.some((c) => c.field === "typingKeysGoalWpm") ? "training.goalReason" : "training.accuracyReason";
  async function respond(action: RecommendationAction["action"], afterwards = continuePractice) {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError(false);
    try {
      await answerTrainingRecommendation({ lessonId: offer.lessonId, action, ...(action === "apply" ? { fields: selected } : {}) });
      afterwards();
    } catch (e) {
      if (action === "dismiss") afterwards();
      else if (e instanceof ApiRequestError && e.status === 409) customize();
      else setError(true);
    } finally {
      working.current = false;
      setBusy(false);
    }
  }
  return <TrainingDialog title={t("training.title")} close={() => void respond("dismiss")}>
    <p>{t(reason)}</p>
    <p className="muted">{t("training.observed", { speed: num.format(offer.wpm), accuracy: num.format(offer.accuracy) })}</p>
    <fieldset className="training-changes" disabled={busy}>
      <legend>{t("training.select")}</legend>
      {offer.changes.map((change) => {
        const unit = change.field === "typingKeysMinAccuracy" ? "%" : " WPM";
        return <label key={change.field} className="check">
          <input type="checkbox" checked={selected.includes(change.field)} onChange={(event) => setSelected(event.target.checked ? [...selected, change.field] : selected.filter((field) => field !== change.field))} />
          {t(fieldLabels[change.field])} <strong>{num.format(change.current)} → {num.format(change.proposed)}{unit}</strong>
        </label>;
      })}
    </fieldset>
    {error && <p role="alert">{t("training.saveFailed")}</p>}
    <div className="actions">
      <button type="button" className="btn btn-primary" disabled={busy || !selected.length} onClick={() => void respond("apply")}>{t("training.apply")}</button>
      <button type="button" className="btn" disabled={busy} onClick={() => void respond("dismiss")}>{t("practice.notNow")}</button>
      <button type="button" className="btn" disabled={busy} onClick={() => void respond("dismiss", customize)}>{t("training.customize")}</button>
    </div>
    <button type="button" className="btn" disabled={busy} onClick={() => void respond("disable")}>{t("training.disable")}</button>
  </TrainingDialog>;
}

const examples = [
  { label: "starting", speed: "10–20", unlock: `${MIN_UNLOCK_WPM}–23`, goal: "20–35" },
  { label: "learning", speed: "20–35", unlock: "23–40", goal: "35–55" },
  { label: "intermediate", speed: "35–55", unlock: "40–63", goal: "55–80" },
  { label: "experienced", speed: "55–80", unlock: "63–92", goal: "80–110" },
  { label: "advanced", speed: "80+", unlock: `90–${MAX_TRAINING_WPM}`, goal: `105–${MAX_TRAINING_WPM}` },
] as const;

export function TrainingHelp({ complete, close }: { complete: boolean; close: () => void }) {
  const { t } = useTranslation();
  return <TrainingDialog title={t("training.helpTitle")} close={close}>
    <p>{t(complete ? "training.fullHelp" : "training.unlockHelp")}</p>
    <p>{t("training.goalHelp")}</p>
    <p>{t("training.accuracyHelp")}</p>
    <p>{t("training.exampleHelp")}</p>
    <div className="training-table">
      <table><thead><tr><th scope="col">{t("training.level")}</th><th scope="col">{t("report.yourSpeed")} (WPM)</th>
        {!complete && <th scope="col">{t("settings.target")} (WPM)</th>}<th scope="col">{t("settings.goal")} (WPM)</th></tr></thead>
        <tbody>{examples.map((example) => <tr key={example.label}><th scope="row">{t(`training.${example.label}`)}</th><td>{example.speed}</td>
          {!complete && <td>{example.unlock}</td>}<td>{example.goal}</td></tr>)}</tbody></table>
    </div>
  </TrainingDialog>;
}
