import { afterEach, describe, expect, it, vi } from "vitest";
import { browserTimeZone } from "../src/api";

/** a browser that does not know its system's zone names one that even it refuses; the server would refuse every lesson with it */
const zoneOf = (timeZone: string) => {
  const Real = Intl.DateTimeFormat;
  const Fake = function (locale?: string, options?: Intl.DateTimeFormatOptions) {
    if (!options) return { resolvedOptions: () => ({ timeZone }) };
    return new Real(locale, options);
  };
  vi.stubGlobal("Intl", { DateTimeFormat: Fake });
};

afterEach(() => vi.unstubAllGlobals());

describe("browserTimeZone", () => {
  it("sends the browser's zone, and UTC for a name that is no zone", () => {
    zoneOf("Europe/Berlin");
    expect(browserTimeZone()).toBe("Europe/Berlin");
    zoneOf("Etc/Unknown");
    expect(browserTimeZone()).toBe("UTC");
  });
});
