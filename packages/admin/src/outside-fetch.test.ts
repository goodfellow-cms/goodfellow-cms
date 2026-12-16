import { describe, expect, it } from "vitest";
import { copyMedia, MAX_COPIED_MEDIA_BYTES } from "./import-screen.js";
import { fetchOutside, limitedBlob } from "./outside-fetch.js";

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

/** An answer streamed in pieces of a megabyte, `pieces` of them, with no length given. */
function streamed(pieces: number): { response: Response; sent: () => number } {
  let sent = 0;
  const piece = new Uint8Array(1024 * 1024);
  const response = new Response(
    new ReadableStream({
      pull(controller) {
        if (sent++ < pieces) controller.enqueue(piece);
        else controller.close();
      },
    }),
  );
  return { response, sent: () => sent };
}

describe("limitedBlob", () => {
  it("reads a file up to its limit, and gives up on a larger one without reading the rest", async () => {
    expect((await limitedBlob(new Response("hello"), 10))?.size).toBe(5);
    const large = streamed(100);
    expect(await limitedBlob(large.response, 4 * 1024 * 1024)).toBeUndefined();
    expect(large.sent()).toBeLessThan(10);
    const said = new Response("x", { headers: { "content-length": String(100 * 1024 * 1024) } });
    expect(await limitedBlob(said, 1024)).toBeUndefined();
  });
});

describe("copying an imported site's media", () => {
  it("leaves a file that's too large or too slow where it is", async () => {
    const answering = (response: () => Response) =>
      (async () => Object.defineProperty(response(), "url", { value: "https://old.example/a.pdf" })) as typeof fetch;
    expect(
      await copyMedia(
        "https://old.example/a.pdf",
        "media/a.pdf",
        answering(() => new Response("%PDF")),
      ),
    ).toEqual(new TextEncoder().encode("%PDF"));
    const pieces = Math.ceil(MAX_COPIED_MEDIA_BYTES / (1024 * 1024)) + 5;
    expect(
      await copyMedia(
        "https://old.example/a.pdf",
        "media/a.pdf",
        answering(() => streamed(pieces).response),
      ),
    ).toBe(undefined);
    // A site that never answers is given up on once the time is up.
    const never = (async (_input: RequestInfo | URL, init?: RequestInit) =>
      new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
      })) as typeof fetch;
    expect(await copyMedia("https://old.example/a.pdf", "media/a.pdf", never, 50)).toBeUndefined();
  });
});
