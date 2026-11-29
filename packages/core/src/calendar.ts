const formatters = new Map<string, Intl.DateTimeFormat>();

/** the formatter of a zone, built once: building one is slow (it costs CPU of a Worker request). Throws RangeError for an unknown zone. */
function formatterOf(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone);
  if (!f) {
    // en-CA formats as YYYY-MM-DD; building a formatter is slow, so each zone gets one (a few at most are ever asked for)
    f = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
    if (formatters.size > 16) formatters.clear();
    formatters.set(timeZone, f);
  }
  return f;
}

/** The calendar day (YYYY-MM-DD) of an instant in an IANA time zone; throws RangeError for an unknown zone. */
export const localDateIn = (timeZone: string, at: Date): string => formatterOf(timeZone).format(at);

export function isValidTimeZone(timeZone: string): boolean {
  try {
    // the same formatter then serves the day of the lesson, so a request builds at most one
    formatterOf(timeZone);
    return true;
  } catch {
    return false;
  }
}
