import { describe, expect, it } from "vitest";
import { boundedText } from "./server-bounded-text.js";

/** An answer streamed in pieces with no length given, as an address someone else chose might send. */
function streamed(pieces: string[]): Response {
  const encoder = new TextEncoder();
  let sent = 0;
  return new Response(
    new ReadableStream({
      pull(controller) {
        const piece = pieces[sent++];
        if (piece === undefined) controller.close();
        else controller.enqueue(encoder.encode(piece));
      },
    }),
  );
}

describe("boundedText", () => {
  it("reads an answer up to its limit, and gives up on a larger one without reading the rest", async () => {
    expect(await boundedText(streamed(["{", '"a":1', "}"]), 100)).toBe('{"a":1}');
    const pieces = Array.from({ length: 1000 }, () => "x".repeat(100));
    const response = streamed(pieces);
    expect(await boundedText(response, 1_000)).toBeUndefined();
    expect(await boundedText(new Response("x".repeat(10), { headers: { "content-length": "10" } }), 5)).toBeUndefined();
  });

  it("gives up on a body said to be larger before reading it, and lets the sender's stream go", async () => {
    let cancelled = false;
    const body = new ReadableStream({
      pull(controller) {
        controller.enqueue(new TextEncoder().encode("x".repeat(100)));
      },
      cancel() {
        cancelled = true;
      },
    });
    const request = new Request("https://example.org/", {
      method: "POST",
      body,
      headers: { "content-length": "100000000" },
      duplex: "half",
    } as RequestInit);
    expect(await boundedText(request, 1_000)).toBeUndefined();
    expect(cancelled).toBe(true);
  });

  it("gives up without waiting on a clone of the request nobody reads", async () => {
    const said = new Request("https://example.org/", {
      method: "POST",
      body: "xx",
      headers: { "content-length": "2" },
    });
    const keptSaid = said.clone();
    expect(await boundedText(said, 1)).toBeUndefined();
    const sent = new Request("https://example.org/", {
      method: "POST",
      body: new ReadableStream({
        pull(controller) {
          controller.enqueue(new TextEncoder().encode("xx"));
        },
      }),
      duplex: "half",
    } as RequestInit);
    const keptSent = sent.clone();
    expect(await boundedText(sent, 1)).toBeUndefined();
    await Promise.all([keptSaid.body?.cancel(), keptSent.body?.cancel()]);
  });
});
