import { describe, expect, it } from "vitest";
import { communityBlueprint } from "@typeguru/core";
import { connectedRoad, laneAt, MIN_NETWORK, nextLane } from "../src/world/streetLife";

// D221: the bridge of the queue is a road: a car that comes from the ring road crosses it, turns on the city's side and comes to its end
describe("the road over the community bridge", () => {
  const bp = communityBlueprint("tower_bridge")!;
  const cells = new Map([...bp.island.map((l) => ({ x: l.x, y: 0, z: l.z, type: l.type, rot: 0 })), ...bp.blocks].map((b, id) => [`${b.x},${b.y},${b.z}`, { ...b, id }]));
  const at = (x: number, y: number, z: number) => cells.get(`${x},${y},${z}`) as any;
  const drive = (x: number, z: number, dx: number, dz: number) => {
    let lane = laneAt(at(x, 1, z), dx, dz, at);
    const seen = [lane];
    for (let i = 0; i < 80; i++) {
      const next = nextLane(lane, at);
      if (!next) break;
      seen.push((lane = next));
    }
    return seen;
  };

  it("is three lanes wide and all one network", () => {
    for (let z = -20; z <= 21; z++) expect(laneAt(at(0, 1, z), 0, -1, at).width, `z ${z}`).toBe(3);
    expect(connectedRoad(at(0, 1, 21), at)).toBe(MIN_NETWORK);
  });

  it("carries a car from one shore to the other, both ways", () => {
    const over = drive(1, 21, 0, -1).at(-1)!;
    expect([over.tile.x, over.dx]).toEqual([-8, -1]);
    const back = drive(-8, -22, 1, 0).at(-1)!;
    expect([back.tile.z, back.dz]).toEqual([21, 1]);
  });
});
