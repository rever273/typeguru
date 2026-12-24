import { expect, it } from "vitest";
import { nextIcon } from "../src/world/iconOrder";

it("draws the pictures of the cards on the screen first, then on down the list, then its beginning", () => {
  const list = Array.from({ length: 10 }, (_, i) => `b${i}`);
  const remaining = new Set(list);
  const inView = new Set(["b6", "b7"]);
  const order: string[] = [];
  for (let id = nextIcon({ first: ["b3"], list }, inView, remaining); id; id = nextIcon({ first: ["b3"], list }, inView, remaining)) {
    order.push(id);
    remaining.delete(id);
  }
  expect(order).toEqual(["b3", "b6", "b7", "b8", "b9", "b0", "b1", "b2", "b4", "b5"]);
  // scrolled while it draws: the new screen goes next
  expect(nextIcon({ first: [], list }, new Set(["b1"]), new Set(["b0", "b1", "b9"]))).toBe("b1");
  expect(nextIcon({ first: [], list: [] }, inView, new Set(list))).toBeUndefined();
});
