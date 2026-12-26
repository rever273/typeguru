import { describe, expect, it } from "vitest";
import { decideInvite, inviteDue, type InviteState } from "../src/components/worldInvites";

const fresh: InviteState = { shown: 0, done: false, check: 0 };
const wallet = (balance: number, buildSpent = 0) => ({ balance, buildSpent });

describe("TypeWorld invitations (D166)", () => {
  it("invites a typist who has not built at 300, 1 000 and 5 000 points, then never again", () => {
    let s = fresh;
    let r = decideInvite(s, wallet(120), 120);
    expect(r.invite).toBeNull();
    // the wallet is read again only once 180 more characters could have earned the mark
    expect(r.state.check).toBe(300);
    expect(inviteDue(r.state, 299)).toBe(false);
    expect(inviteDue(r.state, 300)).toBe(true);
    r = decideInvite(r.state, wallet(320), 320);
    expect(r.invite).toEqual({ points: 320, first: true });
    s = r.state;
    expect(s).toMatchObject({ shown: 1, done: false, check: 1000 });
    r = decideInvite(s, wallet(1000), 1000);
    expect(r.invite).toEqual({ points: 1000, first: false });
    r = decideInvite(r.state, wallet(5000), 5000);
    expect(r.invite).not.toBeNull();
    expect(r.state.done).toBe(true);
    expect(inviteDue(r.state, 10_000_000)).toBe(false);
  });

  it("counts every mark a jump went past", () => {
    const r = decideInvite(fresh, wallet(1600), 1600);
    expect(r.invite).toEqual({ points: 1600, first: true });
    expect(r.state.shown).toBe(2);
    const last = decideInvite(r.state, wallet(6000), 6000);
    expect(last.state.done).toBe(true);
  });

  it("reminds a builder once, when 5 000 points have gathered again", () => {
    // invited at 5 000, built for 2 000: 3 000 left
    const s: InviteState = { shown: 2, done: false, check: 0 };
    let r = decideInvite(s, wallet(3000, 2000), 9000);
    expect(r.invite).toBeNull();
    expect(r.state.check).toBe(11_000);
    r = decideInvite(r.state, wallet(5200, 2000), 11_200);
    expect(r.invite).toEqual({ points: 5200, first: false });
    expect(r.state.done).toBe(true);
  });

  it("gives one invitation to somebody who found the world alone", () => {
    const r = decideInvite(fresh, wallet(5000, 300), 6000);
    expect(r.invite).toEqual({ points: 5000, first: true });
    expect(r.state.done).toBe(true);
  });
});
