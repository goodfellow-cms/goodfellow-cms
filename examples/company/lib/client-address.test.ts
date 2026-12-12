import { afterEach, describe, expect, it, vi } from "vitest";
import { clientAddress, readAddress, UNKNOWN_ADDRESS } from "./client-address.ts";

describe("readAddress", () => {
  it("reads one IPv4 address as it's written", () => {
    expect(readAddress("192.0.2.1")).toBe("192.0.2.1");
    expect(readAddress(" 192.0.2.1 ")).toBe("192.0.2.1");
    expect(readAddress("0.0.0.0")).toBe("0.0.0.0");
  });

  it("reads IPv6 by its first 64 bits, however it's spelled", () => {
    expect(readAddress("2001:db8::1")).toBe("2001:db8:0:0::/64");
    expect(readAddress("2001:DB8:0:0:ffff::2")).toBe("2001:db8:0:0::/64");
    expect(readAddress("2001:0db8:0000:0000:0000:0000:0000:0001")).toBe("2001:db8:0:0::/64");
    expect(readAddress("2001:db8:1:2:3:4:5:6")).toBe("2001:db8:1:2::/64");
    expect(readAddress("::1")).toBe("0:0:0:0::/64");
    // IPv4 written as IPv6 is that IPv4 address.
    expect(readAddress("::ffff:192.0.2.1")).toBe("192.0.2.1");
    expect(readAddress("::ffff:c000:201")).toBe("192.0.2.1");
  });

  it("reads nothing else", () => {
    for (const value of [
      undefined,
      null,
      "",
      "unknown",
      "192.0.2.1, 198.51.100.7",
      "192.0.2.1,",
      "192.0.2.256",
      "192.0.2",
      "01.0.2.1",
      "0x7f.0.0.1",
      "[2001:db8::1]",
      "2001:db8::1%eth0",
      "2001:db8:::1",
      "2001:db8::1::2",
      "localhost",
      "a".repeat(10_000),
    ]) {
      expect(readAddress(value)).toBeUndefined();
    }
  });
});

describe("clientAddress", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  const request = (headers: Record<string, string>) => new Request("https://www.example.com/", { headers });

  const SECRET = "a-secret-of-at-least-thirty-two-characters";

  it("gives a keyed hash of the address in the host's header", async () => {
    const env = { CLIENT_IP_HEADER: "cf-connecting-ip", BETTER_AUTH_SECRET: SECRET };
    const one = await clientAddress(env, request({ "cf-connecting-ip": "192.0.2.1" }));
    expect(one).toMatch(/^[0-9a-f]{64}$/);
    expect(await clientAddress(env, request({ "cf-connecting-ip": " 192.0.2.1" }))).toBe(one);
    expect(await clientAddress(env, request({ "cf-connecting-ip": "192.0.2.2" }))).not.toBe(one);
    // The same 64 bits of IPv6 are one visitor.
    expect(await clientAddress(env, request({ "cf-connecting-ip": "2001:db8::1" }))).toBe(
      await clientAddress(env, request({ "cf-connecting-ip": "2001:db8::ffff:2" })),
    );
  });

  it("keeps nothing a copy of the database could turn back into the address", async () => {
    const env = { CLIENT_IP_HEADER: "cf-connecting-ip", BETTER_AUTH_SECRET: SECRET };
    const kept = await clientAddress(env, request({ "cf-connecting-ip": "192.0.2.1" }));
    // Not the address's plain SHA-256, which hashing every IPv4 address would find, and another site's secret gives
    // another.
    const plain = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("192.0.2.1"));
    expect(kept).not.toBe(Array.from(new Uint8Array(plain), (byte) => byte.toString(16).padStart(2, "0")).join(""));
    expect(
      await clientAddress(
        { ...env, BETTER_AUTH_SECRET: `${SECRET}-other` },
        request({ "cf-connecting-ip": "192.0.2.1" }),
      ),
    ).not.toBe(kept);
    await expect(
      clientAddress({ CLIENT_IP_HEADER: "cf-connecting-ip" }, request({ "cf-connecting-ip": "192.0.2.1" })),
    ).rejects.toThrow("BETTER_AUTH_SECRET");
  });

  it("counts every request as one without the header, and says so once outside development", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await clientAddress({}, request({ "x-forwarded-for": "192.0.2.1" }))).toBe(UNKNOWN_ADDRESS);
    expect(
      await clientAddress(
        { CLIENT_IP_HEADER: "x-forwarded-for" },
        request({ "x-forwarded-for": "198.51.100.7, 192.0.2.1" }),
      ),
    ).toBe(UNKNOWN_ADDRESS);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain("CLIENT_IP_HEADER");
  });
});
