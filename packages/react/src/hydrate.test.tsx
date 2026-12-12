import { afterEach, describe, expect, it, vi } from "vitest";
import { hydrateIslands } from "./hydrate.js";

/** An island element as the page has it, with only what hydrateIslands() reads. */
function island(attributes: Record<string, string>) {
  return {
    getAttribute: (name: string) => attributes[name] ?? null,
    querySelectorAll: () => [],
    nextElementSibling: null,
    isConnected: true,
  };
}

describe("hydrateIslands", () => {
  const saved = { document: globalThis.document, template: globalThis.HTMLTemplateElement };
  afterEach(() => {
    Object.assign(globalThis, { document: saved.document, HTMLTemplateElement: saved.template });
    vi.restoreAllMocks();
  });

  it("loads only the modules and exports the build listed, never what an object has by inheritance", async () => {
    const islands = [
      island({ "data-gf-island": "constructor", "data-gf-export": "Counter", "data-gf-id": "a" }),
      island({ "data-gf-island": "blocks/counter.tsx", "data-gf-export": "constructor", "data-gf-id": "b" }),
    ];
    Object.assign(globalThis, {
      HTMLTemplateElement: class {},
      document: { getElementById: () => null, querySelectorAll: () => islands },
    });
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    hydrateIslands({ "blocks/counter.tsx": async () => ({}) });
    await new Promise((done) => setTimeout(done, 10));
    expect(errors.mock.calls.map(([message]) => message)).toEqual([
      "Goodfellow: no Client Component module named constructor. Rebuild the site.",
      "Goodfellow: blocks/counter.tsx has no export named constructor. Rebuild the site.",
    ]);
  });
});
