import { afterEach, describe, expect, it, vi } from "vitest";
import { LEAVE_WAIT_MS, leaveSite } from "../src/components/leaveSite";

describe("leaving for a provider's sign-in page", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
  const browser = () => {
    vi.useFakeTimers();
    const page = Object.assign(new EventTarget(), { location: { assign: vi.fn() }, setTimeout, clearTimeout });
    vi.stubGlobal("window", page);
    const show = (persisted: boolean) => void page.dispatchEvent(Object.assign(new Event("pageshow"), { persisted }));
    return { page, show };
  };

  it("releases the buttons when the page comes back from the back-forward cache, once", () => {
    const { page, show } = browser();
    const release = vi.fn();
    leaveSite("https://example.test/oauth", release);
    expect(page.location.assign).toHaveBeenCalledWith("https://example.test/oauth");
    show(false);
    expect(release).not.toHaveBeenCalled();
    show(true);
    show(true);
    vi.advanceTimersByTime(LEAVE_WAIT_MS);
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("releases the buttons after a while when the browser never left", () => {
    browser();
    const release = vi.fn();
    leaveSite("https://example.test/oauth", release);
    vi.advanceTimersByTime(LEAVE_WAIT_MS - 1);
    expect(release).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(release).toHaveBeenCalledTimes(1);
  });

  it("stops waiting when asked to", () => {
    const { show } = browser();
    const release = vi.fn();
    leaveSite("https://example.test/oauth", release)();
    show(true);
    vi.advanceTimersByTime(LEAVE_WAIT_MS);
    expect(release).not.toHaveBeenCalled();
  });
});
