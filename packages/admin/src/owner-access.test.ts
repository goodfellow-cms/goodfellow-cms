import type { OwnerAccess } from "@goodfellow-cms/core";
import { describe, expect, it } from "vitest";
import { trackedOwnerAccess } from "./owner-access.js";

const tokenLink = {
  url: "https://github.example/settings/tokens",
  label: "owner.token.link",
} as unknown as OwnerAccess["tokenLink"];

describe("trackedOwnerAccess", () => {
  it("asks a token broker for the owner token, never taking one typed in the admin panel", async () => {
    const changes: boolean[] = [];
    let asked = 0;
    const broker: { -readonly [K in keyof OwnerAccess]: OwnerAccess[K] } = {
      tokenLink,
      active: false,
      forget() {},
      async requestToken() {
        asked++;
        broker.active = true;
      },
      async applyToken() {},
    };
    const access = trackedOwnerAccess(broker, false, (active) => changes.push(active));
    expect(access.requestToken).toBeTypeOf("function");
    await access.requestToken?.();
    expect(asked).toBe(1);
    expect(changes).toEqual([true]);
    await expect(access.applyToken("ghp_typed")).rejects.toThrow("broker");
  });

  it("takes a typed token where there's no broker, and says when it's forgotten", async () => {
    const changes: boolean[] = [];
    const applied: string[] = [];
    const backend: OwnerAccess = {
      tokenLink,
      active: false,
      async applyToken(token) {
        applied.push(token);
      },
      forget() {},
    };
    const access = trackedOwnerAccess(backend, false, (active) => changes.push(active));
    expect(access.requestToken).toBeUndefined();
    await access.applyToken("token");
    access.forget();
    expect(applied).toEqual(["token"]);
    expect(changes).toEqual([true, false]);
  });
});
