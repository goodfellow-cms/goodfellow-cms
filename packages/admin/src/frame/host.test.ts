import { describe, expect, it } from "vitest";
import { isReadyMessage, keyedFrameUrl, newFrameKey, readyMessage } from "./channel.js";
import { fromSandboxedFrame } from "./host.js";
import { READY_MESSAGE } from "./protocol.js";

describe("fromSandboxedFrame", () => {
  const frame = {};
  it("takes messages only from the frame while it shows a sandboxed page", () => {
    expect(fromSandboxedFrame({ source: frame as MessageEventSource, origin: "null" }, frame)).toBe(true);
    expect(fromSandboxedFrame({ source: frame as MessageEventSource, origin: "https://evil.example" }, frame)).toBe(
      false,
    );
    expect(fromSandboxedFrame({ source: {} as MessageEventSource, origin: "null" }, frame)).toBe(false);
    expect(fromSandboxedFrame({ source: null, origin: "null" }, undefined)).toBe(false);
  });
});

describe("frames' keys", () => {
  it("connects only a frame's own page, which has its key, never another site's page it has gone to", () => {
    const key = newFrameKey();
    const url = keyedFrameUrl("/admin/editor/index.html", key);
    expect(url).toBe(`/admin/editor/index.html#gf-frame=${key}`);
    // The admin panel's page in the frame reads its key from its address and sends it back.
    const own = readyMessage(READY_MESSAGE, new URL(url, "https://site.example").hash);
    expect(isReadyMessage(own, READY_MESSAGE, key)).toBe(true);
    // Another site's page in the same sandboxed frame, whose origin is null too, has no key, or another one.
    expect(isReadyMessage(READY_MESSAGE, READY_MESSAGE, key)).toBe(false);
    expect(isReadyMessage({ type: READY_MESSAGE }, READY_MESSAGE, key)).toBe(false);
    expect(isReadyMessage(readyMessage(READY_MESSAGE, "#gf-frame=guess"), READY_MESSAGE, key)).toBe(false);
    expect(isReadyMessage(readyMessage(READY_MESSAGE, ""), READY_MESSAGE, key)).toBe(false);
    // Two frames' keys differ, and an address keeps only the one.
    expect(newFrameKey()).not.toBe(key);
    expect(keyedFrameUrl(`${url}`, "other")).toBe("/admin/editor/index.html#gf-frame=other");
  });
});
