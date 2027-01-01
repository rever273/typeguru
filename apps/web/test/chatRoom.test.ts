import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatMessage, ChatServerEvent } from "@typeguru/contracts";
import { useChatRoom } from "../src/chat/useChatRoom";

/** the chat hook with a hand-made socket; React's hooks are plain slots here, the effects run once, as on mount */
const react = vi.hoisted(() => ({ slots: [] as unknown[], at: 0, effects: [] as (() => unknown)[] }));
vi.mock("react", async (original) => {
  const slot = <T,>(make: () => T): T => {
    const i = react.at++;
    if (!(i in react.slots)) react.slots[i] = make();
    return react.slots[i] as T;
  };
  return {
    ...(await original<object>()),
    useRef: (value: unknown) => slot(() => ({ current: value })),
    useCallback: (fn: unknown) => slot(() => fn),
    useEffect: (fn: () => unknown) => { slot(() => react.effects.push(fn)); },
    useState: (initial: unknown) => {
      const s = slot(() => {
        const state = { value: typeof initial === "function" ? (initial as () => unknown)() : initial, set: (next: unknown) => { state.value = typeof next === "function" ? (next as (v: unknown) => unknown)(state.value) : next; } };
        return state;
      });
      return [s.value, s.set];
    },
  };
});

class Socket {
  static OPEN = 1;
  static all: Socket[] = [];
  readyState = 1;
  sent: string[] = [];
  onopen?: () => void;
  onmessage?: (e: { data: string }) => void;
  onclose?: (e: { code: number }) => void;
  constructor() { Socket.all.push(this); }
  send(data: string) { this.sent.push(data); }
  close() { this.readyState = 3; }
  tell(event: ChatServerEvent) { this.onmessage!({ data: JSON.stringify(event) }); }
}

let draft = "";
const editDraft = (edit: (current: string) => string) => { draft = edit(draft); };
const render = () => {
  react.at = 0;
  // eslint-disable-next-line react-hooks/rules-of-hooks -- the hooks are the plain slots above
  return useChatRoom(editDraft);
};
const last = () => Socket.all.at(-1)!;
const msg = (id: number): ChatMessage => ({ id, seed: "bbb", name: "B", level: 1, text: `m${id}`, createdAt: id }) as ChatMessage;
const hello = (seed: string | null, messages: ChatMessage[] = [], more = false): ChatServerEvent => ({ t: "hello", you: { seed, name: "A", level: 1, role: null, canSend: seed !== null, sanction: null }, messages, more });
const ids = () => render().messages.map((m) => m.id);
const expired: ChatServerEvent = { t: "error", code: "SESSION_EXPIRED", message: "Reconnecting" };
const text = { t: "send", text: "hi" };
let events: Record<string, () => void>;
let cleared: number[];

beforeEach(() => {
  react.slots = [];
  react.effects = [];
  Socket.all = [];
  events = {};
  draft = "";
  cleared = [];
  let timer = 0;
  vi.stubGlobal("WebSocket", Socket);
  vi.stubGlobal("window", {
    location: { protocol: "https:", host: "example.test" },
    setTimeout: () => ++timer,
    clearTimeout: () => {},
    setInterval: () => ++timer,
    clearInterval: (id: number) => cleared.push(id),
    addEventListener: (name: string, fn: () => void) => { events[name] = fn; },
    removeEventListener: () => {},
  });
  render();
  react.effects.forEach((fn) => fn());
});

/** the room refuses the event sent on this socket, closes, and the page is connected again */
const refusedThenBack = (seed: string | null, event: object = text) => {
  render().send(event);
  last().tell(expired);
  last().onclose!({ code: 4002 });
  events["tg:auth"]!();
  last().tell(hello(seed));
};

