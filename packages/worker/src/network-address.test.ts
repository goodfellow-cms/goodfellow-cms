import { describe, expect, it } from "vitest";
import { countedAddress } from "./network-address.js";

describe("countedAddress", () => {
  it("counts IPv4 by the address and IPv6 by the 64 bits one connection has", () => {
    expect(countedAddress("203.0.113.1")).toBe("203.0.113.1");
    const one = countedAddress("2001:db8:1:2:3:4:5:6");
    expect(one).toBe("2001:db8:1:2::/64");
    expect(countedAddress("2001:0DB8:0001:0002::9")).toBe(one);
    expect(countedAddress("2001:db8:1:3::9")).not.toBe(one);
    expect(countedAddress("2001:db8::1")).toBe("2001:db8:0:0::/64");
    expect(countedAddress("::ffff:192.0.2.1")).not.toBe(countedAddress("::ffff:192.0.2.2"));
  });

  it("counts anything else as one", () => {
    for (const value of [null, "", "nobody", "1::2::3", "2001:db8::1, 2001:db8::2"]) {
      expect(countedAddress(value)).toBe("unknown");
    }
  });
});
