import { describe, expect, it, vi } from "vitest";

// the Russian file arrives late, after the person has chosen English again
let arrive: () => void = () => {};
vi.mock("../src/i18n/locales/ru", async (original) => {
  const real = await original<object>();
  await new Promise<void>((resolve) => (arrive = resolve));
  return real;
});

describe("choosing the interface language", () => {
  it("the latest choice wins, whichever file arrives last", async () => {
    const { default: i18n, setLanguage } = await import("../src/i18n");
    setLanguage("ru");
    setLanguage("en");
    await vi.waitFor(() => expect(arrive.name).not.toBe("arrive"));
    arrive();
    await vi.waitFor(() => expect(i18n.hasResourceBundle("ru", "translation")).toBe(true));
    await new Promise((r) => setTimeout(r, 20));
    expect(i18n.language).toBe("en");
    setLanguage("ru");
    await vi.waitFor(() => expect(i18n.language).toBe("ru"));
  });
});
