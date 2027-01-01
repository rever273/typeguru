import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { hit, LIMITS, networkOf } from "../src/limits.js";
import { Store } from "../src/store.js";

const SECRET = "test-secret-test-secret-test-secret-0123456789";

describe("limits by address", () => {
  it("counts an IPv6 network of /64 as one, and an IPv4 address whole", () => {
    for (const [ip, network] of [
      ["203.0.113.7", "203.0.113.7"],
      ["::ffff:203.0.113.7", "203.0.113.7"],
      ["2001:db8:1:2:3:4:5:6", "2001:db8:1:2"],
      ["2001:0DB8:0001:0002:ffff::1", "2001:db8:1:2"],
      ["2001:db8::1", "2001:db8:0:0"],
      ["2001:db8:1:2::", "2001:db8:1:2"],
      ["fe80::1%eth0", "fe80:0:0:0"],
      ["::1", "0:0:0:0"],
    ] as const) expect(networkOf(ip)).toBe(network);
  });

  it("two addresses of one /64 share a limit; another network and the other keys do not", async () => {
    const s = new Store(env.DB);
    const once = (scope: string) => ({ ...LIMITS.signInPerIp, scope, max: 1 });
    const at = (value: string, scope = "net-ip") => hit(s, once(scope), value, Date.parse("2026-03-02T12:00:00Z"), SECRET);
    expect(await at("2001:db8:a:b::1")).toBe(true);
    expect(await at("2001:db8:a:b:ffff:ffff:ffff:2")).toBe(false);
    expect(await at("2001:db8:a:c::1")).toBe(true);
    // not an address scope: the value is counted as it is
    expect(await at("a:b::1", "net-account")).toBe(true);
    expect(await at("a:b::2", "net-account")).toBe(true);
  });
});
