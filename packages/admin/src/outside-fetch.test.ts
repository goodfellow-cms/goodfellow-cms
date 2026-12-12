import { describe, expect, it } from "vitest";
import { fetchOutside } from "./outside-fetch.js";

const origin = "https://parish.example";

function fetcher(answer: { url: string }) {
  const asked: RequestInit[] = [];
  const fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    asked.push(init ?? {});
    return Object.defineProperty(new Response("{}"), "url", { value: answer.url });
  }) as typeof globalThis.fetch;
  return { asked, fetch };
}

describe("fetchOutside", () => {
  it("never sends the person's cookies or the admin panel's address", async () => {
    const { asked, fetch } = fetcher({ url: "https://wordpress.example/a.pdf" });
    await fetchOutside("https://wordpress.example/a.pdf", { cache: "no-store" }, { origin, fetcher: fetch });
    expect(asked[0]).toMatchObject({ credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store" });
  });

  it("refuses the site's own pages where it's asked to, directly or after a redirect", async () => {
    const own = fetcher({ url: `${origin}/api/goodfellow/session` });
    await expect(
      fetchOutside(`${origin}/api/goodfellow/session`, {}, { elsewhere: true, origin, fetcher: own.fetch }),
    ).rejects.toThrow("own");
    expect(own.asked).toEqual([]);
    await expect(
      fetchOutside("https://wordpress.example/a.pdf", {}, { elsewhere: true, origin, fetcher: own.fetch }),
    ).rejects.toThrow("own");
    const elsewhere = fetcher({ url: "https://wordpress.example/a.pdf" });
    await expect(
      fetchOutside("https://wordpress.example/a.pdf", {}, { elsewhere: true, origin, fetcher: elsewhere.fetch }),
    ).resolves.toBeInstanceOf(Response);
  });
});
