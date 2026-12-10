import { describe, expect, it } from "vitest";
import { hostAddress, isLoopbackHost, isPrivateHost, type RemoteFetch, readRemoteText } from "./hosts.js";

const host = (address: string) => new URL(address).hostname;

describe("isLoopbackHost", () => {
  it("knows this computer however its address is spelled", () => {
    for (const address of [
      "https://localhost/",
      "https://localhost./",
      "https://admin.localhost/",
      "https://127.0.0.1/",
      "https://127.1/",
      "https://0x7f.1/",
      "https://2130706433/",
      "https://0.0.0.0/",
      "https://[::1]/",
      "https://[::ffff:127.0.0.1]/",
      "https://[::ffff:7f00:1]/",
    ]) {
      expect(isLoopbackHost(host(address)), address).toBe(true);
    }
    expect(isLoopbackHost(host("https://example.org/"))).toBe(false);
    expect(isLoopbackHost(host("https://localhost.example.org/"))).toBe(false);
  });
});

describe("hostAddress", () => {
  it("takes https:// addresses, and http:// only on this computer, as they'd be fetched, without a trailing slash", () => {
    expect(hostAddress("https://gitlab.example.org/", "url")).toBe("https://gitlab.example.org");
    expect(hostAddress("https://Code.Example.org/gitlab/", "url")).toBe("https://code.example.org/gitlab");
    expect(hostAddress("http://127.0.0.1:8080", "url")).toBe("http://127.0.0.1:8080");
  });

  it("refuses addresses that would send tokens in the clear, run code, or go somewhere else", () => {
    for (const value of [
      "http://gitlab.example.org",
      "javascript:alert(1)",
      "//gitlab.example.org",
      "https://evil.example?",
      "https://evil.example?x=1",
      "https://gitlab.example.org#x",
      "https://user:pass@gitlab.example.org",
      "gitlab.example.org",
    ]) {
      expect(() => hostAddress(value, "gitlab({ url })"), value).toThrow("gitlab({ url })");
    }
  });
});

describe("isPrivateHost", () => {
  it("knows private networks' addresses, and other sites' aren't", () => {
    for (const address of [
      "https://10.0.0.1/",
      "https://172.16.0.1/",
      "https://172.31.255.255/",
      "https://192.168.1.1/",
      "https://169.254.169.254/",
      "https://100.64.0.1/",
      "https://[fd00::1]/",
      "https://[fe80::1]/",
      "https://[::ffff:a00:1]/",
      // NAT64, IPv4-compatible, and 6to4 addresses that carry a private one, and addresses outside global unicast.
      "https://[64:ff9b::a00:1]/",
      "https://[64:ff9b::10.0.0.1]/",
      "https://[64:ff9b:1::1]/",
      "https://[::a00:1]/",
      "https://[::10.0.0.1]/",
      "https://[2002:a00:1::1]/",
      "https://[ff02::1]/",
      "https://[fec0::1]/",
      "https://224.0.0.1/",
      "https://239.255.255.250/",
      "https://240.0.0.1/",
      "https://255.255.255.255/",
      "https://198.18.0.1/",
      "https://198.19.255.255/",
    ]) {
      expect(isPrivateHost(host(address)), address).toBe(true);
    }
    for (const address of [
      "https://172.32.0.1/",
      "https://8.8.8.8/",
      "https://[2001:db8::1]/",
      "https://fd.example/",
      "https://[64:ff9b::808:808]/",
      "https://[2002:808:808::1]/",
      "https://198.20.0.1/",
      "https://223.255.255.255/",
    ]) {
      expect(isPrivateHost(host(address)), address).toBe(false);
    }
    // As a DNS lookup gives them, in brackets but not as `new URL()` writes them.
    expect(isPrivateHost("[64:ff9b::10.0.0.1]")).toBe(true);
    expect(isPrivateHost("[0:0:0:0:0:ffff:7f00:1]")).toBe(true);
    expect(isPrivateHost("[fe80::1%eth0]")).toBe(true);
    expect(isPrivateHost("[2606:4700::1111]")).toBe(false);
  });
});

describe("readRemoteText", () => {
  const answer = (status: number, body = "", headers: Record<string, string> = {}) => ({
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name: string) => headers[name.toLowerCase()] ?? null },
    body: {
      getReader() {
        const chunks = body ? [new TextEncoder().encode(body)] : [];
        return { read: async () => ({ done: chunks.length === 0, value: chunks.shift() }), cancel: async () => {} };
      },
    },
  });
  const options = (fetch: RemoteFetch) => ({ what: "feed", accept: "text/xml", limit: 10, fetch });

  it("reads another site's file, following its redirects", async () => {
    const asked: string[] = [];
    const fetch: RemoteFetch = async (url) => {
      asked.push(url);
      return url.endsWith("/old") ? answer(301, "", { location: "/new" }) : answer(200, "<rss/>");
    };
    expect(await readRemoteText("https://example.org/old", options(fetch))).toBe("<rss/>");
    expect(asked).toEqual(["https://example.org/old", "https://example.org/new"]);
  });

  it("never reads this computer, a private network, or anything but https://, redirected there or not", async () => {
    const fetch: RemoteFetch = async (url) =>
      url.endsWith("/away") ? answer(302, "", { location: "http://169.254.169.254/latest" }) : answer(200, "x");
    await expect(readRemoteText("http://example.org/", options(fetch))).rejects.toThrow(/https:\/\//);
    await expect(readRemoteText("https://127.0.0.1/", options(fetch))).rejects.toThrow(/private network/);
    await expect(readRemoteText("https://[::ffff:7f00:1]/", options(fetch))).rejects.toThrow(/private network/);
    await expect(readRemoteText("https://example.org/away", options(fetch))).rejects.toThrow(/https:\/\//);
    const looping: RemoteFetch = async () => answer(302, "", { location: "/again" });
    await expect(readRemoteText("https://example.org/", options(looping))).rejects.toThrow(/too often/);
  });

  it("reads the one host the person chose over http:// and on their network, and no other", async () => {
    const trusted = (fetch: RemoteFetch) => ({ ...options(fetch), trusted: "10.0.0.5" });
    const fetch: RemoteFetch = async (url) =>
      url.endsWith("/away") ? answer(302, "", { location: "http://10.0.0.6/" }) : answer(200, "x");
    expect(await readRemoteText("http://10.0.0.5/feed", trusted(fetch))).toBe("x");
    expect(await readRemoteText("https://10.0.0.5/feed", trusted(fetch))).toBe("x");
    await expect(readRemoteText("http://10.0.0.6/", trusted(fetch))).rejects.toThrow(/https:\/\//);
    await expect(readRemoteText("https://10.0.0.6/", trusted(fetch))).rejects.toThrow(/private network/);
    await expect(readRemoteText("http://www.10.0.0.5.example/", trusted(fetch))).rejects.toThrow(/https:\/\//);
    await expect(readRemoteText("http://10.0.0.5/away", trusted(fetch))).rejects.toThrow(/https:\/\//);
    await expect(readRemoteText("ftp://10.0.0.5/", trusted(fetch))).rejects.toThrow(/https:\/\//);
  });

  it("stops reading past its limit", async () => {
    const fetch: RemoteFetch = async () => answer(200, "x".repeat(11));
    await expect(readRemoteText("https://example.org/", options(fetch))).rejects.toThrow(/too large/);
    const said: RemoteFetch = async () => answer(200, "x", { "content-length": "11" });
    await expect(readRemoteText("https://example.org/", options(said))).rejects.toThrow(/too large/);
  });
});
