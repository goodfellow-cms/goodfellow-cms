import type { GitHost } from "@goodfellow-cms/core";
import { describe, expect, it } from "vitest";
import { forgetSignIn } from "./broker-gate.js";

function host(restore: GitHost["restore"]) {
  const happened: string[] = [];
  return {
    happened,
    host: {
      name: "Test",
      canRedirect: false,
      restore,
      signInWithToken: () => Promise.reject(new Error("unused")),
      startRedirect: () => Promise.resolve(),
      forget: () => happened.push("forgotten"),
    } satisfies GitHost,
  };
}

describe("forgetSignIn", () => {
  it("forgets a sign-in kept from before the broker even where the host can't be reached", async () => {
    const offline = host(() => Promise.reject(new TypeError("Failed to fetch")));
    await forgetSignIn(offline.host);
    expect(offline.happened).toEqual(["forgotten"]);
  });

  it("signs out at the host first where it can", async () => {
    const online = host(async () => ({ signOut: async () => void online.happened.push("signed out") }) as never);
    await forgetSignIn(online.host);
    expect(online.happened).toEqual(["signed out", "forgotten"]);
  });
});
