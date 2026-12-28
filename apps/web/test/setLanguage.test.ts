import { describe, expect, it, vi } from "vitest";

// the Russian file arrives late, after the person has chosen English again
let arrive: () => void = () => {};
vi.mock("virtual:typeguru-locale/ru", async (original) => {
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

  it("a language chosen after the world was opened brings the world's texts", async () => {
    const { default: i18n, loadWorldTexts, setLanguage } = await import("../src/i18n");
    setLanguage("en");
    await vi.waitFor(() => expect(i18n.language).toBe("en"));
    expect(i18n.exists("world.errors.COMMUNITY_EMPTY")).toBe(false);
    await loadWorldTexts();
    expect(i18n.exists("world.errors.COMMUNITY_EMPTY")).toBe(true);
    setLanguage("es");
    await vi.waitFor(() => expect(i18n.language).toBe("es"));
    expect(i18n.getResource("es", "translation", "world.errors.COMMUNITY_EMPTY")).toBeTruthy();
    // what the shared file already had stays
    expect(i18n.getResource("es", "translation", "world.about.title")).toBeTruthy();
  });
});
