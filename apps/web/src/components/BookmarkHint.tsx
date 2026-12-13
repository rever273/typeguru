import { useTranslation } from "react-i18next";
import { isTouchDevice } from "./touchTyping";

/**
 * A browser cannot add a bookmark by itself, so this only says how, once, after a few lessons: it never blocks typing, and closing it (or
 * reloading) ends it for good. What is kept in the browser is one flag, nothing about the visitor.
 */
const KEY = "tg_bookmark_hint";
export const BOOKMARK_HINT_FROM_LESSON = 3;

export function bookmarkHintDue(lessonNumber: number): boolean {
  if (lessonNumber < BOOKMARK_HINT_FROM_LESSON) return false;
  try {
    return localStorage.getItem(KEY) === null;
  } catch {
    return false; // without storage it could not be remembered, and it would come back every lesson
  }
}

/** the hint counts as shown the moment it is put on the page */
export function markBookmarkHintShown(): void {
  try {
    localStorage.setItem(KEY, new Date().toISOString().slice(0, 10));
  } catch {
    /* unavailable */
  }
}

const isApple = (): boolean => typeof navigator !== "undefined" && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);

export function BookmarkHint({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const touch = isTouchDevice();
  return (
    <div className="notice notice-info small sign-in-reminder bookmark-hint" role="status" data-testid="bookmark-hint">
      <span>
        <i className="pi pi-bookmark" aria-hidden="true" />{" "}
        {touch ? t("practice.bookmarkTouch") : t("practice.bookmarkDesktop", { keys: isApple() ? "⌘ + D" : "Ctrl + D" })}
      </span>
      <button type="button" className="btn" onClick={onClose}>
        {t("practice.bookmarkClose")}
      </button>
    </div>
  );
}
