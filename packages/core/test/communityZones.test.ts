import { describe, expect, it } from "vitest";
import { COMMUNITY_HOME, communityBlueprint, restrictionAt, type ZoneWorld } from "../src/index.js";

const bp = communityBlueprint("lighthouse")!;
const O = COMMUNITY_HOME.lighthouse!;
const none: ZoneWorld = { reserved: () => false, zones: [], ideas: [] };
const idea = { blueprint: bp, origin: O };

describe("restrictionAt (one rule for the page and the Worker)", () => {
  it("is silent where nothing shared is", () => {
    expect(restrictionAt(none, { kind: "build", x: 0, y: 1, z: 0, type: "red_brick" })).toBeNull();
    expect(restrictionAt(none, { kind: "destroy", x: 0, y: 0, z: 0 })).toBeNull();
  });

  it("closes a monument's land to builds and to destroys", () => {
    const w: ZoneWorld = { ...none, reserved: (x, z) => x === 5 && z === 6 };
    expect(restrictionAt(w, { kind: "build", x: 5, y: 3, z: 6, type: "red_brick" })).toEqual({ code: "ZONE_RESERVED" });
    expect(restrictionAt(w, { kind: "destroy", x: 5, y: 3, z: 6 })).toEqual({ code: "ZONE_RESERVED" });
    expect(restrictionAt(w, { kind: "build", x: 6, y: 3, z: 6, type: "red_brick" })).toBeNull();
  });

  it("closes the whole zone of a monument not approved yet, edges included", () => {
    const w: ZoneWorld = { ...none, zones: [{ x0: 10, z0: 10, x1: 20, z1: 20 }] };
    expect(restrictionAt(w, { kind: "build", x: 10, y: 1, z: 20, type: "red_brick" })).toEqual({ code: "ZONE_RESERVED" });
    expect(restrictionAt(w, { kind: "destroy", x: 20, y: 4, z: 10 })).toEqual({ code: "ZONE_RESERVED" });
    expect(restrictionAt(w, { kind: "build", x: 21, y: 1, z: 20, type: "red_brick" })).toBeNull();
  });

  it("asks an idea's own block of its cell and keeps its land", () => {
    const w: ZoneWorld = { ...none, ideas: [idea] };
    const corner = bp.blocks.find((b) => b.x === -5 && b.y === 1 && b.z === -5)!;
    const x = O.x + corner.x;
    const z = O.z + corner.z;
    expect(restrictionAt(w, { kind: "build", x, y: 1, z, type: corner.type })).toBeNull();
    expect(restrictionAt(w, { kind: "build", x, y: 1, z, type: "red_brick" })).toEqual({ code: "COMMUNITY_BLUEPRINT", wanted: corner.type, rot: null });
    expect(restrictionAt(w, { kind: "destroy", x, y: 0, z })).toEqual({ code: "COMMUNITY_LAND" });
    expect(restrictionAt(w, { kind: "destroy", x, y: 1, z })).toBeNull();
    expect(restrictionAt(w, { kind: "build", x: O.x + 100, y: 1, z: O.z, type: "red_brick" })).toBeNull();
  });

  it("puts the monument rule before the idea's", () => {
    const w: ZoneWorld = { reserved: () => true, zones: [], ideas: [idea] };
    expect(restrictionAt(w, { kind: "destroy", x: O.x, y: 0, z: O.z })).toEqual({ code: "ZONE_RESERVED" });
  });
});