describe("what was refused because the sign-in had to be checked again", () => {
  it("is sent once more to the same person: a message, a report, a ban", () => {
    last().tell(hello("aaa"));
    for (const event of [text, { t: "report", id: 3 }, { t: "ban", seed: "bbb" }]) {
      refusedThenBack("aaa", event);
      expect(last().sent).toEqual([JSON.stringify(event)]);
    }
  });

  it("is not sent as somebody else, nor twice", () => {
    last().tell(hello("aaa"));
    refusedThenBack("ccc");
    expect(last().sent).toEqual([]);
    refusedThenBack("ccc");
    // refused again: it was sent once more already
    last().tell(expired);
    events["tg:auth"]!();
    last().tell(hello("ccc"));
    expect(last().sent).toEqual([]);
  });

  it("is not sent after another disconnect, and send says when nothing went out", () => {
    last().tell(hello("aaa"));
    expect(render().send(text)).toBe(true);
    last().onclose!({ code: 1006 });
    events["tg:auth"]!();
    last().tell(hello("aaa"));
    expect(last().sent).toEqual([]);
    last().readyState = 3;
    expect(render().send(text)).toBe(false);
  });
});

describe("a refused message that is not sent again", () => {
  it("goes back to the field for a guest, never over what was typed since, and away from another person", () => {
    last().tell(hello("aaa"));
    refusedThenBack(null);
    expect(draft).toBe("hi");
    events["tg:auth"]!();
    last().tell(hello("ccc"));
    expect([draft, last().sent]).toEqual(["", []]);
    refusedThenBack("ddd");
    expect(draft).toBe("");
    draft = "typed since";
    render().send(text);
    last().tell(expired);
    events["tg:auth"]!();
    last().tell(hello(null));
    expect(draft).toBe("typed since");
  });

  it("is too old after a minute: a message returns to the field, anything else is dropped", () => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
    last().tell(hello("aaa"));
    for (const event of [text, { t: "ban", seed: "bbb" }]) {
      render().send(event);
      last().tell(expired);
      clock.mockReturnValue(Date.now() + 61_000);
      events["tg:auth"]!();
      last().tell(hello("aaa"));
      expect(last().sent).toEqual([]);
    }
    expect(draft).toBe("hi");
    clock.mockRestore();
  });
});

describe("the list after a hello", () => {
  it("keeps older pages that the newest one joins, without what was deleted meanwhile", () => {
    last().tell(hello("aaa", [msg(3), msg(4), msg(5)], true));
    last().tell(hello("aaa", [msg(4), msg(6)], true));
    expect(ids()).toEqual([3, 4, 6]);
    expect(render().more).toBe(true);
  });

  it("ignores older messages asked for before it started over", async () => {
    let answer = () => {};
    const waiting = new Promise<void>((resolve) => (answer = resolve));
    vi.stubGlobal("fetch", async () => {
      await waiting;
      return new Response(JSON.stringify({ messages: [msg(1)], more: false }));
    });
    last().tell(hello("aaa", [msg(3)], true));
    render().older();
    last().tell(hello("aaa", [msg(60)], true));
    answer();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(ids()).toEqual([60]);
    expect(render().more).toBe(true);
  });

  it("does not offer older messages again when everything was loaded and the newest page joins", () => {
    last().tell(hello("aaa", [msg(1), msg(2)], false));
    last().tell(hello("aaa", [msg(2), msg(3)], true));
    expect(ids()).toEqual([1, 2, 3]);
    expect(render().more).toBe(false);
  });

  it("starts over when there is a gap, or when the newest page is everything", () => {
    last().tell(hello("aaa", [msg(1), msg(2)], false));
    last().tell(hello("aaa", [msg(60), msg(61)], true));
    expect(ids()).toEqual([60, 61]);
    expect(render().more).toBe(true);
    last().tell(hello("aaa", [msg(61)], false));
    expect(ids()).toEqual([61]);
    expect(render().more).toBe(false);
  });
});

it("an old socket that closes late leaves the new heartbeat alone", () => {
  const old = last();
  old.onopen!();
  events["tg:auth"]!();
  last().onopen!();
  const before = cleared.length;
  old.onclose!({ code: 1000 });
  expect(cleared.length).toBe(before);
});
