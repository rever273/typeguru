import { ApiRequestError } from "../api";
import i18n from "./index";

/** the codes of the sign-in library, whose own messages are not plain words */
const LIBRARY_CODES = new Set(["INVALID_OTP", "OTP_EXPIRED", "TOO_MANY_ATTEMPTS", "INVALID_EMAIL"]);

/**
 * The words for a failed request, in the interface language. The server answers in English: in English its own message is shown (it is the
 * most precise one), in other languages the translation of its code.
 */
export function errorText(e: unknown): string {
  if (!(e instanceof ApiRequestError)) return e instanceof Error ? e.message : String(e);
  if (i18n.language === "en" && !LIBRARY_CODES.has(e.code)) return e.message;
  return i18n.exists(`errors.${e.code}`) ? i18n.t(`errors.${e.code}`) : i18n.t("errors.generic", { status: e.status });
}

/**
 * A message kept in component state. It is a function of the current language, not a finished string, so switching the language also
 * switches a message that is already on screen.
 */
export interface Note {
  text: () => string;
}
export const note = (key: string, options?: Record<string, unknown>): Note => ({ text: () => i18n.t(key, options ?? {}) });
export const errorNote = (e: unknown): Note => ({ text: () => errorText(e) });
