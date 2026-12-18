import { PartlyPublishedError } from "@goodfellow-cms/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { appServer } from "./app-server.js";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("appServer", () => {
  it("tells a save that stayed on the site from one that failed", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ error: "partly-published" }, { status: 502 }));
    const backend = appServer("/api/goodfellow").backend({ signedIn: true } as never, () => {});
    await expect(backend.revision()).rejects.toBeInstanceOf(PartlyPublishedError);
  });
});
