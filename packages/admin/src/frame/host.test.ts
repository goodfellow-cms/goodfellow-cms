import { describe, expect, it } from "vitest";
import { fromSandboxedFrame } from "./host.js";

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
